import { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('reports', (t) => {
    t.text('startThumbnailKey').nullable();
    t.text('finishThumbnailKey').nullable();
    // Per-report object cleanup state, processed by the existing daily photo job.
    // Includes staged uploads so a process crash cannot leave untracked objects.
    t.jsonb('photoCleanupKeys').notNullable().defaultTo('{}');
  });
}

export async function down(knex: Knex) {
  if (
    await knex('reports')
      .whereRaw(
        `"startThumbnailKey" IS NOT NULL OR "finishThumbnailKey" IS NOT NULL OR "photoCleanupKeys" <> '{}'::jsonb`,
      )
      .first('id')
  )
    throw new Error(
      'Delete tracked photo objects before removing thumbnail metadata',
    );
  await knex.schema.alterTable('reports', (t) => {
    t.dropColumn('startThumbnailKey');
    t.dropColumn('finishThumbnailKey');
    t.dropColumn('photoCleanupKeys');
  });
}
