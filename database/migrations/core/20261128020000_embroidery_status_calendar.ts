import { Knex } from 'knex';

export const config = { transaction: true };
export async function up(knex: Knex) {
  await knex.schema.alterTable('embroideryStatusEvents', (t) => {
    t.dropUnique(['projectId', 'effectiveAt']);
    t.date('effectiveDate').nullable();
    t.integer('sequence').nullable();
  });
  // The old API wrote startedAt at UTC midnight, or creation instants for undated projects.
  // UTC is explicit: session/server timezone must not change those calendar dates.
  await knex.raw(`WITH ordered AS (
    SELECT id, row_number() OVER (PARTITION BY "projectId" ORDER BY "effectiveAt", "createdAt", id) - 1 AS position
    FROM "embroideryStatusEvents"
  ) UPDATE "embroideryStatusEvents" e SET sequence = ordered.position,
    "effectiveDate" = (e."effectiveAt" AT TIME ZONE 'UTC')::date
    FROM ordered WHERE ordered.id = e.id`);
  // An undated initial planned state is not a fictitious start date or a chronology barrier.
  // Historical completed projects with month/year precision likewise have no invented event day.
  await knex.raw(`UPDATE "embroideryStatusEvents" e SET "effectiveDate" = CASE
    WHEN e."newStatus" = 'planned' THEN NULL
    WHEN e."newStatus" = 'completed' THEN p."completedAt"
    ELSE coalesce(p."startedAt", e."effectiveDate") END
    FROM "embroideryProjects" p WHERE e."projectId" = p.id AND e.sequence = 0`);
  await knex.raw(`UPDATE "embroideryProjects" p SET "startedAt" = e."effectiveDate"
    FROM "embroideryStatusEvents" e WHERE e."projectId" = p.id AND e.sequence = 0
    AND e."newStatus" IN ('inProgress', 'paused', 'abandoned') AND p."startedAt" IS NULL`);
  await knex.schema.alterTable('embroideryStatusEvents', (t) => {
    t.integer('sequence').notNullable().alter();
    t.dropColumn('effectiveAt');
    t.unique(['projectId', 'sequence']);
    t.index(
      ['projectId', 'effectiveDate', 'sequence'],
      'embroidery_status_calendar_idx',
    );
    // Knex's ALTER TABLE check compiler does not interpolate predicate bindings.
    // These identifiers and values are migration constants, so use literal SQL predicates.
    t.check('"sequence" >= 0', [], 'embroidery_status_sequence_nonnegative');
    t.check(
      '("sequence" = 0) = ("previousStatus" IS NULL)',
      [],
      'embroidery_status_initial_sequence',
    );
    t.check(
      `"effectiveDate" IS NOT NULL OR ("sequence" = 0 AND "previousStatus" IS NULL AND "newStatus" IN ('planned', 'completed'))`,
      [],
      'embroidery_status_date_required',
    );
    t.check(
      `"previousStatus" IS NULL OR
      ("previousStatus" = 'planned' AND "newStatus" = 'inProgress') OR
      ("previousStatus" = 'inProgress' AND "newStatus" IN ('paused', 'abandoned', 'completed')) OR
      ("previousStatus" = 'paused' AND "newStatus" IN ('inProgress', 'abandoned', 'completed')) OR
      ("previousStatus" = 'abandoned' AND "newStatus" IN ('inProgress', 'paused', 'completed'))`,
      [],
      'embroidery_status_transition',
    );
  });
}
export async function down(knex: Knex) {
  // The old schema cannot represent coincident transitions. Refuse loss rather than manufacture times.
  await knex.raw(`DO $$ BEGIN IF EXISTS (
    SELECT 1 FROM "embroideryStatusEvents"
    GROUP BY "projectId", coalesce("effectiveDate"::timestamp AT TIME ZONE 'UTC', "createdAt")
    HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'Cannot rollback calendar history containing same-day transitions'; END IF;
  IF EXISTS (
    WITH legacy AS (
      SELECT "projectId", sequence, coalesce("effectiveDate"::timestamp AT TIME ZONE 'UTC', "createdAt") AS moment
      FROM "embroideryStatusEvents"
    ), ordered AS (
      SELECT moment, lag(moment) OVER (PARTITION BY "projectId" ORDER BY sequence) AS previous_moment FROM legacy
    ) SELECT 1 FROM ordered WHERE moment < previous_moment
  ) THEN RAISE EXCEPTION 'Cannot rollback undated creation followed by a backdated start'; END IF; END $$`);
  await knex.schema.alterTable('embroideryStatusEvents', (t) => {
    t.timestamp('effectiveAt', { useTz: true }).nullable();
  });
  await knex.raw(`UPDATE "embroideryStatusEvents" SET "effectiveAt" =
    coalesce("effectiveDate"::timestamp AT TIME ZONE 'UTC', "createdAt")`);
  await knex.schema.alterTable('embroideryStatusEvents', (t) => {
    t.dropChecks([
      'embroidery_status_sequence_nonnegative',
      'embroidery_status_initial_sequence',
      'embroidery_status_date_required',
      'embroidery_status_transition',
    ]);
    t.dropIndex([], 'embroidery_status_calendar_idx');
    t.dropUnique(['projectId', 'sequence']);
    t.dropColumns('effectiveDate', 'sequence');
    t.timestamp('effectiveAt', { useTz: true }).notNullable().alter();
    t.unique(['projectId', 'effectiveAt']);
  });
}
