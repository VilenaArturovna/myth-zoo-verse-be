import { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('reports', (t) => {
    t.uuid('photoCleanupToken').nullable();
    t.timestamp('photoCleanupUntil', { useTz: true }).nullable();
  });
  await knex.raw(`CREATE INDEX reports_photo_cleanup_candidates ON reports (id)
    WHERE status = 'approved' AND ("startPhotoKey" IS NOT NULL OR "finishPhotoKey" IS NOT NULL OR "sagaScreenshotKey" IS NOT NULL)`);
}
export async function down(knex: Knex) {
  await knex.raw('DROP INDEX reports_photo_cleanup_candidates');
  await knex.schema.alterTable('reports', (t) => {
    t.dropColumn('photoCleanupToken');
    t.dropColumn('photoCleanupUntil');
  });
}
