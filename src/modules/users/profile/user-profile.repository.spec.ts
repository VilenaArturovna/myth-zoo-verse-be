import knex from 'knex';
import { Model } from 'objection';
import { UserProfileRepository } from './user-profile.repository';
import { OwnProfileController } from './own-profile.controller';
import { Result } from '@libs/utils';
describe('Own-profile updates and avatar CAS SQL (no database)', () => {
  const db = knex({ client: 'pg' });
  let compiled: any, result: any, failure: any;
  beforeEach(() => {
    failure = undefined;
    result = [{ id: 'owner', firstName: 'Анна', username: 'Valid' }];
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            compiled = builder.toSQL();
            if (failure) throw failure;
            return result;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it('updates only allowed supplied fields for the session owner, preserving statistics and credentials', async () => {
    await new UserProfileRepository().updateOwn('owner', {
      firstName: ' Анна ',
      role: 'admin',
      id: 'foreign',
      totalStitches: 999,
      avatarKey: 'injected',
      email: 'foreign@example.org',
    } as any);
    expect(compiled.sql).toContain(
      'where "id" = ? returning "id", "firstName", "username"',
    );
    expect(compiled.bindings).toEqual(['Анна', 'owner']);
    for (const field of [
      'role',
      'totalStitches',
      'avatarKey',
      'avatarVersion',
      'passwordHash',
      'email',
      'tgId',
      'crystals',
    ])
      expect(compiled.sql).not.toContain(field);
    expect(compiled.sql).not.toContain('"username" =');
  });
  it.each([
    { code: '23505', constraint: 'users_username_ci_unique' },
    { code: '23505', constraint: 'users_username_unique' },
    { nativeError: { code: '23505', constraint: 'users_username_ci_unique' } },
  ])(
    'maps concurrent case-insensitive username conflicts to 409 (%o)',
    async (error) => {
      failure = error;
      await expect(
        new UserProfileRepository().updateOwn('owner', {
          username: 'Вилена_арт',
        }),
      ).rejects.toMatchObject({ status: 409 });
    },
  );
  it('does not accept a user ID or protected field through the controller body', async () => {
    const bus = {
      execute: jest.fn(async (_command: any) =>
        Result.ok({ firstName: 'Анна' }),
      ),
    };
    const c = new OwnProfileController(bus as any, {} as any);
    await c.update('session-owner', {
      firstName: 'Анна',
      id: 'foreign',
      userId: 'foreign',
      role: 'admin',
      avatarKey: 'injected',
    } as any);
    expect(bus.execute.mock.calls[0][0]).toMatchObject({
      userId: 'session-owner',
      changes: { firstName: 'Анна', username: undefined },
    });
    expect(Object.keys(bus.execute.mock.calls[0][0].changes).sort()).toEqual([
      'firstName',
      'username',
    ]);
  });
  it('uses a revision token to prevent stale avatar replacement including a null-key ABA race', async () => {
    result = 1;
    const state = {
      id: 'owner',
      avatarVersion: 'observed-version',
      avatarKey: 'old-key',
      avatarCleanupKeys: [],
    };
    expect(await new UserProfileRepository().swapAvatar(state, 'new-key')).toBe(
      true,
    );
    expect(compiled.sql).toContain('"id" = ? and "avatarVersion" = ?');
    expect(compiled.sql).toContain('array_append("avatarCleanupKeys", ?)');
    expect(compiled.bindings).toContain('observed-version');
    expect(compiled.bindings).toContain('old-key');
    result = 0;
    expect(
      await new UserProfileRepository().swapAvatar(
        { ...state, avatarKey: null },
        'newer-key',
      ),
    ).toBe(false);
  });
  it('retains pending deletes durably and removes only their exact key while excluding the active avatar', async () => {
    const repo = new UserProfileRepository();
    await repo.enqueueUnused('owner', 'orphan');
    expect(compiled.sql).toContain('array_append("avatarCleanupKeys", ?)');
    expect(compiled.sql).toContain('"avatarKey" IS DISTINCT FROM ?');
    await repo.clearCleanupKey('owner', 'orphan');
    expect(compiled.sql).toContain('array_remove("avatarCleanupKeys", ?)');
    expect(compiled.bindings).toEqual(['orphan', 'owner', 'orphan']);
  });
});
