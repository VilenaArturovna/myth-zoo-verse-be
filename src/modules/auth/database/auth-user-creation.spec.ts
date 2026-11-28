import { AuthRepository } from './auth.repository';
import { checkUsername } from '@modules/users/domain/profile-names';
function fixture(insertResults: any[], existing?: any) {
  const inserts: { table: string; values: any }[] = [];
  const trx: any = jest.fn((table: string) => {
    const q: any = {
      onConflict: jest.fn().mockReturnThis(),
      ignore: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      whereRaw: jest.fn().mockReturnThis(),
      insert: jest.fn((values) => {
        inserts.push({ table, values });
        return q;
      }),
      returning: jest.fn(async () => insertResults.shift() ?? []),
      first: jest.fn(async () => existing),
      then: (resolve) => resolve(undefined),
    };
    return q;
  });
  trx.raw = jest.fn(async () => ({
    rows: [{ now: new Date('2026-11-22T10:00:00Z') }],
  }));
  return { repo: new AuthRepository(trx), trx, inserts };
}
describe('Legacy account creation and username collision retries', () => {
  it('keeps email/password registration working with NOT NULL names and no crystals grant', async () => {
    const f = fixture([[{ id: 'new-user' }]]);
    expect(
      await f.repo.register(
        'new@example.org',
        'hash',
        'token-hash',
        300,
        'Вилена',
        'Вилена_арт',
      ),
    ).toHaveProperty('mail');
    const user = f.inserts[0].values;
    expect(user.firstName).toBe('Вилена');
    expect(checkUsername(user.username)).toBe(user.username);
    expect(user.totalStitches).toBe(0);
    expect(user).not.toHaveProperty('crystals');
    expect(f.inserts[1].table).toBe('authOneTimeTokens');
  });
  it('never substitutes an explicitly occupied email username', async () => {
    const f = fixture([[]], { id: 'taken' });
    await expect(
      f.repo.register(
        'new@example.org',
        'hash',
        'token-hash',
        300,
        'Вилена',
        'Вилена_арт',
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'USERNAME_TAKEN' },
    });
    expect(f.trx.mock.results[1].value.whereRaw).toHaveBeenCalledWith(
      'username COLLATE users_username_ci = ?::text COLLATE users_username_ci',
      ['Вилена_арт'],
    );
    expect(f.inserts.filter((i) => i.table === 'users')).toHaveLength(1);
  });
  it('keeps duplicate email registration neutral instead of creating a second user', async () => {
    const f = fixture([[]]);
    expect(
      await f.repo.register(
        'known@example.org',
        'hash',
        'token-hash',
        300,
        'Вилена',
        'Вилена_арт',
      ),
    ).toEqual({});
    expect(f.inserts).toHaveLength(1);
  });
  it('retains Telegram ID and uses a fallback when its preferred username is already occupied', async () => {
    const f = fixture([[], [{ id: 'telegram-user' }]]);
    await (f.repo as any).createUserWithFallback({
      tgId: '123456789',
      username: 'occupied_nick',
    });
    expect(f.inserts[0].values.username).toBe('occupied_nick');
    expect(f.inserts[1].values.username).toMatch(/^Пользователь\d+$/);
    expect(f.inserts.every((i) => i.values.tgId === '123456789')).toBe(true);
    expect(
      f.inserts.every(
        (i) => i.values.firstName === 'Пользователь' && i.values.email === null,
      ),
    ).toBe(true);
  });
  it('uses bounded collision retries for Telegram without changing its permanent ID', async () => {
    const f = fixture([]);
    await expect(
      (f.repo as any).createUserWithFallback({ tgId: '123456789' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.inserts).toHaveLength(16);
  });
});
