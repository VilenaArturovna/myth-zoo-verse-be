import knex from 'knex';
import { Model } from 'objection';
import { EmbroideryProjectRepository } from './embroidery-project.repository';
import { EmbroideryAnalyticsRepository } from '../analytics/analytics.repository';
import { emptyAggregate } from '../analytics/progress.calculator';
import { EmbroideryProjectStatus as Status } from '../types';
import { photoKeys } from '../photos/photo-keys';

const owner = '00000000-0000-4000-8000-000000000001';
const uid = (id: number) =>
  `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
describe('Personal list page aggregates and sorting (PostgreSQL SQL only)', () => {
  const db = knex({ client: 'pg' });
  const analytics = new EmbroideryAnalyticsRepository(),
    repository = new EmbroideryProjectRepository(analytics);
  let statements: any[], rows: any[], totals: any[];
  beforeEach(() => {
    statements = [];
    rows = [{ id: uid(10) }, { id: uid(11) }];
    totals = [
      {
        ...emptyAggregate(),
        projectId: uid(10),
        crosses: '20',
        lastReportDate: '2026-11-25',
      },
    ];
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest
      .spyOn((db as any).context, 'transaction')
      .mockImplementation(async (work: any) => work(db));
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const result = builder.toSQL();
            statements.push(result);
            if (result.sql.startsWith('select count('))
              return [{ count: '80' }];
            if (result.sql.includes('group by "e"."projectId"')) return totals;
            return rows;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it.each([1, 24, 100])(
    'uses three SELECTs for a %s-card page, scopes the one aggregate query to page IDs and stays in one snapshot',
    async (size) => {
      rows = Array.from({ length: size }, (_, n) => ({
        id: uid(n + 10),
        coverId: uid(n + 200),
        coverThumbnailKey: photoKeys(uid(n + 10), uid(n + 200)).thumbnailKey,
      }));
      const result = await repository.list(
        { page: 2, limit: size, status: Status.inProgress, designerId: uid(2) },
        owner,
      );
      expect(statements).toHaveLength(3);
      expect(result.rows).toEqual(rows);
      expect(statements[0].sql).not.toContain('thumbnailKey');
      expect(statements[1].sql).toContain(
        '"c"."thumbnailKey" as "coverThumbnailKey"',
      );
      expect(statements[1].sql).toContain(
        'left join "embroideryPhotos" as "c"',
      );
      expect(statements[1].sql).toContain('"c"."slot" = ?');
      expect(statements[1].sql).not.toContain('imageKey');
      expect(statements[1].sql).toContain('"p"."status" = ?');
      expect(statements[1].sql).toContain('"p"."designerId" = ?');
      expect(statements[1].bindings.slice(-2)).toEqual([size, size]);
      const aggregate = statements[2];
      expect(aggregate.sql).toContain('"p"."id" in (');
      expect(aggregate.sql).toContain('group by "e"."projectId"');
      expect(aggregate.sql).toContain('"p"."userId" = ?');
      expect(aggregate.sql).toContain('"p"."deletedAt" is null');
      expect(aggregate.bindings).toEqual([owner, ...rows.map((row) => row.id)]);
      expect(result.entryTotals[uid(10)]).toMatchObject({
        crosses: '20',
        lastReportDate: '2026-11-25',
      });
      expect((db as any).context.transaction).toHaveBeenCalledWith(
        expect.any(Function),
        { isolationLevel: 'repeatable read', readOnly: true },
      );
    },
  );
  it('sorts pins then latest reportDate (fallback createdAt) and ID entirely before pagination, including title searches', async () => {
    await repository.list(
      { page: 3, limit: 24, status: Status.inProgress, q: 'вышивка' },
      owner,
    );
    const sql = statements[1].sql;
    expect(sql).toContain(
      '"p"."isPinned" desc, case when p."isPinned" then p."pinnedPosition" end asc nulls last',
    );
    expect(sql).toContain(
      'coalesce((select max(e."reportDate")::timestamp AT TIME ZONE \'UTC\'',
    );
    expect(sql).toContain(
      'p."createdAt") desc, "p"."id" desc limit ? offset ?',
    );
    expect(sql).not.toContain('order by greatest');
    expect(statements[1].bindings.slice(-2)).toEqual([24, 48]);
    expect(statements[2].sql).not.toMatch(/order by|limit |offset /);
  });
  it('returns lastEntryDate from MAX(reportDate) with calendar text and sums raw counts, never rounded individual entries', async () => {
    await repository.list({ page: 1, limit: 24 }, owner);
    const sql = statements[2].sql;
    expect(sql).toContain(
      'to_char(max(e."reportDate"), \'YYYY-MM-DD\') AS "lastReportDate"',
    );
    for (const kind of [
      'Crosses',
      'HalfCrosses',
      'Petits',
      'Beads',
      'Backstitch',
    ])
      expect(sql).toContain(`sum(e."delta${kind}"::numeric)`);
    expect(sql).toContain('sum(e."deltaPercentage")');
    expect(sql).not.toMatch(
      /createdAt|ceil\(|round\(|initialCrosses|reports|totalStitches|select\s+\*/i,
    );
  });
  it('skips the aggregate query on empty pages and leaves catalogue reads at their original two queries', async () => {
    rows = [];
    const empty = await repository.list({ page: 1, limit: 24 }, owner);
    expect(statements).toHaveLength(2);
    expect(empty.entryTotals).toEqual({});
    rows = [{ id: uid(10) }];
    statements = [];
    const publicPage = await repository.list({ page: 1, limit: 24 });
    expect(statements).toHaveLength(2);
    expect(publicPage).not.toHaveProperty('entryTotals');
    expect(statements[1].sql).not.toContain('embroideryEntries');
    expect(statements[1].sql).not.toContain('thumbnailKey');
    expect(statements[1].sql).toContain('"p"."visibility" = ?');
  });
});
