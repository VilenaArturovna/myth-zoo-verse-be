import { Knex } from 'knex';

export const config = { transaction: true };
// Keep migration contracts independent of future application enum changes.
const statuses = ['planned', 'inProgress', 'paused', 'abandoned', 'completed'];
const stitches = ['Crosses', 'HalfCrosses', 'Petits', 'Beads', 'Backstitch'];
const tables = [
  'embroideryDesigners',
  'embroideryDesignerAliases',
  'embroideryProjects',
  'embroideryStatusEvents',
  'embroideryEntries',
  'embroideryPhotos',
  'embroideryWishlist',
  'embroideryLikes',
  'embroideryComments',
  'embroideryComplaints',
  'notifications',
];
function id(t: Knex.CreateTableBuilder, knex: Knex) {
  t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
}
function ref(
  t: Knex.CreateTableBuilder,
  field: string,
  target: string,
  nullable = false,
  onDelete = 'CASCADE',
) {
  const column = t.uuid(field);
  if (!nullable) column.notNullable();
  column.references('id').inTable(target).onDelete(onDelete);
  t.index(field);
}
function nonnegative(
  t: Knex.CreateTableBuilder,
  field: string,
  nullable = false,
  decimal = false,
) {
  const column = decimal ? t.decimal(field, 9, 4) : t.integer(field);
  if (nullable) column.nullable();
  else column.notNullable().defaultTo(0);
  t.check('?? >= 0', [field]);
}
function imageKeys(t: Knex.CreateTableBuilder) {
  t.text('imageKey').notNullable();
  t.text('thumbnailKey').notNullable();
  t.string('mimeType').notNullable();
  t.integer('sizeBytes').notNullable();
  t.integer('width').notNullable();
  t.integer('height').notNullable();
  t.check('?? IN (?, ?, ?)', [
    'mimeType',
    'image/jpeg',
    'image/png',
    'image/webp',
  ]);
  t.check('?? > 0 AND ?? <= 5242880', ['sizeBytes', 'sizeBytes']);
  t.check('?? > 0 AND ?? > 0', ['width', 'height']);
}

export async function up(knex: Knex) {
  // Extensions are managed by migrations in this repository. Shared extension is retained on rollback.
  await knex.raw('CREATE EXTENSION IF NOT EXISTS pg_trgm');
  await knex.schema.createTable('embroideryDesigners', (t) => {
    id(t, knex);
    t.text('name').notNullable();
    t.check('length(btrim(??)) > 0', ['name']);
    t.timestamps(true, true, true);
  });
  await knex.schema.createTable('embroideryDesignerAliases', (t) => {
    id(t, knex);
    ref(t, 'designerId', 'embroideryDesigners');
    t.text('name').notNullable();
    t.check('length(btrim(??)) > 0', ['name']);
    t.timestamps(true, true, true);
    t.unique(['designerId', 'name']);
  });
  await knex.schema.createTable('embroideryProjects', (t) => {
    id(t, knex);
    ref(t, 'userId', 'users');
    ref(t, 'designerId', 'embroideryDesigners', true, 'SET NULL');
    t.text('title').notNullable();
    t.check('length(btrim(??)) > 0', ['title']);
    t.text('article').nullable();
    t.text('technique').notNullable();
    t.check('length(btrim(??)) > 0', ['technique']);
    t.enum('trackingMethod', ['stitches', 'percentage']).notNullable();
    t.enum('status', statuses).notNullable().defaultTo('planned');
    t.text('description').nullable();
    t.text('notes').nullable();
    t.enum('visibility', ['private', 'public'])
      .notNullable()
      .defaultTo('private');
    t.date('startedAt').nullable();
    t.date('completedAt').nullable();
    t.timestamp('deletedAt', { useTz: true }).nullable();
    t.boolean('isPinned').notNullable().defaultTo(false);
    nonnegative(t, 'pinnedPosition', true);
    for (const field of ['chartWidth', 'chartHeight', 'colorCount'])
      nonnegative(t, field, true);
    for (const field of ['finishedWidthCm', 'finishedHeightCm', 'fabricCount'])
      nonnegative(t, field, true, true);
    for (const field of ['fabricType', 'fabricColor', 'threadManufacturer'])
      t.text(field).nullable();
    t.enum('patternType', ['electronic', 'paper']).nullable();
    for (const kind of stitches) {
      nonnegative(t, `total${kind}`, true);
      nonnegative(t, `initial${kind}`);
    }
    nonnegative(t, 'initialPercentage', false, true);
    nonnegative(t, 'initialMinutes');
    t.timestamps(true, true, true);
    t.check('?? IS NULL OR ?? IS NULL OR ?? >= ??', [
      'startedAt',
      'completedAt',
      'completedAt',
      'startedAt',
    ]);
    t.index(['userId', 'status', 'deletedAt']);
    t.index(['visibility', 'status', 'createdAt']);
    t.index(['userId', 'isPinned', 'pinnedPosition']);
    t.index('startedAt');
    t.index('completedAt');
  });
  await knex.raw(
    'CREATE INDEX embroidery_projects_trash_idx ON "embroideryProjects" ("deletedAt") WHERE "deletedAt" IS NOT NULL',
  );
  await knex.schema.createTable('embroideryStatusEvents', (t) => {
    id(t, knex);
    ref(t, 'projectId', 'embroideryProjects');
    // NULL previousStatus represents creation, including a historical completed project.
    t.enum('previousStatus', statuses).nullable();
    t.enum('newStatus', statuses).notNullable();
    t.timestamp('effectiveAt', { useTz: true }).notNullable();
    t.timestamp('createdAt', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    // Exact instants cannot conflict; backdated edits and transitions belong to the service layer.
    t.unique(['projectId', 'effectiveAt']);
  });
  await knex.raw(
    'CREATE UNIQUE INDEX embroidery_status_creation_idx ON "embroideryStatusEvents" ("projectId") WHERE "previousStatus" IS NULL',
  );
  await knex.schema.createTable('embroideryEntries', (t) => {
    id(t, knex);
    ref(t, 'projectId', 'embroideryProjects');
    t.date('reportDate').notNullable();
    for (const kind of stitches) nonnegative(t, `delta${kind}`);
    nonnegative(t, 'deltaPercentage', false, true);
    nonnegative(t, 'minutes', true);
    t.timestamps(true, true, true);
    t.index(['projectId', 'reportDate']);
  });
  await knex.schema.createTable('embroideryPhotos', (t) => {
    id(t, knex);
    ref(t, 'projectId', 'embroideryProjects');
    t.enum('type', ['manufacturer', 'personal', 'process']).notNullable();
    // Slot 0 is the cover; slots 1..3 enforce the process photo limit under concurrency.
    t.integer('slot').notNullable();
    t.check('(?? = 0 AND ?? IN (?, ?)) OR (?? BETWEEN 1 AND 3 AND ?? = ?)', [
      'slot',
      'type',
      'manufacturer',
      'personal',
      'slot',
      'type',
      'process',
    ]);
    t.unique(['projectId', 'slot']);
    imageKeys(t);
    t.timestamp('uploadedAt', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    t.timestamps(true, true, true);
    t.index(['projectId', 'uploadedAt', 'id']);
  });
  await knex.schema.createTable('embroideryWishlist', (t) => {
    id(t, knex);
    ref(t, 'userId', 'users');
    ref(t, 'sourceProjectId', 'embroideryProjects', true, 'SET NULL');
    ref(t, 'designerId', 'embroideryDesigners', true, 'SET NULL');
    t.text('title').notNullable();
    t.check('length(btrim(??)) > 0', ['title']);
    t.text('article').nullable();
    // Independently owned private files, never references to another project's cover.
    t.text('coverKey').nullable();
    t.text('coverThumbnailKey').nullable();
    t.check('(?? IS NULL) = (?? IS NULL)', ['coverKey', 'coverThumbnailKey']);
    t.timestamps(true, true, true);
    t.index(['userId', 'createdAt']);
  });
  await knex.schema.createTable('embroideryLikes', (t) => {
    ref(t, 'userId', 'users');
    ref(t, 'projectId', 'embroideryProjects');
    t.primary(['userId', 'projectId']);
    t.timestamp('createdAt', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.schema.createTable('embroideryComments', (t) => {
    id(t, knex);
    ref(t, 'projectId', 'embroideryProjects');
    ref(t, 'userId', 'users');
    t.uuid('parentId').nullable();
    t.text('text').notNullable();
    t.check('length(btrim(??)) > 0', ['text']);
    t.check('?? IS NULL OR ?? <> ??', ['parentId', 'parentId', 'id']);
    t.timestamp('deletedAt', { useTz: true }).nullable();
    t.timestamp('moderatedAt', { useTz: true }).nullable();
    ref(t, 'moderatorId', 'users', true, 'SET NULL');
    t.text('moderationReason').nullable();
    t.timestamps(true, true, true);
    t.unique(['id', 'projectId']);
    // Replies must belong to the same project. Depth is checked by the future service.
    t.foreign(['parentId', 'projectId'])
      .references(['id', 'projectId'])
      .inTable('embroideryComments')
      .onDelete('CASCADE');
    t.index(['parentId', 'projectId']);
    t.index(['projectId', 'createdAt']);
  });
  await knex.schema.createTable('embroideryComplaints', (t) => {
    id(t, knex);
    ref(t, 'userId', 'users');
    ref(t, 'projectId', 'embroideryProjects', true);
    ref(t, 'commentId', 'embroideryComments', true);
    t.check('(?? IS NOT NULL)::int + (?? IS NOT NULL)::int = 1', [
      'projectId',
      'commentId',
    ]);
    t.text('reason').notNullable();
    t.check('length(btrim(??)) > 0', ['reason']);
    t.enum('status', ['pending', 'resolved', 'dismissed'])
      .notNullable()
      .defaultTo('pending');
    t.timestamps(true, true, true);
    t.index(['status', 'createdAt']);
  });
  await knex.schema.createTable('notifications', (t) => {
    id(t, knex);
    ref(t, 'recipientId', 'users');
    ref(t, 'actorId', 'users', true, 'SET NULL');
    // Event type and data are extensible across the platform. Catalog references retain FK integrity.
    t.text('type').notNullable();
    ref(t, 'projectId', 'embroideryProjects', true);
    ref(t, 'commentId', 'embroideryComments', true);
    t.jsonb('data').notNullable().defaultTo('{}');
    t.timestamp('readAt', { useTz: true }).nullable();
    t.timestamps(true, true, true);
    t.index(['recipientId', 'readAt', 'createdAt']);
  });
  for (const [table, column] of [
    ['embroideryDesigners', 'name'],
    ['embroideryDesignerAliases', 'name'],
    ['embroideryProjects', 'title'],
    ['embroideryProjects', 'article'],
  ]) {
    await knex.raw('CREATE INDEX ?? ON ?? USING gin (?? gin_trgm_ops)', [
      `${table}_${column}_trgm_idx`,
      table,
      column,
    ]);
  }
}

export async function down(knex: Knex) {
  for (const table of [...tables].reverse()) await knex.schema.dropTable(table);
  // pg_trgm may also be used by unrelated modules; do not remove it.
}
