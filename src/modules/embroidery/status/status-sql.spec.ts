import knex from 'knex';
import { Model } from 'objection';
import { NotFoundException } from '@nestjs/common';
import { EmbroideryStatusRepository } from './status.repository';
import { EmbroideryProjectStatus as Status } from '../types';
import {
  up,
  down,
  config,
} from '../../../../database/migrations/core/20261128020000_embroidery_status_calendar';

const projectId = '00000000-0000-4000-8000-000000000001';
const owner = '00000000-0000-4000-8000-000000000002';
const eventId = '00000000-0000-4000-8000-000000000003';
describe('Embroidery status PostgreSQL SQL (no database)', () => {
  const db = knex({ client: 'pg' });
  const repository = new EmbroideryStatusRepository();
  let statements: { sql: string; bindings: any[]; rendered: string }[],
    projectFound: boolean,
    failGuard: boolean;
  beforeEach(() => {
    statements = [];
    projectFound = true;
    failGuard = false;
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
              statements.push({
                sql: q.sql,
                bindings: q.bindings ?? [],
                rendered: db.raw(q.sql, q.bindings ?? []).toQuery(),
              });
            const q = all[0];
            if (failGuard && q.sql.startsWith('DO $$'))
              throw new Error(
                'Cannot rollback calendar history containing same-day transitions',
              );
            if (q.sql.includes('from "embroideryProjects"'))
              return projectFound ? [{ id: projectId }] : [];
            if (q.sql.includes('from "embroideryStatusEvents"'))
              return [
                {
                  id: eventId,
                  projectId,
                  sequence: 0,
                  previousStatus: null,
                  newStatus: Status.inProgress,
                  effectiveDate: '2026-11-01',
                },
              ];
            if (q.sql.includes('from "embroideryEntries"'))
              return [{ reportDate: '2026-11-05' }];
            if (q.sql.startsWith('insert')) return [{ id: eventId }];
            return [];
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  const sql = () => statements.map((s) => s.rendered).join('\n');
  it('reads history only after checking ownership in SQL, in one stable read snapshot', async () => {
    const result = await repository.ownHistory(owner, projectId);
    expect(statements[0].sql).toContain('"userId" = ?');
    expect(statements[0].sql).toContain('"deletedAt" is null');
    expect(statements[0].bindings).toContain(owner);
    expect(statements[1].sql).toContain('"projectId" = ?');
    expect(statements[1].sql).toContain('order by "sequence" asc');
    expect(statements[1].sql).toContain(
      'to_char("effectiveDate", \'YYYY-MM-DD\')',
    );
    expect(result[0].effectiveDate).toBe('2026-11-01');
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
    expect(sql()).not.toMatch(/reports|role|email|tgId/);
  });
  it('never queries history for another owner, a trashed project or a missing project', async () => {
    projectFound = false;
    await expect(repository.ownHistory(owner, projectId)).rejects.toThrow(
      NotFoundException,
    );
    expect(statements).toHaveLength(1);
    expect(sql()).not.toContain('embroideryStatusEvents');
  });
  it('reads diary calendar dates as text with no local Date conversion or game-report reference', async () => {
    expect(await repository.reportDates(db as any, projectId)).toEqual([
      '2026-11-05',
    ]);
    expect(sql()).toContain(
      'select distinct to_char("reportDate", \'YYYY-MM-DD\')',
    );
    expect(sql()).toContain('"embroideryEntries"');
    expect(sql()).not.toMatch(/\breports\b|timezone|TIMESTAMP/i);
  });
  it('inserts a date and sequence and edits only the date of the specified project event', async () => {
    await repository.append(db as any, {
      projectId,
      sequence: 1,
      previousStatus: Status.inProgress,
      newStatus: Status.paused,
      effectiveDate: '2026-11-05',
    });
    expect(statements[0].sql).toContain('insert into "embroideryStatusEvents"');
    expect(statements[0].bindings).toContain('2026-11-05');
    expect(statements[0].bindings).toContain(1);
    expect(statements[0].sql).not.toContain('effectiveAt');
    statements = [];
    await repository.correct(db as any, projectId, eventId, '2026-11-06');
    expect(statements[0].sql).toContain('set "effectiveDate" = ?');
    expect(statements[0].sql).toContain('"projectId" = ?');
    expect(statements[0].bindings).toContain(projectId);
    expect(statements[0].bindings).toContain(eventId);
    expect(statements[0].sql).not.toMatch(
      /newStatus|previousStatus|sequence|createdAt|reports/,
    );
  });
  it('migrates from timestamps to DATE plus stable sequence, allowing same-day events without fabricated times', async () => {
    await up(db);
    expect(config.transaction).toBe(true);
    expect(sql()).toContain('"effectiveDate" date null');
    expect(sql()).toContain('"sequence" integer');
    expect(sql()).toContain(
      'PARTITION BY "projectId" ORDER BY "effectiveAt", "createdAt", id',
    );
    expect(sql()).toContain("AT TIME ZONE 'UTC'");
    expect(sql()).toContain('unique ("projectId", "sequence")');
    expect(sql()).toContain('embroidery_status_calendar_idx');
    expect(sql()).toContain('("projectId", "effectiveDate", "sequence")');
    expect(sql()).toContain('drop column "effectiveAt"');
    expect(sql()).toContain('embroidery_status_initial_sequence');
    expect(sql()).toContain('embroidery_status_date_required');
    expect(sql()).toContain('embroidery_status_transition');
    expect(sql()).toContain(
      'WHEN e."newStatus" = \'completed\' THEN p."completedAt"',
    );
    expect(sql()).toContain('WHEN e."newStatus" = \'planned\' THEN NULL');
    expect(sql()).not.toMatch(
      /\bINTERVAL\b|00:00:01|\breports\b|totalStitches|DROP TABLE/i,
    );
  });
  it('guards an unrepresentable rollback before any mutation, without inventing seconds', async () => {
    failGuard = true;
    await expect(down(db)).rejects.toThrow('same-day transitions');
    expect(statements).toHaveLength(1);
    expect(sql()).toContain('HAVING count(*) > 1');
    expect(sql()).toContain(
      'lag(moment) OVER (PARTITION BY "projectId" ORDER BY sequence)',
    );
    expect(sql()).not.toMatch(/ALTER TABLE|UPDATE |\bINTERVAL\b/i);
  });
  it('restores the former schema for a representable history and explicitly preserves UTC interpretation', async () => {
    await down(db);
    expect(sql()).toContain('"effectiveAt" timestamptz');
    expect(sql()).toContain("AT TIME ZONE 'UTC'");
    expect(sql()).toContain('drop column "effectiveDate"');
    expect(sql()).toContain('drop column "sequence"');
    expect(sql()).toContain('unique ("projectId", "effectiveAt")');
    expect(sql()).not.toMatch(
      /\bINTERVAL\b|\breports\b|totalStitches|DROP TABLE/i,
    );
  });
});
