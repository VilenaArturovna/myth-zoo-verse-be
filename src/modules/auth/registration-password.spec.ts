import { AuthController } from './auth.controller';
import { Model } from 'objection';
import * as argon2 from 'argon2';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import pino from 'pino';
import { Result } from '@libs/utils';
import { authConfiguration } from '@src/common/config/auth-configuration';
import { safeLoggingOptions } from '@src/common/services/safe-logging';
import { AuthService } from './auth.service';
import { RegisterDto, ChangePasswordDto } from './dto/auth.dto';
import { PASSWORD_OPTIONS, publicProfile } from './domain/auth.security';
jest.mock('argon2', () => ({
  hash: jest.fn(),
  verify: jest.fn(),
  argon2id: 2,
}));
const NEW_PASSWORD = 'ValidPassword1!';
function fixture(passwordHash: string | null = 'old-hash') {
  const first = jest.fn(async () => ({ passwordHash })),
    where = jest.fn().mockReturnThis();
  jest
    .spyOn(Model, 'knex')
    .mockReturnValue(jest.fn(() => ({ where, first })) as any);
  const commands = {
    execute: jest.fn(async (_command: any) =>
      Result.ok({ mail: { email: 'user@example.org' } }),
    ),
  };
  const mail = { send: jest.fn(async (..._args: any[]) => true) },
    limits = { consume: jest.fn(async (..._args: any[]) => undefined) };
  const service = new AuthService(
    new ConfigService({ auth: authConfiguration() }),
    commands as any,
    {} as any,
    mail as any,
    limits as any,
  );
  return { service, commands, mail, limits, first, where };
}
describe('Registration fields and own password change (mock credentials/SMTP)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(argon2.hash).mockResolvedValue('new-hash' as never);
    jest.mocked(argon2.verify).mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());
  it('requires firstName and username and reuses the profile normalization rules', () => {
    const valid = plainToInstance(RegisterDto, {
      firstName: ' Вилена ',
      username: 'Вилена_арт',
      email: 'user@example.org',
      password: NEW_PASSWORD,
    });
    expect(validateSync(valid)).toEqual([]);
    expect(valid.firstName).toBe('Вилена');
    expect(
      validateSync(
        plainToInstance(RegisterDto, {
          email: 'user@example.org',
          password: NEW_PASSWORD,
        }),
      ).map((e) => e.property),
    ).toEqual(expect.arrayContaining(['firstName', 'username']));
    expect(
      validateSync(plainToInstance(RegisterDto, { ...valid, firstName: '123' }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      validateSync(
        plainToInstance(RegisterDto, { ...valid, username: 'bad space' }),
      ).length,
    ).toBeGreaterThan(0);
  });
  it('passes the exact submitted name/nickname into transactional registration and still sends verification', async () => {
    const f = fixture();
    await f.service.register(
      'prefix@example.org',
      NEW_PASSWORD,
      'ip',
      ' Вилена ',
      'Вилена_арт',
    );
    const command = f.commands.execute.mock.calls[0][0];
    expect(command.payload.action).toBe('register');
    expect(command.payload.args.slice(-2)).toEqual(['Вилена', 'Вилена_арт']);
    expect(command.payload.args[0]).toBe('prefix@example.org');
    expect(f.mail.send).toHaveBeenCalledWith(
      'prefix@example.org',
      'verify-email',
      expect.any(String),
    );
  });
  it('validates password-change DTOs against the current password requirements', () => {
    expect(
      validateSync(
        plainToInstance(ChangePasswordDto, {
          currentPassword: 'old',
          newPassword: NEW_PASSWORD,
        }),
      ),
    ).toEqual([]);
    for (const newPassword of ['', 'short', 'x'.repeat(129), null])
      expect(
        validateSync(
          plainToInstance(ChangePasswordDto, {
            currentPassword: 'old',
            newPassword,
          }),
        ).length,
      ).toBeGreaterThan(0);
  });
  it('checks the current hash, hashes the new password with the existing algorithm, then sends the existing notice', async () => {
    const f = fixture();
    const response = await f.service.changePassword(
      'owner',
      'session',
      'old-secret',
      NEW_PASSWORD,
      'ip',
    );
    expect(argon2.verify).toHaveBeenCalledWith('old-hash', 'old-secret');
    expect(argon2.hash).toHaveBeenCalledWith(NEW_PASSWORD, PASSWORD_OPTIONS);
    expect(f.commands.execute.mock.calls[0][0].payload).toEqual({
      action: 'changePassword',
      args: ['owner', 'old-hash', 'new-hash', 'session'],
    });
    expect(f.mail.send).toHaveBeenCalledWith(
      'user@example.org',
      'password-changed',
    );
    expect(response).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(response)).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(f.commands.execute.mock.calls)).not.toContain(
      NEW_PASSWORD,
    );
  });
  it('rejects a wrong current password before updating a credential', async () => {
    const f = fixture();
    jest.mocked(argon2.verify).mockResolvedValue(false);
    await expect(
      f.service.changePassword('owner', 'session', 'wrong', NEW_PASSWORD, 'ip'),
    ).rejects.toMatchObject({ status: 401 });
    expect(f.commands.execute).not.toHaveBeenCalled();
    expect(f.mail.send).not.toHaveBeenCalled();
  });
  it('returns a controlled error for a Telegram-only account', async () => {
    const f = fixture(null);
    await expect(
      f.service.changePassword('owner', 'session', 'old', NEW_PASSWORD, 'ip'),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.commands.execute).not.toHaveBeenCalled();
    expect(publicProfile({ passwordHash: null }).hasPassword).toBe(false);
    expect(publicProfile({ passwordHash: 'hash' }).hasPassword).toBe(true);
    expect(publicProfile({ passwordHash: 'hash' })).not.toHaveProperty(
      'passwordHash',
    );
  });
  it('keeps an error from a competing password update instead of claiming success', async () => {
    const f = fixture();
    f.commands.execute.mockResolvedValue(
      Result.fail(new Error('concurrent update')) as any,
    );
    await expect(
      f.service.changePassword('owner', 'session', 'old', NEW_PASSWORD, 'ip'),
    ).rejects.toThrow('concurrent update');
    expect(f.mail.send).not.toHaveBeenCalled();
  });
  it('rejects invalid new passwords even for internal calls that bypass the HTTP DTO', async () => {
    const f = fixture();
    await expect(
      f.service.changePassword('owner', 'session', 'old', 'short', 'ip'),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.first).not.toHaveBeenCalled();
  });
  it.each([
    'short',
    'lowercase1!',
    'UPPERCASE1!',
    'NoDigits!!',
    'Пароль2026Aa',
    ' WithSpace1!',
    'Aa1!' + 'a'.repeat(61),
  ])(
    'rejects %p in all service paths before hashing or changing tokens',
    async (password) => {
      const f = fixture();
      await expect(
        f.service.register(
          'user@example.org',
          password,
          'ip',
          'Имя',
          'Никнейм',
        ),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        f.service.resetPassword('token', password, 'ip'),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        f.service.changePassword(
          'owner',
          'session',
          'legacy password',
          password,
          'ip',
        ),
      ).rejects.toMatchObject({ status: 400 });
      expect(f.commands.execute).not.toHaveBeenCalled();
      expect(f.limits.consume).not.toHaveBeenCalled();
      expect(argon2.hash).not.toHaveBeenCalled();
    },
  );
  it('resets with the same accepted password without rewriting it', async () => {
    const f = fixture();
    await f.service.resetPassword('token', NEW_PASSWORD, 'ip');
    expect(argon2.hash).toHaveBeenCalledWith(NEW_PASSWORD, PASSWORD_OPTIONS);
    expect(f.commands.execute.mock.calls[0][0].payload.action).toBe(
      'consumeToken',
    );
  });
  it('logs in with a legacy password without applying the new-password policy', async () => {
    const f = fixture();
    f.first.mockResolvedValueOnce({
      passwordHash: 'old-hash',
      id: 'owner',
      emailVerifiedAt: new Date(),
    } as any);
    jest
      .spyOn(f.service, 'sessionResponse')
      .mockReturnValue({ body: { accessToken: 'token' } } as any);
    await f.service.login('user@example.org', 'legacy password', 'ip');
    expect(argon2.verify).toHaveBeenCalledWith('old-hash', 'legacy password');
    expect(f.commands.execute.mock.calls[0][0].payload.action).toBe('login');
  });
  it('takes the password-change owner and session from authentication, never from the JSON body', async () => {
    const auth = {
      changePassword: jest.fn(async (..._args: any[]) => ({
        message: 'changed',
      })),
    };
    const controller = new AuthController(auth as any, {} as any, {} as any);
    await controller.changePassword(
      {
        currentPassword: 'old',
        newPassword: NEW_PASSWORD,
        userId: 'foreign',
        sessionId: 'foreign',
      } as any,
      { user: { id: 'owner', sessionId: 'current-session' }, ip: 'ip' },
    );
    expect(auth.changePassword).toHaveBeenCalledWith(
      'owner',
      'current-session',
      'old',
      NEW_PASSWORD,
      'ip',
    );
    expect(
      Reflect.getMetadata('isPublic', AuthController.prototype.changePassword),
    ).toBeUndefined();
  });
  it('redacts current/new passwords from structured logs', () => {
    let line = '';
    const logger = pino(safeLoggingOptions, {
      write: (s: string) => {
        line += s;
      },
    } as any);
    logger.info({
      currentPassword: 'private-old',
      newPassword: 'private-new',
      details: { currentPassword: 'private-old', newPassword: 'private-new' },
    });
    expect(line).not.toMatch(/private-old|private-new/);
    expect(line).toContain('[REDACTED]');
  });
});
