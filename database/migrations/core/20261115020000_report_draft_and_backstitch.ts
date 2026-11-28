import { Knex } from 'knex';

export async function up(knex: Knex) {
  // Deliberately fail on pre-existing duplicate drafts instead of deleting user data.
  await knex.raw(
    `CREATE UNIQUE INDEX reports_one_draft_per_user ON reports ("userId") WHERE status = 'draft'`,
  );
  // stitchesRaw is JSONB, not a set of individual SQL columns. Historical totals stay unchanged.
  await knex('reports')
    .whereRaw(`"stitchesRaw"->'backstitch' IS NULL`)
    .update({
      stitchesRaw: knex.raw(
        `jsonb_set("stitchesRaw", '{backstitch}', '0'::jsonb, true)`,
      ),
    });
}

export async function down(knex: Knex) {
  await knex.raw('DROP INDEX reports_one_draft_per_user');
  // Keep recorded backstitch values; dropping a JSON key would destroy report data.
}
