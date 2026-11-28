import { EmbroideryAnalyticsRepository } from '@modules/embroidery/analytics/analytics.repository';
import knex from 'knex';
import { Model } from 'objection';
import { NotFoundException } from '@nestjs/common';
import { EmbroideryEntryRepository } from './entry.repository';
import { EmbroideryProjectRepository } from '../database/embroidery-project.repository';

const owner = '00000000-0000-4000-8000-000000000001';
const projectId = '00000000-0000-4000-8000-000000000002';
const entryId = '00000000-0000-4000-8000-000000000003';
describe('Embroidery diary PostgreSQL SQL contracts (no database)', () => {
  const db = knex({ client: 'pg' });
  const entries = new EmbroideryEntryRepository(),
    projects = new EmbroideryProjectRepository(
      new EmbroideryAnalyticsRepository(),
    );
  let statements: { sql: string; bindings: any[] }[],
    projectFound: boolean,
    entryFound: boolean,
    affected: number;
  beforeEach(() => {
    statements = [];
    projectFound = true;
    entryFound = true;
    affected = 1;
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
            if (q.sql.startsWith('update ') || q.sql.startsWith('delete '))
              return affected;
            if (q.sql.startsWith('insert ')) return [{ id: entryId }];
            if (q.sql.includes('coalesce(sum('))
              return { percentage: '0.3000' };
            if (q.sql.includes('count(')) return [{ count: '51' }];
            if (q.method === 'first')
              return { startedAt: '2026-11-01', completedAt: null };
            if (q.sql.includes('from "embroideryProjects"'))
              return projectFound
                ? [{ id: projectId, trackingMethod: 'percentage' }]
                : [];
            return entryFound
              ? [
                  {
                    id: entryId,
                    reportDate: '2026-11-10',
                    deltaPercentage: '0.1000',
                  },
                ]
              : [];
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  const sql = () => statements.map((s) => s.sql).join('\n');
  it('reads only after SQL ownership/trash checks, with stable ordering and a single snapshot for count and page', async () => {
    const result = await entries.readSnapshot(async (trx) => {
      await entries.ownProject(trx, owner, projectId);
      return entries.list(trx, projectId, 2, 24);
    });
    expect(statements[0].sql).toContain('"userId" = ?');
    expect(statements[0].sql).toContain('"deletedAt" is null');
    expect(statements[0].sql).not.toMatch(/"status"\s*=|role|visibility/);
    expect(statements[0].bindings).toContain(owner);
    expect(result).toMatchObject({ total: 51, page: 2, limit: 24 });
    expect(statements.at(-1).sql).toContain(
      'order by "reportDate" desc, "createdAt" desc, "id" desc',
    );
    expect(statements.at(-1).bindings.slice(-2)).toEqual([24, 24]);
    expect(statements.at(-1).sql).toContain(
      'to_char("reportDate", \'YYYY-MM-DD\')',
    );
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  });
  it('never reads the entries of an inaccessible or trashed project', async () => {
    projectFound = false;
    await expect(
      entries.readSnapshot(async (trx) => {
        await entries.ownProject(trx, owner, projectId);
        return entries.list(trx, projectId, 1, 24);
      }),
    ).rejects.toThrow(NotFoundException);
    expect(statements).toHaveLength(1);
    expect(sql()).not.toContain('embroideryEntries');
  });
  it('scopes an individual record by both URL project ID and entry ID and selects no private platform fields', async () => {
    await entries.one(db as any, projectId, entryId);
    expect(sql()).toContain('"projectId" = ?');
    expect(sql()).toContain('"id" = ?');
    expect(statements[0].bindings).toContain(projectId);
    expect(statements[0].bindings).toContain(entryId);
    for (const field of [
      'projectId',
      'initialCrosses',
      'initialPercentage',
      'email',
      'tgId',
      'passwordHash',
    ])
      expect(statements[0].sql.split(' from ')[0]).not.toContain(`"${field}"`);
    entryFound = false;
    await expect(entries.one(db as any, projectId, entryId)).rejects.toThrow(
      NotFoundException,
    );
  });
  it('inserts deltas on their calendar day without an upsert or unique-date assumption', async () => {
    await entries.insert(db as any, {
      projectId,
      reportDate: '2026-11-10',
      deltaCrosses: 120,
      minutes: 0,
    });
    expect(statements[0].sql).toContain('insert into "embroideryEntries"');
    expect(statements[0].bindings).toContain('2026-11-10');
    expect(statements[0].bindings).toContain(120);
    expect(statements[0].bindings).toContain(0);
    expect(sql()).not.toMatch(
      /on conflict|unique|reports|totalStitches|stitchesNormalized/i,
    );
    expect(statements[1].sql).toContain(
      'to_char("reportDate", \'YYYY-MM-DD\')',
    );
  });
  it('patches only supplied data with updatedAt, preserving IDs, neighbours and missing fields', async () => {
    await entries.patch(db as any, projectId, entryId, { minutes: null });
    expect(statements[0].sql).toContain(
      'update "embroideryEntries" set "minutes" = ?, "updatedAt" = ?',
    );
    expect(statements[0].sql).toContain('where "id" = ? and "projectId" = ?');
    expect(statements[0].bindings[0]).toBeNull();
    expect(statements[0].bindings.slice(-2)).toEqual([entryId, projectId]);
    expect(statements[0].sql).not.toMatch(
      /deltaCrosses|deltaPercentage|reportDate|createdAt/,
    );
    affected = 0;
    await expect(
      entries.patch(db as any, projectId, entryId, { minutes: 0 }),
    ).rejects.toThrow(NotFoundException);
  });
  it('deletes only the selected entry and never modifies projects, photos, game reports or user totals', async () => {
    await entries.remove(db as any, projectId, entryId);
    expect(statements).toHaveLength(1);
    expect(sql()).toBe(
      'delete from "embroideryEntries" where "id" = ? and "projectId" = ?',
    );
    expect(statements[0].bindings).toEqual([entryId, projectId]);
    affected = 0;
    await expect(entries.remove(db as any, projectId, entryId)).rejects.toThrow(
      NotFoundException,
    );
  });
  it('sums exact NUMERIC values for the project, returns text, and excludes the edited row', async () => {
    expect(await entries.sumPercentages(db as any, projectId, entryId)).toBe(
      '0.3000',
    );
    expect(sql()).toContain(
      'coalesce(sum("deltaPercentage"), 0)::text AS "percentage"',
    );
    expect(sql()).toContain('"projectId" = ?');
    expect(sql()).toContain('not "id" = ?');
    expect(statements[0].bindings.slice(0, 2)).toEqual([projectId, entryId]);
    expect(sql()).not.toMatch(/float|double|real\b|initialPercentage/i);
  });
  it('uses READ COMMITTED and acquires the project FOR UPDATE lock before the sum query on the same transaction', async () => {
    await projects.transaction(async (trx) => {
      await projects.lockOwn(trx, owner, projectId);
      return entries.sumPercentages(trx, projectId);
    });
    expect(statements[0].sql).toContain('for update');
    expect(statements[0].bindings).toContain(owner);
    expect(statements[2].sql).toContain('coalesce(sum(');
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'read committed' },
    );
    expect(sql()).not.toMatch(/"users"|"reports"|totalStitches/);
  });
});
