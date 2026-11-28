import { Knex } from 'knex';

export const config = { transaction: true };
export async function up(knex: Knex) {
  await knex.schema.alterTable('embroideryPhotos', (t) => {
    t.integer('sourceSizeBytes').nullable();
    t.integer('thumbnailSizeBytes').nullable();
    t.integer('thumbnailWidth').nullable();
    t.integer('thumbnailHeight').nullable();
  });
  // The old unnamed CHECK constrained optimized output rather than the ORIGINAL upload.
  await knex.raw(`DO $$ DECLARE item record; BEGIN
    FOR item IN SELECT conname FROM pg_constraint
      WHERE conrelid = '"embroideryPhotos"'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%"sizeBytes"%'
    LOOP EXECUTE format('ALTER TABLE "embroideryPhotos" DROP CONSTRAINT %I', item.conname); END LOOP;
  END $$`);
  await knex.raw(`ALTER TABLE "embroideryPhotos"
    ADD CONSTRAINT embroidery_photo_output_bytes CHECK ("sizeBytes" > 0),
    ADD CONSTRAINT embroidery_photo_source_bytes CHECK ("sourceSizeBytes" BETWEEN 1 AND 5242880),
    ADD CONSTRAINT embroidery_photo_thumbnail_metadata CHECK (("thumbnailSizeBytes" IS NULL OR "thumbnailSizeBytes" > 0)
      AND ("thumbnailWidth" IS NULL OR "thumbnailWidth" > 0) AND ("thumbnailHeight" IS NULL OR "thumbnailHeight" > 0))`);
  await knex.schema.createTable('embroideryPhotoCleanup', (t) => {
    t.text('key').primary();
    // Intentionally no cascading FK: pending cleanup must survive permanent project deletion.
    t.uuid('projectId').notNullable().index();
    t.uuid('reservationToken').nullable();
    t.timestamp('retainUntil', { useTz: true }).nullable();
    t.timestamp('eligibleAt', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    t.uuid('leaseToken').nullable();
    t.timestamp('leaseUntil', { useTz: true }).nullable();
    t.timestamp('createdAt', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    t.index(['eligibleAt', 'key']);
  });
}
export async function down(knex: Knex) {
  await knex.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "embroideryPhotoCleanup") THEN RAISE EXCEPTION 'Cannot rollback with pending photo cleanup'; END IF;
    IF EXISTS (SELECT 1 FROM "embroideryPhotos" WHERE "sizeBytes" > 5242880) THEN RAISE EXCEPTION 'Old photo schema cannot represent optimized files larger than 5 MB'; END IF;
  END $$`);
  await knex.schema.dropTable('embroideryPhotoCleanup');
  await knex.raw(`ALTER TABLE "embroideryPhotos" DROP CONSTRAINT embroidery_photo_output_bytes,
    DROP CONSTRAINT embroidery_photo_source_bytes, DROP CONSTRAINT embroidery_photo_thumbnail_metadata,
    ADD CONSTRAINT embroidery_photo_legacy_bytes CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 5242880)`);
  await knex.schema.alterTable('embroideryPhotos', (t) =>
    t.dropColumns(
      'sourceSizeBytes',
      'thumbnailSizeBytes',
      'thumbnailWidth',
      'thumbnailHeight',
    ),
  );
}
