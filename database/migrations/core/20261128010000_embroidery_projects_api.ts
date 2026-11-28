import { Knex } from 'knex';

export const config = { transaction: true };
const searchable = [
  ['embroideryProjects', 'title'],
  ['embroideryProjects', 'article'],
  ['embroideryDesigners', 'name'],
  ['embroideryDesignerAliases', 'name'],
];
export async function up(knex: Knex) {
  await knex.raw(`ALTER TABLE "embroideryProjects"
    ALTER COLUMN technique DROP NOT NULL,
    ALTER COLUMN "trackingMethod" SET DEFAULT 'stitches',
    ALTER COLUMN visibility SET DEFAULT 'public'`);
  await knex.schema.alterTable('embroideryProjects', (t) => {
    // Partial dates are disjoint from completedAt (which continues to mean an exact DATE).
    t.integer('completedYear').nullable();
    t.integer('completedMonth').nullable();
    t.check(
      '?? BETWEEN 1 AND 9999',
      ['completedYear'],
      'embroidery_completion_year',
    );
    t.check(
      '?? BETWEEN 1 AND 12',
      ['completedMonth'],
      'embroidery_completion_month',
    );
    t.check(
      '(?? IS NULL OR (?? IS NULL AND ?? IS NULL)) AND (?? IS NULL OR ?? IS NOT NULL)',
      [
        'completedAt',
        'completedYear',
        'completedMonth',
        'completedMonth',
        'completedYear',
      ],
      'embroidery_completion_precision',
    );
  });
  await knex.raw(`CREATE UNIQUE INDEX embroidery_designer_normalized_unique ON "embroideryDesigners"
    (translate(lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')), 'ё', 'е'))`);
  for (const [table, column] of searchable) {
    await knex.raw(
      "CREATE INDEX ?? ON ?? USING gin (translate(lower(??), 'ё', 'е') gin_trgm_ops)",
      [`${table}_${column}_normalized_trgm`, table, column],
    );
  }
}
export async function down(knex: Knex) {
  for (const [table, column] of [...searchable].reverse()) {
    await knex.raw('DROP INDEX ??', [`${table}_${column}_normalized_trgm`]);
  }
  await knex.raw('DROP INDEX embroidery_designer_normalized_unique');
  // Retain any newly accepted nullable technique values on rollback.
  await knex.schema.alterTable('embroideryProjects', (t) => {
    t.dropChecks([
      'embroidery_completion_year',
      'embroidery_completion_month',
      'embroidery_completion_precision',
    ]);
    t.dropColumns('completedYear', 'completedMonth');
  });
  await knex.raw(`ALTER TABLE "embroideryProjects"
    ALTER COLUMN "trackingMethod" DROP DEFAULT,
    ALTER COLUMN visibility SET DEFAULT 'private'`);
}
