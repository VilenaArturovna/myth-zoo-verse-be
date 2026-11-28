import knex from 'knex';
import { Model } from 'objection';
import { EmbroideryPhotoCleanupRepository } from './photo-cleanup.repository';
import { photoKeys } from './photo-keys';
import {
  up,
  down,
  config,
} from '../../../../database/migrations/core/20261128030000_embroidery_photo_uploads';
const projectId = '00000000-0000-4000-8000-000000000001',
  token = '00000000-0000-4000-8000-000000000002';
const keys = Object.values(photoKeys(projectId, token));
describe('Embroidery cleanup journal and migration PostgreSQL SQL (no database)', () => {
  const db = knex({ client: 'pg' }),
    repository = new EmbroideryPhotoCleanupRepository();
  const claim = { key: keys[0], projectId, leaseToken: token };
  let statements: { sql: string; bindings: any[]; rendered: string }[],
    affected: number,
    failRollback: boolean;
  beforeEach(() => {
    statements = [];
    affected = 1;
    failRollback = false;
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const result = builder.toSQL(),
              all = Array.isArray(result) ? result : [result];
            for (const q of all)
              statements.push({
                sql: q.sql,
                bindings: q.bindings ?? [],
                rendered: db.raw(q.sql, q.bindings ?? []).toQuery(),
              });
            const q = all[0];
            if (failRollback && q.sql.startsWith('DO $$'))
              throw new Error('Cannot rollback with pending photo cleanup');
            if (q.sql.includes('for update'))
              return keys.map((key) => ({ key }));
            if (q.sql.startsWith('update') && q.sql.includes('returning'))
              return [claim];
            if (q.sql.startsWith('update') || q.sql.startsWith('delete'))
              return affected;
            return [];
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  const sql = () => statements.map((s) => s.rendered).join('\n');
  it('durably stages both new keys before S3 and locks an unexpired, unclaimed reservation before publication', async () => {
    await repository.stage(db as any, projectId, token, keys);
    expect(sql()).toContain('insert into "embroideryPhotoCleanup"');
    expect(sql()).toContain("interval '1 hour'");
    expect(statements[0].bindings).toContain(keys[0]);
    expect(statements[0].bindings).toContain(keys[1]);
    expect(await repository.reserveForPublish(db as any, token, keys)).toBe(
      true,
    );
    expect(sql()).toContain('"leaseToken" is null');
    expect(sql()).toContain('"eligibleAt" > clock_timestamp()');
    expect(sql()).toContain('for update');
    await repository.published(db as any, token, keys);
    expect(statements.at(-1).sql).toContain(
      'delete from "embroideryPhotoCleanup"',
    );
    expect(statements.at(-1).bindings).toContain(token);
  });
  it('enqueues retired keys atomically and retains failed/ambiguous PUT tombstones for repeated deletion', async () => {
    await repository.enqueue(db as any, projectId, keys);
    expect(sql()).toContain('on conflict ("key") do nothing');
    statements = [];
    await repository.abandon(projectId, token, keys);
    expect(sql()).toContain('on conflict ("key") do update');
    expect(sql()).toContain('"reservationToken" =');
    expect(sql()).toContain('"retainUntil"');
    expect(sql()).toContain("interval '1 hour'");
    expect(sql()).not.toContain('delete from');
  });
  it('claims due work with an expiring atomic lease and refreshes only keys unreferenced anywhere in the database', async () => {
    expect(await repository.claim(keys[0])).toEqual(claim);
    expect(sql()).toContain('"eligibleAt" <= clock_timestamp()');
    expect(sql()).toContain('"leaseUntil" <= clock_timestamp()');
    expect(sql()).toContain('returning "key", "projectId", "leaseToken"');
    statements = [];
    expect(await repository.refreshUnused(claim)).toBe(true);
    expect(sql()).toContain('NOT (EXISTS');
    expect(sql()).toContain('"imageKey" =');
    expect(sql()).toContain('"thumbnailKey" =');
    expect(sql()).toContain('"coverKey" =');
    expect(sql()).toContain('"coverThumbnailKey" =');
    expect(sql()).toContain('"leaseUntil" > clock_timestamp()');
    expect(sql()).not.toContain('"deletedAt"'); // Current files remain protected even while their project is in trash.
  });
  it('acknowledges only completed eligible cleanup and otherwise releases with a durable retry deadline', async () => {
    await repository.finish(claim);
    expect(sql()).toContain(
      '"retainUntil" is null or "retainUntil" <= clock_timestamp()',
    );
    statements = [];
    affected = 0;
    await repository.finish(claim);
    expect(statements).toHaveLength(2);
    expect(sql()).toContain("interval '5 minutes'");
    expect(sql()).toContain('"leaseToken" = NULL');
  });
  it('finds deterministic bounded batches, optionally scoped to one project', async () => {
    await repository.candidates(projectId);
    expect(sql()).toContain('order by "eligibleAt" asc, "key" asc');
    expect(sql()).toContain(projectId);
    expect(sql()).toContain('limit 25');
  });
  it('separates the 5 MB source restriction from main output size and creates a cleanup journal that survives hard deletion', async () => {
    await up(db);
    expect(config.transaction).toBe(true);
    expect(sql()).toContain('"sourceSizeBytes" integer null');
    expect(sql()).toContain('CHECK ("sourceSizeBytes" BETWEEN 1 AND 5242880)');
    expect(sql()).toContain('CHECK ("sizeBytes" > 0)');
    expect(sql()).toContain('pg_get_constraintdef');
    expect(sql()).toContain('create table "embroideryPhotoCleanup"');
    expect(sql()).toContain('"retainUntil" timestamptz');
    expect(sql()).toContain('"leaseUntil" timestamptz');
    const journal = statements.find((s) =>
      s.sql.startsWith('create table "embroideryPhotoCleanup"'),
    );
    expect(journal.sql).not.toContain('references');
    expect(sql()).not.toMatch(
      /reports|"users"|totalStitches|embroideryEntries|drop table/i,
    );
    expect(sql()).not.toContain(
      'drop constraint "embroideryphotos_projectid_slot_unique"',
    );
  });
  it('guards rollback before mutation if cleanup would be lost or the old size constraint cannot represent current files', async () => {
    failRollback = true;
    await expect(down(db)).rejects.toThrow('pending photo cleanup');
    expect(statements).toHaveLength(1);
    expect(sql()).toContain('"sizeBytes" > 5242880');
    expect(sql()).not.toContain('drop table');
  });
  it('restores the old metadata schema only after the safe rollback guard', async () => {
    await down(db);
    expect(statements[0].sql).toContain('DO $$');
    expect(sql()).toContain('drop table "embroideryPhotoCleanup"');
    expect(sql()).toContain('drop column "sourceSizeBytes"');
    expect(sql()).toContain('"sizeBytes" <= 5242880');
  });
});
