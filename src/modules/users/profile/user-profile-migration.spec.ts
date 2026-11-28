import knex from 'knex';
import * as crypto from 'crypto';
import {
  up,
  down,
} from '../../../../database/migrations/core/20261122000000_user_profile_and_avatars';

describe('User profile migration (SQL/data contracts, no database)', () => {
  const db = knex({ client: 'pg' });
  let rows: any[],
    statements: any[],
    hasLegacyPhoto: boolean,
    hasFirstName: boolean;
  beforeEach(() => {
    statements = [];
    hasLegacyPhoto = false;
    hasFirstName = true;
    rows = [
      {
        id: '01',
        username: 'Пользователь2368',
        firstName: ' Вилена ',
        tgId: '111',
        email: null,
        role: 'admin',
        totalStitches: 137,
        passwordHash: null,
      },
      {
        id: '02',
        username: 'пользователь2368',
        firstName: null,
        name: 'Анна',
        tgId: null,
        email: 'private@example.org',
        role: 'user',
        totalStitches: 321,
        passwordHash: 'hash',
      },
      {
        id: '03',
        username: 'bad@name',
        firstName: null,
        tgId: '333',
        email: null,
        role: 'reviewer',
        totalStitches: 999,
        passwordHash: null,
      },
    ];
    const candidates = [2368, 9999, 9999, 8888];
    jest
      .spyOn(crypto, 'randomInt')
      .mockImplementation((() => candidates.shift() ?? 7777) as any);
    const compare = new Intl.Collator('und', { sensitivity: 'accent' });
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const compiled = builder.toSQL();
            const all = Array.isArray(compiled) ? compiled : [compiled];
            statements.push(...all);
            const q = all[0],
              sql = q.sql,
              bindings = q.bindings ?? [];
            if (sql.includes('information_schema'))
              return (
                bindings.includes('photoUrl') ||
                (hasFirstName && bindings.includes('firstName'))
              );
            if (/^update "users"/.test(sql)) {
              if (sql.includes('set "photoUrl"')) return 0;
              const fields = [
                ...sql
                  .split(' set ')[1]
                  .split(' where ')[0]
                  .matchAll(/"(\w+)" = \?/g),
              ].map((m: any) => m[1]);
              const row = rows.find((r) => r.id === bindings[fields.length]);
              fields.forEach((field, i) => (row[field] = bindings[i]));
              return 1;
            }
            if (/^select/.test(sql) && sql.includes('from "users"')) {
              if (sql.includes('"photoUrl" is not null'))
                return hasLegacyPhoto ? { id: '01' } : undefined;
              if (sql.includes('COLLATE users_username_ci')) {
                const candidate = bindings.find(
                  (b: any) =>
                    typeof b === 'string' && !['01', '02', '03'].includes(b),
                );
                let matches = rows.filter(
                  (r) => compare.compare(r.username, candidate) === 0,
                );
                if (sql.includes('"id" <> ?'))
                  matches = matches.filter((r) => r.id !== bindings[0]);
                return q.method === 'first'
                  ? matches[0]
                  : matches.map((r) => ({ id: r.id }));
              }
              return rows.map((r) => ({ ...r }));
            }
            return undefined;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it('preserves correct names, fixes case-insensitive collisions with retries, and keeps all user identities/statistics', async () => {
    const identity = rows.map(({ username, firstName, ...rest }) => rest);
    await up(db);
    expect(rows.map((r) => r.username)).toEqual([
      'Пользователь2368',
      'Пользователь9999',
      'Пользователь8888',
    ]);
    expect(rows.map((r) => r.firstName)).toEqual([
      'Вилена',
      'Анна',
      'Пользователь',
    ]);
    expect(rows.map(({ username, firstName, ...rest }) => rest)).toEqual(
      identity,
    );
    expect(crypto.randomInt).toHaveBeenCalledTimes(4);
    const sql = statements.map((s) => s.sql).join('\n');
    expect(sql).toContain('LOCK TABLE users IN ACCESS EXCLUSIVE MODE');
    expect(sql).toContain(
      "provider = icu, locale = 'und-u-ks-level2', deterministic = false",
    );
    expect(sql).toContain(
      'CREATE UNIQUE INDEX users_username_ci_unique ON users (username COLLATE users_username_ci)',
    );
    expect(sql).toContain('drop column "crystals"');
    expect(sql).toContain('rename "photoUrl" to "avatarKey"');
    expect(sql).toContain('"avatarVersion" uuid not null');
    expect(sql).toContain('"avatarCleanupKeys" text[] not null');
    const writes = statements.filter((s) => s.sql.startsWith('update "users"'));
    expect(
      writes.every(
        (s) => !/totalStitches|tgId|email|role|passwordHash/.test(s.sql),
      ),
    ).toBe(true);
  });
  it('adds firstName when absent and uses the safe default if no suitable name exists', async () => {
    hasFirstName = false;
    rows.forEach((r) => {
      delete r.firstName;
      delete r.name;
    });
    await up(db);
    expect(rows.every((r) => r.firstName === 'Пользователь')).toBe(true);
    expect(statements.map((s) => s.sql).join('\n')).toContain(
      'add column "firstName"',
    );
  });
  it('refuses to reinterpret a leftover legacy Telegram URL as an S3 key', async () => {
    hasLegacyPhoto = true;
    await expect(up(db)).rejects.toThrow('Clear legacy photoUrl');
    expect(statements.some((s) => s.sql.includes('rename "photoUrl"'))).toBe(
      false,
    );
  });
  it('does not fabricate currency amounts on rollback', async () => {
    await expect(down(db)).rejects.toThrow('data-preserving');
  });
});
