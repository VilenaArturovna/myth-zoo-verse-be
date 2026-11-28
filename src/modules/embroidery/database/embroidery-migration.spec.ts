import knex from 'knex';
import { EmbroideryTables, PlatformTables } from '@libs/tables';
import {
  up,
  down,
  config,
} from '../../../../database/migrations/core/20261128000000_embroidery_diary';

// Compile the real migration using the PostgreSQL dialect; never execute SQL.
describe('Embroidery migration SQL contracts (no database)', () => {
  const db = knex({ client: 'pg' });
  let statements: string[];
  beforeEach(() => {
    statements = [];
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const compiled = builder.toSQL();
            for (const q of Array.isArray(compiled) ? compiled : [compiled]) {
              statements.push(db.raw(q.sql, q.bindings ?? []).toQuery());
            }
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  const table = (name: string) =>
    statements.find((s) => s.startsWith(`create table "${name}"`));

  it('creates only the new tables in a transaction without modifying existing data', async () => {
    await up(db);
    expect(config.transaction).toBe(true);
    expect(statements.filter((s) => s.startsWith('create table')).length).toBe(
      11,
    );
    for (const name of [
      ...Object.values(EmbroideryTables),
      ...Object.values(PlatformTables),
    ])
      expect(table(name)).toBeDefined();
    expect(statements.every((s) => /^(create|alter)\b/i.test(s))).toBe(true);
    expect(statements.join('\n')).not.toMatch(
      /reports|totalStitches|stitchesNormalized|codeWord|zoo/i,
    );
  });
  it('stores five statuses, independent tracking methods, nullable integer plans and exact decimals', async () => {
    await up(db);
    const sql = table(EmbroideryTables.projects);
    for (const status of [
      'planned',
      'inProgress',
      'paused',
      'abandoned',
      'completed',
    ])
      expect(sql).toContain(`'${status}'`);
    expect(sql).toContain(
      '"trackingMethod" text check ("trackingMethod" in (\'stitches\', \'percentage\'))',
    );
    for (const kind of [
      'Crosses',
      'HalfCrosses',
      'Petits',
      'Beads',
      'Backstitch',
    ]) {
      expect(sql).toContain(`"total${kind}" integer null`);
      expect(sql).toContain(`"total${kind}" >= 0`);
      expect(sql).toContain(`"initial${kind}" integer not null default '0'`);
    }
    expect(sql).toContain('"initialPercentage" decimal(9, 4)');
    expect(sql).toContain('"initialMinutes" integer');
    expect(sql).not.toMatch(/unique|float|double|<= 100/i);
  });
  it('permits multiple diary entries per date, enforces nonnegative deltas, and uniquely identifies likes', async () => {
    await up(db);
    const entry = table(EmbroideryTables.entries);
    expect(entry).toContain('"reportDate" date not null');
    expect(entry).toContain('"deltaPercentage" decimal(9, 4)');
    expect(entry).toContain('"minutes" integer null');
    expect(entry).not.toContain('unique');
    expect(entry).not.toMatch(/<= 100|period|reportId|userId/);
    for (const kind of [
      'Crosses',
      'HalfCrosses',
      'Petits',
      'Beads',
      'Backstitch',
    ])
      expect(entry).toContain(`"delta${kind}" >= 0`);
    expect(table(EmbroideryTables.likes)).toContain(
      'primary key ("userId", "projectId")',
    );
    expect(statements.join('\n')).toContain(
      'on "embroideryEntries" ("projectId", "reportDate")',
    );
  });
  it('represents creation and backdated history in an unambiguous effective order', async () => {
    await up(db);
    const history = table(EmbroideryTables.statusEvents);
    expect(history).toContain('"previousStatus" text');
    expect(history).not.toContain('"previousStatus" text not null');
    expect(history).toContain('"effectiveAt" timestamptz not null');
    expect(statements.join('\n')).toContain(
      'unique ("projectId", "effectiveAt")',
    );
    expect(statements.join('\n')).toContain('WHERE "previousStatus" IS NULL');
    expect(history).toContain('"createdAt" timestamptz not null');
  });
  it('enforces cover/process slots, safe image metadata and deterministic upload ordering', async () => {
    await up(db);
    const photo = table(EmbroideryTables.photos);
    for (const mime of ['image/jpeg', 'image/png', 'image/webp'])
      expect(photo).toContain(mime);
    expect(photo).toContain('"slot" BETWEEN 1 AND 3');
    expect(photo).toContain('"slot" = 0');
    expect(photo).toContain('"sizeBytes" <= 5242880');
    expect(photo).toContain('"width" > 0 AND "height" > 0');
    expect(photo).not.toMatch(/reportId|entryId|url|heic|heif/i);
    expect(statements.join('\n')).toContain('unique ("projectId", "slot")');
    expect(statements.join('\n')).toContain(
      '("projectId", "uploadedAt", "id")',
    );
  });
  it('preserves wishlist source independence, enforces complaint targets and comment project integrity', async () => {
    await up(db);
    const sql = statements.join('\n');
    expect(sql).toContain(
      'foreign key ("sourceProjectId") references "embroideryProjects" ("id") on delete SET NULL',
    );
    expect(sql).toContain(
      'foreign key ("designerId") references "embroideryDesigners" ("id") on delete SET NULL',
    );
    expect(sql).toContain(
      'foreign key ("parentId", "projectId") references "embroideryComments" ("id", "projectId") on delete CASCADE',
    );
    expect(table(EmbroideryTables.complaints)).toContain(
      '("projectId" IS NOT NULL)::int + ("commentId" IS NOT NULL)::int = 1',
    );
    for (const name of [
      EmbroideryTables.statusEvents,
      EmbroideryTables.entries,
      EmbroideryTables.photos,
      EmbroideryTables.likes,
      EmbroideryTables.comments,
      EmbroideryTables.complaints,
      PlatformTables.notifications,
    ]) {
      expect(sql).toContain(`alter table "${name}" add constraint`);
      expect(sql).toMatch(
        new RegExp(
          `alter table "${name}"[^\\n]+references "embroideryProjects" \\("id"\\) on delete CASCADE`,
        ),
      );
    }
    expect(table(EmbroideryTables.entries)).not.toContain('visibility');
    expect(table(EmbroideryTables.wishlist)).not.toContain('visibility');
    expect(table(PlatformTables.notifications)).toContain('"data" jsonb');
  });
  it('indexes ownership, status, trash, dates, links, moderation, notifications and trigram search', async () => {
    await up(db);
    const sql = statements.join('\n');
    for (const fields of [
      '"userId", "status", "deletedAt"',
      '"visibility", "status", "createdAt"',
      '"userId", "isPinned", "pinnedPosition"',
      '"projectId", "createdAt"',
      '"status", "createdAt"',
      '"recipientId", "readAt", "createdAt"',
    ])
      expect(sql).toContain(`(${fields})`);
    expect(sql).toContain('WHERE "deletedAt" IS NOT NULL');
    expect(sql).toContain('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    expect(statements.filter((s) => s.includes('gin_trgm_ops'))).toHaveLength(
      4,
    );
    for (const name of Object.values(EmbroideryTables)) {
      if (name === EmbroideryTables.designers) continue;
      expect(
        statements.some(
          (s) => s.startsWith('create index') && s.includes(`on "${name}"`),
        ),
      ).toBe(true);
    }
  });
  it('drops only new tables in reverse dependency order and retains shared extensions', async () => {
    await up(db);
    const created = statements
      .filter((s) => s.startsWith('create table'))
      .map((s) => /^create table "([^"]+)"/.exec(s)[1]);
    statements = [];
    await down(db);
    expect(statements).toEqual(
      created.reverse().map((name) => `drop table "${name}"`),
    );
  });
});
