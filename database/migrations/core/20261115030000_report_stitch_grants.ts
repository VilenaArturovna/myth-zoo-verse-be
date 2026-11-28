import { Knex } from 'knex';

export async function up(knex: Knex) {
  // Structure only: historical approvals and user statistics are intentionally untouched.
  await knex.schema.createTable('reportStitchGrants', (t) => {
    t.uuid('id').primary();
    t.uuid('reportId')
      .notNullable()
      .references('id')
      .inTable('reports')
      .onDelete('RESTRICT');
    t.unique(['reportId'], { indexName: 'report_stitch_grants_report_unique' });
    t.uuid('userId')
      .notNullable()
      .references('id')
      .inTable('users')
      .onDelete('RESTRICT')
      .index();
    t.integer('stitchesNormalized').notNullable();
    t.integer('calculationVersion').notNullable();
    t.timestamp('createdAt', { useTz: true }).notNullable();
    t.check('"stitchesNormalized" > 0');
    t.check('"calculationVersion" > 0');
  });
  await knex.raw(`CREATE FUNCTION prevent_report_stitch_grant_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'reportStitchGrants is append-only'; END; $$`);
  await knex.raw(`CREATE TRIGGER report_stitch_grants_immutable BEFORE UPDATE OR DELETE ON "reportStitchGrants"
    FOR EACH ROW EXECUTE FUNCTION prevent_report_stitch_grant_mutation()`);
}

export async function down(knex: Knex) {
  if (await knex('reportStitchGrants').first('id')) {
    throw new Error(
      'Stitch grants are permanent; rollback requires an explicit data-preservation migration',
    );
  }
  await knex.schema.dropTable('reportStitchGrants');
  await knex.raw('DROP FUNCTION prevent_report_stitch_grant_mutation()');
}
