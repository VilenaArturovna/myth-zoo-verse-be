import { EmbroideryAnalyticsRepository } from '@modules/embroidery/analytics/analytics.repository';
import knex from 'knex';
import { Model } from 'objection';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EmbroideryProjectRepository } from './embroidery-project.repository';
import { EmbroideryDesignerRepository } from './embroidery-designer.repository';
import { EmbroideryDesignerService } from '../embroidery-designer.service';
import { EmbroideryLimitsService } from '../embroidery-limits.service';
import { EmbroideryListDto, EmbroiderySort } from '../embroidery.dto';
import { EmbroideryProjectStatus as Status } from '../types';
import { FreePremiumAccess } from '@modules/premium/premium-access';
import {
  up,
  down,
  config,
} from '../../../../database/migrations/core/20261128010000_embroidery_projects_api';

const owner = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
describe('Embroidery API PostgreSQL SQL contracts (no database)', () => {
  const db = knex({ client: 'pg' });
  let statements: { sql: string; bindings: any[] }[],
    rows: any[],
    count: number,
    failHistory: boolean;
  let ownerGate: Promise<void> | undefined, similarRows: any[];
  const projects = new EmbroideryProjectRepository(
    new EmbroideryAnalyticsRepository(),
  );
  const designers = new EmbroideryDesignerRepository();
  beforeEach(() => {
    statements = [];
    rows = [];
    count = 0;
    failHistory = false;
    ownerGate = undefined;
    similarRows = [];
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest
      .spyOn((db as any).context, 'transaction')
      .mockImplementation((async (work: any) => work(db)) as any);
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const compiled = builder.toSQL();
            const queries = Array.isArray(compiled) ? compiled : [compiled];
            for (const q of queries)
              statements.push({ sql: q.sql, bindings: q.bindings ?? [] });
            const q = queries[0];
            if (
              q.sql.startsWith('insert into "embroideryStatusEvents"') &&
              failHistory
            )
              throw new Error('history failed');
            if (/count\(/i.test(q.sql)) return [{ count: String(count) }];
            if (q.sql.startsWith('select "id" from "users"')) {
              if (ownerGate) await ownerGate;
              return [{ id: owner }];
            }
            if (
              q.sql.includes('from "embroideryDesigners" as "d"') &&
              q.sql.includes(' % ?')
            )
              return similarRows;
            if (q.method === 'first') return rows[0];
            if (q.sql.startsWith('insert into'))
              return [{ id, name: 'Новый', status: Status.planned }];
            return rows;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  const sql = () => statements.map((s) => s.sql).join('\n');
  const bindings = () => statements.flatMap((s) => s.bindings);
  it('scopes public reads in SQL and selects only public fields, author names and safe cover metadata', async () => {
    await expect(projects.one(id)).rejects.toBeInstanceOf(NotFoundException);
    expect(sql()).toContain('"p"."deletedAt" is null');
    expect(sql()).toContain('"p"."visibility" = ?');
    expect(bindings()).toContain('public');
    expect(bindings()).toContain(id);
    for (const name of [
      'notes',
      'initialCrosses',
      'initialMinutes',
      'email',
      'tgId',
      'passwordHash',
      'refreshTokenHash',
      'imageKey',
      'thumbnailKey',
    ])
      expect(sql()).not.toContain(`"${name}"`);
    expect(sql()).not.toContain('"p".*');
    expect(sql()).toContain('"u"."username" as "authorUsername"');
  });
  it('scopes full cards and locks to the session owner regardless of role, always excluding trash', async () => {
    await expect(projects.one(id, owner)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(sql()).toContain('"p"."userId" = ?');
    expect(sql()).not.toContain('"p"."visibility" = ?');
    expect(sql()).toContain('"p"."notes"');
    expect(sql()).toContain('"p"."initialMinutes"');
    expect(bindings()).toContain(owner);
    expect(sql()).not.toContain('role');
    statements = [];
    await expect(projects.lockOwn(db as any, owner, id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(sql()).toContain('"userId" = ?');
    expect(sql()).toContain('"deletedAt" is null');
    expect(sql()).toContain('for update');
  });
  it('applies catalogue filters, safe bound trigram search and fixed 24-item stable pagination', async () => {
    count = 51;
    const result = await projects.list({
      page: 2,
      limit: 99,
      status: Status.completed,
      designerId: id,
      article: 'A_1%',
      title: "Лён' OR true",
      q: 'Дизайн',
      technique: 'cross',
      fabricType: 'linen',
      fabricCount: '32',
      onlyStitched: true,
    } as any);
    expect(result).toEqual({ rows: [], total: 51, page: 2, limit: 24 });
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      {
        isolationLevel: 'repeatable read',
        readOnly: true,
      },
    );
    for (const field of [
      'status',
      'designerId',
      'technique',
      'fabricType',
      'fabricCount',
    ])
      expect(sql()).toContain(`"p"."${field}" = ?`);
    expect(sql()).toContain('"c"."type" = ?');
    expect(bindings()).toContain('personal');
    expect(sql()).toContain('"embroideryDesignerAliases" as "a"');
    expect(sql()).toContain('translate(lower(');
    expect(sql()).toContain(' % ?');
    expect(sql()).not.toContain("Лён' OR true");
    expect(bindings()).toContain("лен' or true");
    expect(bindings()).toContain('%a\\_1\\%%');
    expect(sql()).toContain(
      '"p"."createdAt" desc, "p"."id" desc limit ? offset ?',
    );
    expect(statements.at(-1).bindings.slice(-2)).toEqual([24, 24]);
  });
  it.each([
    [Status.inProgress, 'max(e."reportDate")', 'p."createdAt"'],
    [Status.completed, 'to_char(p."completedAt"', 'p."completedYear"'],
    [Status.planned, '"p"."createdAt" desc', '"p"."id" desc'],
  ])(
    'uses pinned-first default ordering for %s with real activity/date fallbacks',
    async (status, expected, fallback) => {
      await projects.list(
        { page: 1, limit: 24, status } as EmbroideryListDto,
        owner,
      );
      expect(sql()).toContain(
        '"p"."isPinned" desc, case when p."isPinned" then p."pinnedPosition" end asc nulls last',
      );
      expect(sql()).toContain(expected);
      expect(sql()).toContain(fallback);
      expect(bindings()).toContain(owner);
    },
  );
  it.each(Object.values(EmbroiderySort))(
    'supports the allowlisted sort %s with an ID tie-breaker',
    async (sort) => {
      await projects.list(
        { page: 1, limit: 24, sort, direction: 'asc' },
        owner,
      );
      expect(statements.at(-1).sql).toContain('"p"."id" desc');
    },
  );
  it('inserts a project and a single initial status event on the supplied transaction, and propagates event failure', async () => {
    await projects.transaction(async (trx) =>
      projects.insert(
        trx,
        {
          userId: owner,
          title: 'Новый',
          status: Status.planned,
          trackingMethod: 'stitches',
        },
        '2026-11-28',
      ),
    );
    expect(
      statements.filter((s) => s.sql.startsWith('insert into')),
    ).toHaveLength(2);
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'read committed' },
    );
    expect(sql()).toContain('insert into "embroideryStatusEvents"');
    expect(bindings()).toContain(null);
    expect(bindings()).toContain('planned');
    expect(bindings()).toContain('2026-11-28');
    expect(sql()).not.toMatch(
      /reports|totalStitches|stitchesNormalized|update "users"/,
    );
    failHistory = true;
    await expect(
      projects.transaction(async (trx) =>
        projects.insert(
          trx,
          {
            userId: owner,
            title: 'Новый',
            trackingMethod: 'stitches',
            status: Status.planned,
          },
          '2026-11-28',
        ),
      ),
    ).rejects.toThrow('history failed');
  });
  it('patches only the owner row, preserves trash filtering and updates the real update timestamp', async () => {
    await projects.patch(db as any, id, owner, {
      visibility: 'private',
      isPinned: true,
    });
    expect(sql()).toContain('update "embroideryProjects" set');
    expect(sql()).toContain('"updatedAt" = ?');
    expect(sql()).toContain('"userId" = ?');
    expect(sql()).toContain('"deletedAt" is null');
    expect(bindings()).toContain(owner);
    expect(sql()).not.toMatch(/update "users"|reports|totalStitches/);
  });
  it.each(Object.values(Status))(
    'locks the owner before counting the exact target status %s',
    async (status) => {
      count = 5;
      const premium = { hasPremium: jest.fn(async () => false) };
      const limits = new EmbroideryLimitsService(premium);
      const operation = limits.assertCanEnterStatus(owner, status, db as any);
      if (status === Status.completed)
        await expect(operation).resolves.toBeUndefined();
      else
        await expect(operation).rejects.toMatchObject({
          response: {
            code: 'EMBROIDERY_STATUS_LIMIT_REACHED',
            status,
            limit: 5,
          },
        });
      expect(statements[0].sql).toContain('from "users"');
      expect(statements[0].sql).toContain('for update');
      expect(statements[0].bindings).toEqual([owner]);
      expect(sql()).not.toMatch(/update "users"|wishlist|reports/);
      if (status === Status.completed) {
        expect(statements).toHaveLength(1);
        expect(premium.hasPremium).not.toHaveBeenCalled();
      } else {
        expect(bindings()).toContain(status);
        expect(sql()).toContain('"deletedAt" is null');
      }
    },
  );
  it('permits the fifth project and premium overflow, and supports excluding a project for future transitions', async () => {
    count = 4;
    const premium = { hasPremium: jest.fn(async () => false) };
    const limits = new EmbroideryLimitsService(premium);
    await expect(
      limits.assertCanEnterStatus(owner, Status.paused, db as any, id),
    ).resolves.toBeUndefined();
    expect(sql()).toContain('not "id" = ?');
    expect(bindings()).toContain(id);
    statements = [];
    count = 100;
    premium.hasPremium.mockResolvedValue(true);
    await expect(
      limits.assertCanEnterStatus(owner, Status.planned, db as any),
    ).resolves.toBeUndefined();
    expect(statements).toHaveLength(1);
    expect(await new FreePremiumAccess().hasPremium(owner, db as any)).toBe(
      false,
    );
  });
  it('does not count until the owner row lock has been acquired', async () => {
    let release: () => void;
    ownerGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const limits = new EmbroideryLimitsService({
      hasPremium: async () => false,
    });
    const pending = limits.assertCanEnterStatus(
      owner,
      Status.planned,
      db as any,
    );
    await new Promise((resolve) => setImmediate(resolve));
    try {
      expect(statements).toHaveLength(1);
      expect(sql()).toContain('for update');
      expect(sql()).not.toContain('count(');
    } finally {
      release();
    }
    await pending;
    expect(sql()).toContain('count(');
  });
  it('normalizes designer names, searches aliases and returns the existing exact match without inserting', async () => {
    rows = [{ id, name: 'Риолис' }];
    const result = await new EmbroideryDesignerService(designers).create(
      '  РИОЛИС   ',
    );
    expect(result).toEqual({
      created: false,
      designer: { id, name: 'Риолис' },
      suggestions: [],
    });
    expect(statements[0].sql).toContain('pg_advisory_xact_lock');
    expect(sql()).toContain('"embroideryDesignerAliases" as "a"');
    expect(sql()).toContain("'\\s+'");
    expect(bindings()).toContain('риолис');
    expect(sql()).not.toContain('insert into');
  });
  it('creates a new designer immediately and returns similar-name candidates without blocking', async () => {
    similarRows = [{ id: owner, name: 'Новая студия плюс' }];
    const result = await new EmbroideryDesignerService(designers).create(
      '  Новая   студия ',
    );
    expect(result.created).toBe(true);
    expect(result.designer.id).toBe(id);
    expect(result.suggestions).toEqual(similarRows);
    expect(sql()).toContain('insert into "embroideryDesigners"');
    expect(bindings()).toContain('Новая студия');
    expect(() => new EmbroideryDesignerService(designers).create(' ')).toThrow(
      BadRequestException,
    );
  });
  it('provides paginated designer search by canonical name and aliases', async () => {
    count = 30;
    const result = await designers.list('Лён', 2);
    expect(result).toEqual({ data: [], page: 2, limit: 24, total: 30 });
    expect(sql()).toContain('"embroideryDesignerAliases" as "a"');
    expect(bindings()).toContain('лен');
    expect(sql()).toContain('order by greatest(');
    expect(statements.at(-1).bindings.slice(-2)).toEqual([24, 24]);
  });
  it('extends the applied schema with the public default, optional technique, partial dates and indexed normalized search', async () => {
    await up(db);
    expect(config.transaction).toBe(true);
    expect(sql()).toContain("ALTER COLUMN visibility SET DEFAULT 'public'");
    expect(sql()).toContain(
      'ALTER COLUMN "trackingMethod" SET DEFAULT \'stitches\'',
    );
    expect(sql()).toContain('ALTER COLUMN technique DROP NOT NULL');
    expect(sql()).toContain('"completedYear" integer null');
    expect(sql()).toContain('"completedMonth" integer null');
    expect(sql()).toContain('embroidery_completion_precision');
    expect(sql()).toContain('check("completedYear" BETWEEN 1 AND 9999)');
    expect(sql()).toContain('check("completedMonth" BETWEEN 1 AND 12)');
    expect(sql()).not.toContain('??');
    expect(sql()).toContain(
      'CREATE UNIQUE INDEX embroidery_designer_normalized_unique',
    );
    expect(sql()).toContain("'\\s+'");
    expect(
      statements.filter((s) => s.sql.includes('gin_trgm_ops')),
    ).toHaveLength(4);
    expect(sql()).not.toMatch(
      /reports|users|insert into|update "|delete from/i,
    );
    statements = [];
    await down(db);
    expect(sql()).toContain('drop column "completedYear"');
    expect(sql()).toContain("ALTER COLUMN visibility SET DEFAULT 'private'");
    expect(sql()).toContain('ALTER COLUMN "trackingMethod" DROP DEFAULT');
    expect(
      statements.filter((s) => s.sql.startsWith('DROP INDEX')),
    ).toHaveLength(5);
    expect(sql()).not.toContain('DROP EXTENSION');
  });
});
