import knex from 'knex';
import { Model } from 'objection';
import { ReportPhotoCleanupRepository } from './report-photo-cleanup.repository';
import { ReportPhotoType as Type } from './report-photo.type';
import { up } from '../../../../database/migrations/core/20261116000000_report_photo_cleanup_lease';
import { up as thumbnailsUp } from '../../../../database/migrations/core/20261125000000_report_thumbnails';

describe('Cleanup leases SQL (no database)', () => {
  const db = knex({ client: 'pg' });
  let sql: any, result: any;
  const claim = { id: 'report', photoCleanupToken: 'owner-token' };
  beforeEach(() => {
    result = 1;
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            sql = builder.toSQL();
            return result;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it('selects a bounded keyset batch of approved, expired reports with remaining keys and no live lease', async () => {
    result = [];
    await new ReportPhotoCleanupRepository().findBatch('cursor', 25);
    expect(sql.sql).toContain(
      '"approvedAt" <= clock_timestamp() - interval \'168 hours\'',
    );
    expect(sql.sql).toContain('"status" = ?');
    expect(sql.bindings).toContain('approved');
    expect(sql.sql).toContain(
      '"startPhotoKey" is not null or "finishPhotoKey" is not null or "sagaScreenshotKey" is not null',
    );
    expect(sql.sql).toContain(
      '"photoCleanupUntil" is null or "photoCleanupUntil" <= clock_timestamp()',
    );
    expect(sql.sql).toContain('"id" > ?');
    expect(sql.sql).toContain('order by "id" asc limit ?');
    expect(sql.bindings).toContain(25);
  });
  it('atomically claims a report and returns its current keys without opening a transaction around network work', async () => {
    result = [claim];
    expect(await new ReportPhotoCleanupRepository().claim('report')).toEqual(
      claim,
    );
    expect(sql.sql).toContain('update "reports" set');
    expect(sql.sql).toContain('"photoCleanupUntil" <= clock_timestamp()');
    expect(sql.sql).toContain(
      'returning "id", "photoCleanupToken", "startPhotoKey", "finishPhotoKey", "sagaScreenshotKey", "startThumbnailKey", "finishThumbnailKey", "photoCleanupKeys"',
    );
    expect(sql.sql).toContain("clock_timestamp() + interval '5 minutes'");
  });
  it('a competing claim returns no row and cannot steal an active lease', async () => {
    result = [];
    expect(
      await new ReportPhotoCleanupRepository().claim('report'),
    ).toBeUndefined();
  });
  it.each(['refreshFile', 'clearKey'] as const)(
    'fences %s by exact saved key, status, age, token and unexpired lease',
    async (method) => {
      const repo = new ReportPhotoCleanupRepository();
      expect(await repo[method](claim, Type.finish, 'exact-key')).toBe(true);
      expect(sql.sql).toContain('"finishPhotoKey" = ?');
      expect(sql.sql).toContain('"photoCleanupToken" = ?');
      expect(sql.sql).toContain('"photoCleanupUntil" > clock_timestamp()');
      expect(sql.sql).toContain('"approvedAt" <= clock_timestamp()');
      expect(sql.bindings).toContain('owner-token');
      expect(sql.bindings).toContain('exact-key');
      if (method === 'clearKey') {
        expect(sql.sql).toContain('set "finishPhotoKey" = ?');
        expect(sql.bindings[0]).toBeNull();
        for (const forbidden of [
          'totalStitches',
          'reportStitchGrants',
          'reportReviewHistory',
          'stitchesNormalized',
          'delete from',
        ])
          expect(sql.sql).not.toContain(forbidden);
      }
    },
  );
  it.each(['refreshUnused', 'clearUnused'] as const)(
    'fences %s by live lease, due staging deadline and no active references',
    async (method) => {
      await new ReportPhotoCleanupRepository()[method](claim, 'unused');
      expect(sql.sql).toContain('"photoCleanupUntil" > clock_timestamp()');
      expect(sql.sql).toContain(
        '("photoCleanupKeys"->>?::text)::timestamptz <= clock_timestamp()',
      );
      expect(sql.sql).toContain('"startThumbnailKey" IS DISTINCT FROM ?');
      expect(sql.sql).toContain('"finishPhotoKey" IS DISTINCT FROM ?');
      expect(sql.bindings).toContain('unused');
      expect(sql.bindings).toContain('owner-token');
      expect(sql.sql).not.toContain('delete from');
    },
  );
  it('adds nullable thumbnail keys and durable cleanup metadata without any backfill', async () => {
    const statements: string[] = [];
    jest.mocked(db.client.runner).mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const queries = builder.toSQL();
            for (const q of Array.isArray(queries) ? queries : [queries])
              statements.push(q.sql);
          },
        }) as any,
    );
    await thumbnailsUp(db);
    expect(statements.join(' ')).toContain('"startThumbnailKey" text null');
    expect(statements.join(' ')).toContain('"finishThumbnailKey" text null');
    expect(statements.join(' ')).toContain('"photoCleanupKeys" jsonb not null');
    expect(statements.every((sql) => sql.startsWith('alter table'))).toBe(true);
  });
  it("releases only its own lease and never clears another worker's ownership", async () => {
    await new ReportPhotoCleanupRepository().release(claim);
    expect(sql.sql).toContain('"photoCleanupToken" = ?');
    expect(sql.bindings).toEqual([null, null, 'report', 'owner-token']);
  });
  it('adds only lease columns and a candidate index without changing historical reports or statistics', async () => {
    const statements: string[] = [];
    jest.mocked(db.client.runner).mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const queries = builder.toSQL();
            for (const q of Array.isArray(queries) ? queries : [queries])
              statements.push(q.sql);
          },
        }) as any,
    );
    await up(db);
    expect(statements.join('\n')).toContain('"photoCleanupToken" uuid null');
    expect(statements.every((s) => /^(alter|create)\b/i.test(s))).toBe(true);
    expect(statements.join('\n')).not.toContain('totalStitches');
  });
});
