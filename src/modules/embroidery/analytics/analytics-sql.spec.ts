import knex from 'knex';
import { Model } from 'objection';
import { NotFoundException } from '@nestjs/common';
import { EmbroideryAnalyticsRepository } from './analytics.repository';
import { EmbroideryStatisticsService } from './statistics.service';
import {
  EmbroideryProgressCalculator,
  emptyAggregate,
} from './progress.calculator';
import { StatisticsPeriod } from './analytics.dto';

const owner = '00000000-0000-4000-8000-000000000001';
const projectId = '00000000-0000-4000-8000-000000000002';
describe('Embroidery analytics PostgreSQL SQL (compiled only, no database)', () => {
  const db = knex({ client: 'pg' });
  const repository = new EmbroideryAnalyticsRepository();
  let statements: { sql: string; bindings: any[] }[], projectFound: boolean;
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T20:00:00Z'));
    statements = [];
    projectFound = true;
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest
      .spyOn((db as any).context, 'transaction')
      .mockImplementation(async (work: any) => work(db));
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const compiled = builder.toSQL();
            const all = Array.isArray(compiled) ? compiled : [compiled];
            for (const q of all)
              statements.push({ sql: q.sql, bindings: q.bindings ?? [] });
            const q = all[0];
            if (q.sql.includes('from "embroideryProjects"'))
              return projectFound
                ? [{ id: projectId, trackingMethod: 'stitches' }]
                : [];
            const aggregate = { ...emptyAggregate(), hasHistory: true };
            return q.method === 'first' ? aggregate : [];
          },
        }) as any,
    );
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
  afterAll(() => db.destroy());
  const sql = () => statements.map((s) => s.sql).join('\n');
  const bindings = () => statements.flatMap((s) => s.bindings);
  it('reads owner project fields under a read-only repeatable snapshot with DATE fields formatted as text', async () => {
    await repository.readSnapshot((trx) =>
      repository.ownProject(trx, owner, projectId),
    );
    expect(sql()).toContain('"userId" = ?');
    expect(sql()).toContain('"deletedAt" is null');
    expect(bindings()).toContain(owner);
    expect(bindings()).toContain(projectId);
    expect(sql()).toContain('to_char("startedAt", \'YYYY-MM-DD\')');
    expect(sql()).toContain('to_char("completedAt", \'YYYY-MM-DD\')');
    expect(sql()).not.toMatch(
      /email|tgId|passwordHash|notes|visibility|chartWidth|chartHeight|for update/i,
    );
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  });
  it('rejects foreign/deleted projects before any diary aggregate is queried', async () => {
    projectFound = false;
    const statistics = new EmbroideryStatisticsService(
      repository,
      new EmbroideryProgressCalculator(),
    );
    await expect(
      statistics.project(owner, projectId, { period: StatisticsPeriod.month }),
    ).rejects.toThrow(NotFoundException);
    expect(statements).toHaveLength(1);
    expect(sql()).not.toContain('embroideryEntries');
  });
  it('aggregates source counts, minutes and the positive-time subset in PostgreSQL without loading entry rows or rounding individual records', async () => {
    await repository.projectTotals(db as any, owner, projectId);
    for (const kind of [
      'Crosses',
      'HalfCrosses',
      'Petits',
      'Beads',
      'Backstitch',
    ]) {
      expect(sql()).toContain(
        `sum(e."delta${kind}"::numeric) FILTER (WHERE p."trackingMethod" = 'stitches')`,
      );
      expect(sql()).toContain(
        `sum(e."delta${kind}"::numeric) FILTER (WHERE p."trackingMethod" = 'stitches' AND e.minutes > 0)`,
      );
    }
    expect(sql()).toContain('sum(e.minutes::numeric)');
    expect(sql()).toContain('e.minutes IS NULL');
    expect(sql()).toContain('e.minutes = 0');
    expect(sql()).toContain('e.minutes > 0');
    expect(sql()).toContain('"p"."userId" = ?');
    expect(sql()).toContain('"p"."id" = ?');
    expect(sql()).toContain('"p"."deletedAt" is null');
    expect(sql()).toContain(`p."trackingMethod" = 'percentage'`);
    expect(sql()).toContain('::text');
    expect(sql()).not.toMatch(
      /ceil\(|round\(|initial|select\s+\*|float|double/i,
    );
    expect(statements).toHaveLength(1);
  });
  it.each(['day', 'week', 'month'] as const)(
    'groups %s by historical reportDate calendar values, with bounded date filters',
    async (grouping) => {
      await repository.periodTotals(
        db as any,
        owner,
        { from: '2026-01-01', to: '2026-03-31' },
        grouping,
        projectId,
      );
      expect(sql()).toContain('date_trunc(?, e."reportDate"::timestamp)');
      expect(sql()).toContain(
        'group by "periodStart" order by "periodStart" asc',
      );
      expect(sql()).toContain('"e"."reportDate" between ? and ?');
      expect(bindings()).toContain(grouping);
      expect(bindings()).toContain('2026-01-01');
      expect(bindings()).toContain('2026-03-31');
      expect(bindings()).toContain(projectId);
      expect(sql()).not.toMatch(/createdAt|AT TIME ZONE|timestamptz/i);
      expect(statements).toHaveLength(1);
    },
  );
  it('aggregates user statistics across public/private projects and all statuses, excluding trash and initial progress', async () => {
    await repository.periodTotals(
      db as any,
      owner,
      { from: '2026-11-01', to: '2026-11-30' },
      'month',
    );
    expect(sql()).toContain(
      'inner join "embroideryProjects" as "p" on "p"."id" = "e"."projectId"',
    );
    expect(sql()).toContain('"p"."userId" = ?');
    expect(bindings()).toContain(owner);
    expect(sql()).not.toMatch(
      /visibility|"status"\s*=|initialCrosses|initialPercentage|"p"\."id" = \?/,
    );
  });
  it('uses a fixed 30-day window for quantitative data and a separate EXISTS signal for no-history versus zero activity', async () => {
    await repository.userWindow(db as any, owner, {
      from: '2026-10-30',
      to: '2026-11-28',
    });
    expect(sql()).toContain('exists ((select 1');
    expect(sql()).toContain('AS "hasHistory"');
    expect(sql()).toContain('"e"."reportDate" between ? and ?');
    expect(bindings()).toContain('2026-10-30');
    expect(bindings()).toContain('2026-11-28');
    expect(bindings().filter((b) => b === owner)).toHaveLength(2);
    expect(bindings().filter((b) => b === 'stitches')).toHaveLength(2);
    expect(sql()).not.toContain('"status"');
    expect(sql()).not.toContain('initial');
    expect(statements).toHaveLength(1);
  });
  it('never writes aggregates or queries game reports, user counters, photos or credentials', async () => {
    await repository.projectTotals(db as any, owner, projectId);
    await repository.periodTotals(
      db as any,
      owner,
      { from: '2026-11-01', to: '2026-11-28' },
      'week',
    );
    await repository.userWindow(db as any, owner, {
      from: '2026-10-30',
      to: '2026-11-28',
    });
    expect(statements.every((s) => s.sql.startsWith('select '))).toBe(true);
    expect(sql()).not.toMatch(
      /\breports\b|"users"|totalStitches|stitchesNormalized|embroideryPhotos|passwordHash|insert into|update |delete from/i,
    );
  });
});
