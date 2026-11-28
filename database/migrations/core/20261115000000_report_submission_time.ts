import { Knex } from 'knex';

export async function up(knex: Knex) {
  await knex.schema.alterTable('reports', (t) => {
    t.timestamp('submittedAt', { useTz: true }).nullable();
    t.index(['status', 'submittedAt', 'id'], 'reports_review_fifo_idx');
    t.index(['reviewerId', 'status'], 'reports_reviewer_status_idx');
  });
  // Historical submission times were not stored; preserve the best available ordering.
  await knex('reports')
    .whereIn('status', ['pending', 'inReview'])
    .update({
      submittedAt: knex.raw('COALESCE("updatedAt", "createdAt")'),
    });
}

export async function down(knex: Knex) {
  await knex.schema.alterTable('reports', (t) => {
    t.dropIndex([], 'reports_review_fifo_idx');
    t.dropIndex([], 'reports_reviewer_status_idx');
    t.dropColumn('submittedAt');
  });
}
