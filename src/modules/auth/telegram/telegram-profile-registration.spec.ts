import { Model } from 'objection';
import { Logger } from '@nestjs/common';
import { Result } from '@libs/utils';
import { hashSecret, publicProfile } from '../domain/auth.security';
import { AuthRepository } from '../database/auth.repository';
import { TelegramAuthService } from './telegram-auth.service';
import { TelegramAvatarImportService } from './telegram-avatar-import.service';
const NOW = new Date('2026-11-22T10:00:00Z');
const identity = {
  subject: 'opaque-subject',
  telegramId: '12345',
  nonceHash: 'nonce-hash',
  validUntil: +NOW / 1000 + 60,
  firstName: 'Вилена',
  username: 'Вилена_арт',
};
function query(first: any) {
  const q: any = {};
  for (const m of ['where', 'forUpdate']) q[m] = jest.fn(() => q);
  q.first = jest.fn(async () => first);
  q.insert = jest.fn(async (_values: any) => undefined);
  q.update = jest.fn(async (_values: any) => 1);
  return q;
}
function repositoryFixture(existing: boolean, legacy = false) {
  const user = {
    id: 'owner',
    tgId: '12345',
    firstName: existing ? 'Своё Имя' : 'Вилена',
    username: existing ? 'custom_nick' : 'Вилена_арт',
    avatarKey: existing ? 'custom-avatar' : null,
    avatarVersion: 'initial-version',
    totalStitches: existing ? 321 : 0,
    role: existing ? 'admin' : 'user',
  };
  const attempt = query({
    browserHash: 'browser-hash',
    nonceHash: 'nonce-hash',
    expiresAt: new Date(+NOW + 60000),
  });
  const external = query(
      existing && !legacy
        ? { telegramId: '12345', userId: 'owner' }
        : undefined,
    ),
    sameId = query(undefined),
    users = query(user),
    linked = query(undefined),
    externalInsert = query(undefined),
    attemptUpdate = query(undefined);
  const trx: any = jest.fn();
  for (const q of existing && !legacy
    ? [attempt, external, users, attemptUpdate]
    : [attempt, external, sameId, users, linked, externalInsert, attemptUpdate])
    trx.mockReturnValueOnce(q);
  trx.raw = jest.fn(async () => ({ rows: [{ now: NOW }] }));
  const repo = new AuthRepository(trx);
  const create = jest
    .spyOn(repo as any, 'createUserWithFallback')
    .mockResolvedValue(existing ? undefined : user);
  jest
    .spyOn(repo as any, 'createSession')
    .mockImplementation(async (u: any) => ({
      user: publicProfile(u),
      session: { id: 'session' },
    }));
  return { user, repo, create, users, attemptUpdate };
}
describe('Telegram initial profile and optional avatar after commit', () => {
  afterEach(() => jest.restoreAllMocks());
  it('uses verified names and the unchanged permanent Telegram ID only for the first creation', async () => {
    const f = repositoryFixture(false);
    const result = await f.repo.completeTelegramAttempt(
      'attempt',
      'browser-hash',
      identity,
      {},
    );
    expect(f.create).toHaveBeenCalledWith({
      tgId: '12345',
      firstName: 'Вилена',
      username: 'Вилена_арт',
    });
    expect(f.users.where).toHaveBeenCalledWith({ tgId: '12345' });
    expect(result.initialAvatar).toEqual({
      userId: 'owner',
      avatarVersion: 'initial-version',
    });
    expect(result.user).toMatchObject({
      firstName: 'Вилена',
      username: 'Вилена_арт',
    });
  });
  it.each([false, true])(
    "never rewrites a returning user's profile, role, statistics or avatar (legacy=%s)",
    async (legacy) => {
      const f = repositoryFixture(true, legacy);
      const before = { ...f.user };
      const result = await f.repo.completeTelegramAttempt(
        'attempt',
        'browser-hash',
        identity,
        {},
      );
      expect(f.user).toEqual(before);
      expect(result.initialAvatar).toBeUndefined();
      expect(result.user).toMatchObject({
        firstName: 'Своё Имя',
        username: 'custom_nick',
        totalStitches: 321,
        role: 'admin',
      });
      if (!legacy) expect(f.create).not.toHaveBeenCalled();
      expect(f.users.update).not.toHaveBeenCalled();
    },
  );
  it.each([
    [true, false],
    [false, false],
    [true, true],
  ])(
    'imports only after commit and does not undo login on import failure (created=%s, fail=%s)',
    async (created, fail) => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const browser = 'a'.repeat(43),
        events: string[] = [];
      const q: any = {
        where: jest.fn().mockReturnThis(),
        whereNull: jest.fn().mockReturnThis(),
        first: jest.fn(async () => ({ nonceHash: 'nonce-hash' })),
      };
      const db: any = jest.fn(() => q);
      db.fn = { now: jest.fn() };
      jest.spyOn(Model, 'knex').mockReturnValue(db);
      const result: any = {
        user: { id: 'owner', avatarUrl: null },
        session: { id: 'session' },
        ...(created
          ? { initialAvatar: { userId: 'owner', avatarVersion: 'v1' } }
          : {}),
      };
      const commands = {
        execute: jest.fn(async () => {
          events.push('commit');
          return Result.ok(result);
        }),
      };
      const avatars = {
        run: jest.fn(async (..._args: any[]) => {
          events.push('download');
          if (fail) throw new Error('optional import failed');
          return 'https://signed.test/own-avatar';
        }),
      };
      const service = new TelegramAuthService(
        {
          get: () => ({
            telegram: {},
            limits: { telegram: 10 },
            limitWindowSeconds: 60,
          }),
        } as any,
        {
          verify: async () => ({
            ...identity,
            picture: 'https://cdn.example.org/photo',
          }),
        } as any,
        commands as any,
        {
          secrets: () => ({ database: {}, refresh: 'refresh', csrf: 'csrf' }),
          sessionResponse: (r: any) => ({ body: { user: r.user } }),
        } as any,
        { bucket: async () => undefined } as any,
        avatars as any,
      );
      const response = await service.complete(
        'attempt',
        'verified-jwt',
        browser,
      );
      expect(response.body.user.id).toBe('owner');
      expect(events).toEqual(created ? ['commit', 'download'] : ['commit']);
      if (created)
        expect(avatars.run).toHaveBeenCalledWith(
          'owner',
          'v1',
          'https://cdn.example.org/photo',
        );
      else expect(avatars.run).not.toHaveBeenCalled();
    },
  );
  it.each(['download', 'S3'])(
    'keeps a created account/login successful when optional %s import fails',
    async (_failure) => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const downloader = {
        download: jest.fn(async () => {
          throw new Error('private URL or provider error');
        }),
      };
      const avatars = {
        importInitial: jest.fn(async () => {
          throw new Error('S3 failed');
        }),
      };
      if (_failure === 'S3')
        downloader.download.mockResolvedValue({
          buffer: Buffer.from('image'),
          size: 5,
        } as never);
      const importer = new TelegramAvatarImportService(
        downloader as any,
        avatars as any,
        { get: () => ({ enabled: true }) } as any,
      );
      expect(
        await importer.run('owner', 'v1', 'https://cdn.example.org/photo'),
      ).toBeNull();
      expect(Logger.prototype.warn).toHaveBeenCalledWith({
        event: 'telegram_avatar_import_failed',
      });
    },
  );
  it('skips downloading when S3 is disabled or the verified picture is absent', async () => {
    const downloader = { download: jest.fn() },
      avatars = { importInitial: jest.fn() };
    for (const enabled of [false, true]) {
      const importer = new TelegramAvatarImportService(
        downloader as any,
        avatars as any,
        { get: () => ({ enabled }) } as any,
      );
      expect(
        await importer.run(
          'owner',
          'v1',
          enabled ? undefined : 'https://cdn.example.org/photo',
        ),
      ).toBeNull();
    }
    expect(downloader.download).not.toHaveBeenCalled();
    expect(avatars.importInitial).not.toHaveBeenCalled();
  });
  it('passes validated bytes to the existing S3 avatar service and returns its own URL', async () => {
    const file = { buffer: Buffer.from('image'), size: 5 };
    const downloader = { download: jest.fn(async () => file) };
    const avatars = {
      importInitial: jest.fn(async (..._args: any[]) => ({
        avatarUrl: 'https://signed.test/avatar',
      })),
    };
    const importer = new TelegramAvatarImportService(
      downloader as any,
      avatars as any,
      { get: () => ({ enabled: true }) } as any,
    );
    expect(
      await importer.run('owner', 'v1', 'https://cdn.example.org/photo'),
    ).toBe('https://signed.test/avatar');
    expect(avatars.importInitial).toHaveBeenCalledWith('owner', 'v1', file);
  });
});
