import { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('reports', (t) => {
    t.uuid('reviewAssignmentId').nullable();
    t.index(
      ['status', 'reviewExpiresAt', 'id'],
      'reports_expiring_reviews_idx',
    );
  });
  await knex('reports')
    .where({ status: 'inReview' })
    .update({ reviewAssignmentId: knex.raw('gen_random_uuid()') });
  await knex.raw(`ALTER TABLE reports ADD CONSTRAINT reports_active_review_assignment CHECK
    (status <> 'inReview' OR ("reviewerId" IS NOT NULL AND "reviewExpiresAt" IS NOT NULL AND "reviewAssignmentId" IS NOT NULL))`);
  await knex.schema.createTable('reportReviewHistory', (t) => {
    t.uuid('id').primary();
    t.uuid('reportId')
      .notNullable()
      .references('id')
      .inTable('reports')
      .onDelete('RESTRICT')
      .index();
    t.uuid('reviewerId')
      .notNullable()
      .references('id')
      .inTable('users')
      .onDelete('RESTRICT')
      .index();
    // One terminal event per assignment, even when cron and HTTP compete.
    t.uuid('reviewAssignmentId').notNullable().unique();
    t.string('action', 16).notNullable();
    t.text('reviewerComment').nullable();
    t.timestamp('actedAt', { useTz: true }).notNullable();
    t.timestamps(true, true, true);
    t.check("action IN ('approved', 'rejected', 'skipped', 'expired')");
    t.check(
      `action <> 'rejected' OR ("reviewerComment" IS NOT NULL AND length(btrim("reviewerComment")) > 0)`,
    );
  });
  await knex.raw(`CREATE FUNCTION prevent_report_review_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'reportReviewHistory is append-only'; END; $$`);
  await knex.raw(`CREATE TRIGGER report_review_history_immutable BEFORE UPDATE OR DELETE ON "reportReviewHistory"
    FOR EACH ROW EXECUTE FUNCTION prevent_report_review_history_mutation()`);
  await knex.schema.createTable('reportReviewSkips', (t) => {
    t.uuid('reportId')
      .notNullable()
      .references('id')
      .inTable('reports')
      .onDelete('CASCADE');
    t.uuid('reviewerId')
      .notNullable()
      .references('id')
      .inTable('users')
      .onDelete('CASCADE');
    t.timestamp('createdAt', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    t.primary(['reportId', 'reviewerId']);
  });
  // Preserve the previous current exclusion without inventing historical events.
  await knex.raw(`INSERT INTO "reportReviewSkips" ("reportId", "reviewerId", "createdAt")
    SELECT id, "skipReviewerId", COALESCE("updatedAt", "createdAt") FROM reports
    WHERE status = 'pending' AND "skipReviewerId" IS NOT NULL`);
}

export async function down(knex: Knex) {
  if (await knex('reportReviewHistory').first('id'))
    throw new Error(
      'Review history is permanent; rollback requires an explicit data-preservation migration',
    );
  await knex.schema
    .dropTable('reportReviewSkips')
    .dropTable('reportReviewHistory');
  await knex.raw('DROP FUNCTION prevent_report_review_history_mutation()');
  await knex.raw(
    'ALTER TABLE reports DROP CONSTRAINT reports_active_review_assignment',
  );
  await knex.schema.alterTable('reports', (t) => {
    t.dropIndex([], 'reports_expiring_reviews_idx');
    t.dropColumn('reviewAssignmentId');
  });
}
