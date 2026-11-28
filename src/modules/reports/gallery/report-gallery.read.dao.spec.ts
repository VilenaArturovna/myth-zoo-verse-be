import knex from 'knex';
import { Model } from 'objection';
import { ReportGalleryReadDao } from './report-gallery.read.dao';
const NOW = new Date('2026-11-16T10:00:00Z');
describe('Gallery SQL (no database)', () => {
  const db = knex({ client: 'pg' });
  let statements: any[];
  let rows: any[];
  let transaction: jest.Mock;
  beforeEach(() => {
    statements = [];
    rows = [{ id: 'approved-id' }];
    transaction = jest.fn(async (work: any, _config: any) => work(db));
    jest.spyOn(Model, 'knex').mockReturnValue({ transaction } as any);
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const sql = builder.toSQL();
            statements.push(sql);
            if (sql.sql === 'SELECT clock_timestamp() AS now')
              return { rows: [{ now: NOW }] };
            if (sql.sql.includes('count(')) return { total: rows.length };
            return sql.method === 'first' ? rows[0] : rows;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it('filters before counting/pagination and joins only current public usernames and the approving reviewer', async () => {
    const result = await new ReportGalleryReadDao().page(3, 20);
    expect(result.total).toBe(1);
    expect(result.now).toBe(NOW);
    const sql = statements[2];
    expect(sql.sql).toContain('"reports"."status" = ?');
    expect(sql.bindings).toContain('approved');
    expect(sql.sql).toContain(
      '"reports"."approvedAt" > ?::timestamptz - interval \'168 hours\'',
    );
    expect(sql.sql).toContain('"reports"."startPhotoKey" is not null');
    expect(sql.sql).toContain('"reports"."finishPhotoKey" is not null');
    expect(sql.sql).toContain("'^reports/'");
    expect(
      sql.bindings.some(
        (b) => typeof b === 'string' && b.startsWith('/start/'),
      ),
    ).toBe(true);
    expect(sql.sql).toContain(
      'order by "reports"."approvedAt" desc, "reports"."id" desc limit ? offset ?',
    );
    expect(sql.bindings.slice(-2)).toEqual([20, 40]);
    for (const field of [
      'firstName',
      'tgId',
      'email',
      'reviewAssignmentId',
      'userComment',
      'reviewerComment',
    ])
      expect(sql.sql).not.toContain(field);
    expect(sql.sql).toContain('left join "users" as "author"');
    expect(sql.sql).toContain('"author"."username" as "authorUsername"');
    expect(sql.sql).toContain('"reviewer"."username" as "reviewerUsername"');
    expect(sql.sql).toContain('h.action = ?');
    expect(sql.bindings).toContain('approved');
    expect(sql.sql).toContain('ORDER BY h."actedAt" DESC, h.id DESC LIMIT 1');
    expect(sql.sql).toContain('"reviewer"."id" = "approval"."reviewerId"');
    expect(sql.sql).not.toContain('"reports"."reviewerId"');
    expect(statements).toHaveLength(3);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
  });
  it('applies author ID to the same SQL predicate for total and rows before pagination', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    await new ReportGalleryReadDao().page(2, 5, id);
    for (const statement of statements.slice(1)) {
      expect(statement.sql).toContain('"reports"."userId" = ?');
      expect(statement.bindings).toContain(id);
    }
    expect(statements[1].sql).toContain('count(*)');
    expect(statements[1].bindings.slice(-1)).toEqual([1]);
    expect(statements[1].sql).not.toContain('offset');
    expect(statements[2].bindings.slice(-2)).toEqual([5, 5]);
  });
  it('uses exactly the same approved/age/photo binding conditions for a single public ID', async () => {
    rows = [];
    const result = await new ReportGalleryReadDao().one('requested-id');
    expect(result.rows).toEqual([]);
    const sql = statements[1];
    expect(sql.sql).toContain('"reports"."status" = ?');
    expect(sql.sql).toContain('"reports"."approvedAt" >');
    expect(sql.sql).toContain('"reports"."startPhotoKey" is not null');
    expect(sql.sql).toContain('"reports"."finishPhotoKey" is not null');
    expect(sql.sql).toContain('"reports"."id" = ?');
    expect(sql.bindings).toContain('requested-id');
  });
});
