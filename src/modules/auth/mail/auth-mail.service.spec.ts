import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Result } from '@libs/utils';
import { authConfiguration } from '@src/common/config/auth-configuration';
import { smtpConfiguration } from '@src/common/config/smtp-configuration';
import { AuthMailService, PostboxTransport } from './auth-mail.service';
import { AuthService, NEUTRAL_MESSAGE } from '../auth.service';
jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));
jest.mock('argon2', () => ({
  hash: jest.fn(async () => 'test-password-hash'),
}));
function fixture(production = false, port = 587) {
  const settings = {
    ...authConfiguration(),
    frontendUrl: 'https://frontend-example.ngrok-free.app',
    smtp: smtpConfiguration(
      production
        ? {
            NODE_ENV: 'production',
            SMTP_HOST: 'postbox.cloud.yandex.net',
            SMTP_PORT: port,
            SMTP_SECURE: port === 465,
            SMTP_USER: 'test-user',
            SMTP_PASSWORD: 'test-secret',
            SMTP_FROM_ADDRESS: 'verified@example.org',
          }
        : {
            NODE_ENV: 'test',
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: 1025,
            SMTP_SECURE: false,
            SMTP_USER: '',
            SMTP_PASSWORD: '',
            SMTP_FROM_ADDRESS: 'noreply@example.test',
          },
    ),
  };
  const config = new ConfigService({ auth: settings });
  const transport = new PostboxTransport(config),
    mail = new AuthMailService(config, transport);
  const commands = {
      execute: jest.fn(async (_command: any) => Result.ok({ mail: true })),
    },
    limits = { consume: jest.fn(async (..._args: any[]) => undefined) };
  const auth = new AuthService(
    config,
    commands as any,
    {} as any,
    mail,
    limits as any,
  );
  return { config, transport, mail, auth, commands, limits };
}
describe('Shared SMTP mail transport (Nodemailer mocked)', () => {
  const sendMail = jest.fn(),
    close = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(nodemailer.createTransport)
      .mockReturnValue({ sendMail, close } as any);
    sendMail.mockResolvedValue({
      accepted: ['user@example.org'],
      rejected: [],
    });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  it('uses unauthenticated plaintext SMTP only for explicitly local Mailpit', async () => {
    const f = fixture();
    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        port: 1025,
        secure: false,
        requireTLS: false,
        ignoreTLS: true,
        auth: undefined,
        logger: false,
        debug: false,
        tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      }),
    );
    expect(
      await f.mail.send('user@example.org', 'verify-email', 'test-token'),
    ).toBe(true);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: 'Игры для вышивальщиц', address: 'noreply@example.test' },
      }),
    );
  });
  it.each([587, 465])(
    'uses authenticated production SMTP on port %s without disabling certificate verification',
    (port) => {
      fixture(true, port);
      expect(nodemailer.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          host: 'postbox.cloud.yandex.net',
          port,
          secure: port === 465,
          requireTLS: port === 587,
          ignoreTLS: false,
          auth: { user: 'test-user', pass: 'test-secret' },
          tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
        }),
      );
    },
  );
  it('rejects missing credentials outside local mode before creating a client', () => {
    const config = new ConfigService({
      auth: {
        ...authConfiguration(),
        smtp: smtpConfiguration({ NODE_ENV: 'production' }),
      },
    });
    expect(() => new PostboxTransport(config)).toThrow('Authenticated SMTP');
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
  });
  it('delivers the existing registration verification through the actual SMTP transport abstraction', async () => {
    const f = fixture();
    await f.auth.register(
      'USER@example.org',
      'test-password-long-enough',
      '127.0.0.1',
      'Вилена',
      'Вилена_арт',
    );
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      to: 'user@example.org',
      subject: 'Подтвердите адрес электронной почты',
    });
    expect(sendMail.mock.calls[0][0].text).toContain(
      'https://frontend-example.ngrok-free.app/auth/verify-email#token=',
    );
    expect(f.commands.execute.mock.calls[0][0].payload.action).toBe('register');
  });
  it.each([
    ['verify-email', 'resend', '/auth/verify-email#token='],
    ['reset-password', 'forgot', '/auth/reset-password#token='],
  ] as const)(
    'sends %s links via the configured public frontend URL',
    async (purpose, limit, path) => {
      const f = fixture();
      await f.auth.requestToken('user@example.org', purpose, '127.0.0.1');
      expect(f.limits.consume).toHaveBeenCalledWith(
        limit,
        '127.0.0.1',
        'user@example.org',
        true,
      );
      const message = sendMail.mock.calls[0][0];
      expect(message.text).toContain(
        `https://frontend-example.ngrok-free.app${path}`,
      );
      expect(message.html).toContain(
        `https://frontend-example.ngrok-free.app${path}`,
      );
      expect(message.text).not.toContain('localhost');
    },
  );
  it.each(['verify-email', 'reset-password'] as const)(
    'preserves suppressed %s resend/cooldown responses without inventing a sent message',
    async (purpose) => {
      const f = fixture();
      f.commands.execute.mockResolvedValue(Result.ok({ mail: false }));
      const response = await f.auth.requestToken(
        'user@example.org',
        purpose,
        '127.0.0.1',
      );
      expect(response.message).toBe(NEUTRAL_MESSAGE);
      expect(sendMail).not.toHaveBeenCalled();
    },
  );
  it('keeps tokens in URL fragments and preserves escaping in existing HTML templates', async () => {
    const f = fixture();
    await f.mail.send('user@example.org', 'verify-email', 'test+token&secret');
    const message = sendMail.mock.calls[0][0];
    const link = message.text.match(/https:\/\/\S+/)[0];
    const url = new URL(link);
    expect(url.origin).toBe('https://frontend-example.ngrok-free.app');
    expect(url.search).toBe('');
    expect(new URLSearchParams(url.hash.slice(1)).get('token')).toBe(
      'test+token&secret',
    );
  });
  it('reports SMTP failure internally and logs only the existing safe event', async () => {
    const f = fixture();
    sendMail.mockRejectedValue(
      new Error('password test-secret private-token user@example.org'),
    );
    expect(
      await f.mail.send('user@example.org', 'verify-email', 'private-token'),
    ).toBe(false);
    expect(Logger.prototype.warn).toHaveBeenCalledWith({
      event: 'auth_mail_not_accepted',
      purpose: 'verify-email',
    });
    expect(
      JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls),
    ).not.toMatch(/test-secret|private-token|user@example/);
    const result = await f.auth.requestToken(
      'user@example.org',
      'reset-password',
      '127.0.0.1',
    );
    expect(result.message).toBe(NEUTRAL_MESSAGE);
    expect(result.message).toContain('доставка не гарантируется');
  });
  it('rejects a refused recipient instead of simulating successful delivery', async () => {
    const f = fixture();
    sendMail.mockResolvedValue({
      accepted: [],
      rejected: ['user@example.org'],
    });
    expect(
      await f.mail.send('user@example.org', 'reset-password', 'private-token'),
    ).toBe(false);
  });
  it('closes the existing SMTP client at shutdown', () => {
    const f = fixture();
    f.transport.onModuleDestroy();
    expect(close).toHaveBeenCalled();
  });
});
