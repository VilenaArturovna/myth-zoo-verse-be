import { Logger } from '@nestjs/common';
import {
  TelegramTokenService,
  TELEGRAM_ISSUER,
} from './telegram-token.service';
import { hashSecret } from '../domain/auth.security';
const NOW = 1794849100;
function fixture(overrides: any = {}) {
  const payload = {
    iss: TELEGRAM_ISSUER,
    sub: 'test-subject',
    aud: '123456789',
    iat: NOW,
    exp: NOW + 30,
    nonce: 'a'.repeat(43),
    id: 12345,
    preferred_username: 'private-username',
    ...overrides,
  };
  const jwtVerify = jest.fn(async (..._args: any[]) => ({
    payload,
    protectedHeader: { alg: 'RS256', typ: 'JWT', kid: 'oidc-1' },
  }));
  const config = {
    get: (key: string) =>
      key === 'app.env'
        ? 'test'
        : {
            telegram: {
              clientId: '123456789',
              jwksUrl: 'https://oauth.telegram.org/.well-known/jwks.json',
              tokenMaxAgeSeconds: 300,
            },
          },
  };
  const service = new TelegramTokenService(config as any, {} as any);
  Object.assign(service, { jose: { jwtVerify }, keys: 'mocked-key-resolver' });
  return { service, jwtVerify, payload };
}
describe('Telegram token rejection diagnostics (JOSE mocked, no network/DB)', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW * 1000);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  it('accepts an unexpired 30-second token and preserves verification requirements', async () => {
    const f = fixture();
    const identity = await f.service.verify('private-jwt');
    expect(identity).toMatchObject({
      telegramId: '12345',
      nonceHash: hashSecret(f.payload.nonce),
      validUntil: NOW + 30,
    });
    expect(f.jwtVerify).toHaveBeenCalledWith(
      'private-jwt',
      'mocked-key-resolver',
      expect.objectContaining({
        algorithms: ['RS256'],
        issuer: TELEGRAM_ISSUER,
        audience: '123456789',
        requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat', 'nonce', 'id'],
      }),
    );
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });
  it.each([12345, '12345', 4503599627370495, '4503599627370495'])(
    'normalizes a valid signed numeric or decimal-string ID (%s)',
    async (id) => {
      const f = fixture({ id });
      const identity = await f.service.verify('private-jwt');
      expect(identity.telegramId).toBe(String(id));
      expect(identity.subject).toBe('test-subject');
      expect(Logger.prototype.warn).not.toHaveBeenCalled();
    },
  );
  it.each([
    null,
    undefined,
    true,
    {},
    [],
    [123],
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    4503599627370496,
    '0',
    '00123',
    '+123',
    '-123',
    '1.5',
    '1e3',
    '0x7b',
    ' 123',
    '123 ',
    '4503599627370496',
    '9007199254740993',
    '1111111111111111111',
  ])(
    'rejects malformed or out-of-range IDs without coercion (%p)',
    async (id) => {
      const f = fixture({ id });
      await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
        status: 401,
      });
      expect(Logger.prototype.warn).toHaveBeenCalledWith({
        event: 'telegram_id_token_rejected',
        reason: 'invalid_telegram_id',
      });
    },
  );
  it('never accepts a decimal-string ID before signature verification succeeds', async () => {
    const f = fixture({ id: '12345' });
    f.jwtVerify.mockRejectedValue({
      code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
    });
    await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
      status: 401,
    });
  });
  it.each([
    [{ exp: NOW }, 'invalid_expiration'],
    [{ iat: NOW - 301 }, 'invalid_issued_at'],
    [{ aud: 'other-client' }, 'invalid_audience'],
    [{ nonce: undefined }, 'invalid_nonce'],
    [{ nonce: 'wrong-nonce' }, 'invalid_nonce'],
    [{ id: '12.345' }, 'invalid_telegram_id'],
    [{ id: 0 }, 'invalid_telegram_id'],
    [{ sub: '' }, 'invalid_subject'],
    [{ nbf: NOW + 31 }, 'invalid_not_before'],
  ])(
    'logs only the fixed reason for invalid claims (%o)',
    async (claims, reason) => {
      const f = fixture(claims);
      await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
        status: 401,
        message: 'Некорректный Telegram ID token',
      });
      expect(Logger.prototype.warn).toHaveBeenCalledTimes(1);
      expect(Logger.prototype.warn).toHaveBeenCalledWith({
        event: 'telegram_id_token_rejected',
        reason,
      });
    },
  );
  it.each([
    'ERR_JWT_EXPIRED',
    'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
    'ERR_JWKS_NO_MATCHING_KEY',
    'ERR_JOSE_ALG_NOT_ALLOWED',
    'ERR_JWS_INVALID',
  ])(
    'distinguishes %s without logging the token or provider error',
    async (code) => {
      const f = fixture();
      f.jwtVerify.mockRejectedValue({
        code,
        message: 'private-jwt private-username',
        payload: f.payload,
      });
      await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
        status: 401,
      });
      expect(Logger.prototype.warn).toHaveBeenCalledWith({
        event: 'telegram_id_token_rejected',
        reason: code,
      });
    },
  );
  it('extracts profile claims only from the verified payload without altering Telegram identity', async () => {
    const f = fixture({
      given_name: ' Вилена ',
      name: 'Полное Имя',
      preferred_username: 'Вилена_арт',
      picture: 'https://cdn.example.org/photo.png',
    });
    const result = await f.service.verify('private-jwt');
    expect(result).toMatchObject({
      telegramId: '12345',
      firstName: 'Вилена',
      username: 'Вилена_арт',
      picture: 'https://cdn.example.org/photo.png',
    });
  });
  it('keeps optional bad profile data from breaking a valid Telegram login', async () => {
    const f = fixture({
      name: 'Invalid123',
      given_name: '',
      preferred_username: '\0',
      picture: {},
    });
    expect(await f.service.verify('private-jwt')).toMatchObject({
      firstName: 'Пользователь',
      username: undefined,
      picture: undefined,
    });
  });
  it('identifies a missing required claim by allowlisted name only', async () => {
    const f = fixture();
    f.jwtVerify.mockRejectedValue({
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      claim: 'nonce',
      payload: f.payload,
    });
    await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
      status: 401,
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith({
      event: 'telegram_id_token_rejected',
      reason: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      claim: 'nonce',
    });
  });
  it('does not log arbitrary claim names from an error', async () => {
    const f = fixture();
    f.jwtVerify.mockRejectedValue({
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      claim: 'private-jwt',
    });
    await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
      status: 401,
    });
    expect(
      JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls),
    ).not.toContain('private-jwt');
  });
  it('preserves controlled 503 for key-fetch failures without leaking provider details', async () => {
    const f = fixture();
    f.jwtVerify.mockRejectedValue(new Error('private upstream details'));
    await expect(f.service.verify('private-jwt')).rejects.toMatchObject({
      status: 503,
    });
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });
});
