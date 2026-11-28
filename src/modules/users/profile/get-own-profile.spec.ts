import { Model } from 'objection';
import { Result } from '@libs/utils';
import {
  GetOwnProfileHandler,
  GetOwnProfileQuery,
} from '@modules/auth/queries/get-own-profile.query';
import { OwnProfileController } from './own-profile.controller';
import { UserAvatarService } from '../avatars/user-avatar.service';
describe('Own profile projection and session-only avatar endpoints', () => {
  afterEach(() => jest.restoreAllMocks());
  it('returns the own profile with a signed avatar but no keys, credentials or crystals', async () => {
    const user = {
      id: 'owner',
      firstName: 'Вилена',
      username: 'Вилена_арт',
      role: 'user',
      email: 'private@example.org',
      totalStitches: 137,
      createdAt: 'created',
      avatarKey: 'server-key',
      avatarCleanupKeys: ['old'],
      passwordHash: 'secret',
      crystals: 100,
    };
    const q = {
      where: jest.fn().mockReturnThis(),
      first: jest.fn(async () => user),
    };
    const db: any = jest.fn(() => q);
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    const avatars = {
      url: jest.fn(
        async (_id: string, _key: string) => 'https://temporary.test/avatar',
      ),
    };
    const response = (
      await new GetOwnProfileHandler(avatars as any).execute(
        new GetOwnProfileQuery('owner'),
      )
    ).unwrap();
    expect(q.where).toHaveBeenCalledWith({ id: 'owner' });
    expect(avatars.url).toHaveBeenCalledWith('owner', 'server-key');
    expect(response).toMatchObject({
      id: 'owner',
      firstName: 'Вилена',
      username: 'Вилена_арт',
      avatarUrl: 'https://temporary.test/avatar',
      totalStitches: 137,
    });
    for (const field of [
      'avatarKey',
      'avatarVersion',
      'avatarCleanupKeys',
      'photoUrl',
      'passwordHash',
      'crystals',
    ])
      expect(response).not.toHaveProperty(field);
  });
  it('keeps GET /me available when S3 is disabled', async () => {
    const q = {
      where: jest.fn().mockReturnThis(),
      first: jest.fn(async () => ({
        id: 'owner',
        firstName: 'Имя',
        username: 'valid',
        avatarKey: 'key',
        totalStitches: 5,
      })),
    };
    jest.spyOn(Model, 'knex').mockReturnValue(jest.fn(() => q) as any);
    const avatars = new UserAvatarService(
      {} as any,
      {} as any,
      { get: () => ({ enabled: false }) } as any,
    );
    const result = (
      await new GetOwnProfileHandler(avatars).execute(
        new GetOwnProfileQuery('owner'),
      )
    ).unwrap();
    expect(result.avatarUrl).toBeNull();
    expect(result.totalStitches).toBe(5);
  });
  it('takes upload, delete and read identity only from the authenticated argument, with no arbitrary userId route', async () => {
    const avatars = {
      upload: jest.fn(async (..._args: any[]) => ({ avatarUrl: null })),
      remove: jest.fn(async (_id: string) => ({ avatarUrl: null })),
      ownUrl: jest.fn(async (_id: string) => ({ avatarUrl: null })),
    };
    const c = new OwnProfileController({} as any, avatars as any);
    const file: any = { buffer: Buffer.from('x'), userId: 'foreign' };
    await c.upload('session-owner', file);
    await c.remove('session-owner');
    await c.avatar('session-owner');
    expect(avatars.upload).toHaveBeenCalledWith('session-owner', file);
    expect(avatars.remove).toHaveBeenCalledWith('session-owner');
    expect(avatars.ownUrl).toHaveBeenCalledWith('session-owner');
    for (const method of ['upload', 'remove', 'avatar', 'update'])
      expect(
        Reflect.getMetadata('path', OwnProfileController.prototype[method]),
      ).not.toContain(':id');
  });
});
