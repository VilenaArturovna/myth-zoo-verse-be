import { Knex } from 'knex';
import { randomInt } from 'crypto';

// Freeze the v1 name rules in this migration; future application rule changes must not alter backfills.
const LETTER = '(?=\\p{L})[\\p{Script=Latin}\\p{Script=Cyrillic}]';
const USERNAME = new RegExp(`^(?:${LETTER}|[0-9_-]){3,30}$`, 'u');
const FIRST_NAME = new RegExp(`^(?=.*${LETTER})(?:${LETTER}|[ -]){1,50}$`, 'u');
const normalizeUsername = (value: string) => value.normalize('NFC');
const normalizeFirstName = (value: string) => value.trim().normalize('NFC');
const validUsername = (value: unknown): value is string =>
  typeof value === 'string' && USERNAME.test(normalizeUsername(value));
const validFirstName = (value: unknown): value is string =>
  typeof value === 'string' && FIRST_NAME.test(normalizeFirstName(value));
const fallbackUsername = () => `Пользователь${randomInt(1000, 1000000000)}`;

export const config = { transaction: true };

export async function up(knex: Knex) {
  await knex.raw('LOCK TABLE users IN ACCESS EXCLUSIVE MODE');
  // ICU supplies Unicode case-insensitive comparison for Cyrillic and Latin alike.
  await knex.raw(
    `CREATE COLLATION users_username_ci (provider = icu, locale = 'und-u-ks-level2', deterministic = false)`,
  );
  if (!(await knex.schema.hasColumn('users', 'firstName')))
    await knex.schema.alterTable('users', (t) =>
      t.string('firstName', 50).nullable(),
    );
  const rows = await knex('users')
    .select('*')
    .orderBy('createdAt', 'asc')
    .orderBy('id', 'asc');
  const validIds = new Set(
    rows.filter((r) => validUsername(r.username)).map((r) => r.id),
  );
  for (const row of rows) {
    let username = validUsername(row.username)
      ? normalizeUsername(row.username)
      : undefined;
    if (username) {
      const matches = await knex('users')
        .select('id')
        .whereRaw(
          'username COLLATE users_username_ci = ?::text COLLATE users_username_ci',
          [username],
        )
        .orderBy('createdAt', 'asc')
        .orderBy('id', 'asc');
      if (matches.find((r) => validIds.has(r.id))?.id !== row.id)
        username = undefined;
    }
    if (!username) {
      // Never overwrite another user's valid name, including one not yet processed.
      for (let attempt = 0; attempt < 1000; attempt++) {
        const candidate = fallbackUsername();
        const exists = await knex('users')
          .whereNot('id', row.id)
          .whereRaw(
            'username COLLATE users_username_ci = ?::text COLLATE users_username_ci',
            [candidate],
          )
          .first('id');
        if (!exists) {
          username = candidate;
          break;
        }
      }
      if (!username)
        throw new Error('Unable to allocate a unique fallback username');
    }
    const name = [row.firstName, row.first_name, row.name, row.username].find(
      validFirstName,
    );
    await knex('users')
      .where('id', row.id)
      .update({
        username,
        firstName: name ? normalizeFirstName(name) : 'Пользователь',
      });
  }
  if (await knex.schema.hasColumn('users', 'photoUrl')) {
    if (
      await knex('users')
        .whereNotNull('photoUrl')
        .whereRaw('btrim("photoUrl") <> \'\'')
        .first('id')
    )
      throw new Error(
        'Clear legacy photoUrl values before applying this migration',
      );
    await knex('users')
      .whereNotNull('photoUrl')
      .whereRaw('btrim("photoUrl") = \'\'')
      .update({ photoUrl: null });
    await knex.schema.alterTable('users', (t) =>
      t.renameColumn('photoUrl', 'avatarKey'),
    );
  } else if (!(await knex.schema.hasColumn('users', 'avatarKey')))
    await knex.schema.alterTable('users', (t) =>
      t.text('avatarKey').nullable(),
    );
  await knex.schema.alterTable('users', (t) => {
    t.string('username', 30).notNullable().alter();
    t.string('firstName', 50).notNullable().alter();
    t.dropColumn('crystals');
    t.uuid('avatarVersion')
      .notNullable()
      .defaultTo(knex.raw('gen_random_uuid()'));
    t.specificType('avatarCleanupKeys', 'text[]')
      .notNullable()
      .defaultTo(knex.raw("'{}'::text[]"));
  });
  await knex.raw(
    'CREATE UNIQUE INDEX users_username_ci_unique ON users (username COLLATE users_username_ci)',
  );
  await knex.raw(`ALTER TABLE users ADD CONSTRAINT users_username_length CHECK (char_length(username) BETWEEN 3 AND 30),
    ADD CONSTRAINT users_first_name_length CHECK (char_length("firstName") BETWEEN 1 AND 50 AND "firstName" = btrim("firstName"))`);
}
export async function down(_knex: Knex) {
  throw new Error(
    'Profile/avatar rollback requires an explicit data-preserving migration; removed crystals cannot be restored',
  );
}
