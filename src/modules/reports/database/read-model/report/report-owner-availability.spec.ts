import knex from 'knex';
import { Model } from 'objection';
import { NotFoundException } from '@libs/exceptions';
import { GetMyReportsQuery, GetOneReportQuery } from '@modules/reports/queries';
import { ReportStatus } from '@modules/reports/types';
import { GetMyReportsObjectionReadDao } from './get-my-reports/get-my-reports.objection.read.dao';
import { GetOneReportObjectionReadDao } from './get-one-report/get-one-report.objection.read.dao';

const OWNER = '00000000-0000-4000-8000-000000000001';
const REPORT = '00000000-0000-4000-8000-000000000002';
const FOREIGN_REPORT = '00000000-0000-4000-8000-000000000003';
const cases = Object.values(ReportStatus).flatMap((status) =>
  [null, '2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z'].map((deleteAt) => ({
    status,
    deleteAt,
  })),
);

describe('Owner report availability SQL contracts (no database)', () => {
  const db = knex({ client: 'pg' });
  let statements: any[];
  let rows: any[];
  beforeEach(() => {
    statements = [];
    rows = [];
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    // Compile the actual DAO queries and replace only execution, without opening a connection.
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const query = builder.toSQL();
            statements.push(query);
            return query.method === 'first' ? rows[0] : rows;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());

  it.each(cases)(
    'list and detail retain access to $status with deleteAt=$deleteAt',
    async ({ status, deleteAt }) => {
      const row = {
        id: REPORT,
        userId: OWNER,
        status,
        deleteAt,
        stitchesNormalized: 100,
        codeWord: 'Роза',
      };
      rows = [row];
      const list = (
        await new GetMyReportsObjectionReadDao().query(
          new GetMyReportsQuery({ params: { userId: OWNER } }),
        )
      ).unwrap();
      const detail = (
        await new GetOneReportObjectionReadDao().query(
          new GetOneReportQuery({ params: { id: REPORT, userId: OWNER } }),
        )
      ).unwrap();
      expect(list).toEqual([row]);
      expect(detail.id).toBe(list[0].id);
      for (const statement of statements) {
        const predicate = statement.sql.slice(statement.sql.indexOf(' where '));
        expect(predicate).toContain('"r"."userId" = ?');
        expect(statement.bindings).toContain(OWNER);
        // NULL, future and elapsed photo-retention dates must not restrict owner metadata access.
        expect(statement.sql).not.toContain('deleteAt');
        expect(predicate).not.toMatch(/"(?:r"\.")?status"\s*(?:=|in)/i);
        expect(statement.sql).not.toContain('now()');
      }
      expect(statements[1].sql).toContain('"r"."id" = ?');
      expect(statements[1].bindings).toEqual([REPORT, OWNER, 1]);
    },
  );

  it('keeps all owner statuses in the list and preserves the existing newest-first order', async () => {
    rows = Object.values(ReportStatus).map((status, index) => ({
      id: `report-${index}`,
      status,
      userId: OWNER,
      stitchesNormalized: 100,
    }));
    const list = (
      await new GetMyReportsObjectionReadDao().query(
        new GetMyReportsQuery({ params: { userId: OWNER } }),
      )
    ).unwrap();
    expect(list.map((row) => row.status)).toEqual(Object.values(ReportStatus));
    expect(statements[0].sql).toContain(
      'where "r"."userId" = ? order by "r"."createdAt" desc',
    );
    expect(statements[0].bindings).toEqual([OWNER]);
  });

  it('returns an empty list when the owner query has no matching reports', async () => {
    const result = await new GetMyReportsObjectionReadDao().query(
      new GetMyReportsQuery({ params: { userId: OWNER } }),
    );
    expect(result.unwrap()).toEqual([]);
    expect(statements[0].bindings).toEqual([OWNER]);
  });

  it('requires both requested ID and authenticated owner for detail, retaining 404 for foreign/missing reports', async () => {
    const result = await new GetOneReportObjectionReadDao().query(
      new GetOneReportQuery({ params: { id: FOREIGN_REPORT, userId: OWNER } }),
    );
    expect(() => result.unwrap()).toThrow(NotFoundException);
    expect(statements[0].sql).toContain(
      'where "r"."id" = ? and "r"."userId" = ?',
    );
    expect(statements[0].bindings).toEqual([FOREIGN_REPORT, OWNER, 1]);
  });

  it('returns retained approved metadata even after every photo key has been cleared', async () => {
    const row = {
      id: REPORT,
      userId: OWNER,
      status: ReportStatus.approved,
      deleteAt: '2000-01-01',
      startPhotoKey: null,
      finishPhotoKey: null,
      sagaScreenshotKey: null,
      stitchesNormalized: 137,
    };
    rows = [row];
    expect(
      (
        await new GetMyReportsObjectionReadDao().query(
          new GetMyReportsQuery({ params: { userId: OWNER } }),
        )
      ).unwrap(),
    ).toEqual([row]);
    expect(
      (
        await new GetOneReportObjectionReadDao().query(
          new GetOneReportQuery({ params: { id: REPORT, userId: OWNER } }),
        )
      ).unwrap(),
    ).toEqual(row);
    for (const statement of statements) {
      const predicate = statement.sql.slice(statement.sql.indexOf(' where '));
      expect(predicate).not.toMatch(/PhotoKey|approvedAt|deleteAt/);
    }
  });
});
