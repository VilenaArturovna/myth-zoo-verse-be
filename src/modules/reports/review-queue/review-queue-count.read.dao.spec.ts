import knex from 'knex';
import { Model } from 'objection';
import { ReviewQueueCountReadDao } from './review-queue-count.read.dao';

const REVIEWER = '00000000-0000-4000-8000-000000000001';
describe('Review queue count SQL (database mocked)', () => {
  const db = knex({ client: 'pg' });
  let statements: any[], aggregate: unknown, transaction: jest.Mock;
  beforeEach(() => {
    statements = [];
    aggregate = '3';
    transaction = jest.fn(async (work) => work(db));
    jest.spyOn(Model, 'knex').mockReturnValue({ transaction } as any);
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            statements.push(builder.toSQL());
            return { count: aggregate };
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());

  it('uses one PostgreSQL COUNT with a read-only transaction and returns no report data', async () => {
    expect(await new ReviewQueueCountReadDao().count(REVIEWER)).toEqual({
      count: 3,
    });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      readOnly: true,
    });
    expect(statements).toHaveLength(1);
    expect(statements[0].sql).toMatch(
      /^select count\(\*\) as "count" from "reports" as "r"/,
    );
    expect(statements[0].sql).not.toMatch(
      /\b(update|insert|delete|for update|for share|skip locked)\b/i,
    );
    expect(statements[0].sql).not.toContain('reportReviewHistory');
    expect(statements[0].sql).not.toContain('reportStitchGrants');
  });
  it('counts pending unless this reviewer has a current-round skip; no reset even if everyone skipped', async () => {
    await new ReviewQueueCountReadDao().count(REVIEWER);
    const { sql, bindings } = statements[0];
    expect(sql).toContain(
      '("r"."status" = ? and not exists (select "excluded"."reportId" from "reportReviewSkips" as "excluded" where "excluded"."reportId" = "r"."id" and "excluded"."reviewerId" = ?))',
    );
    expect(bindings).toEqual([
      REVIEWER,
      'reviewer',
      'admin',
      'pending',
      REVIEWER,
      'inReview',
      REVIEWER,
      1,
    ]);
    expect(sql).not.toContain('unskipped');
  });
  it('adds only the current reviewer active inReview; expired/null deadlines and foreign assignments are excluded', async () => {
    await new ReviewQueueCountReadDao().count(REVIEWER);
    expect(statements[0].sql).toContain(
      'or ("r"."status" = ? and "r"."reviewerId" = ? and r."reviewExpiresAt" > statement_timestamp())',
    );
    expect(statements[0].bindings.slice(-3)).toEqual(['inReview', REVIEWER, 1]);
    expect(statements[0].sql).not.toContain('coalesce');
  });
  it('uses current reviewer/admin roles without excluding reports owned by the reviewer', async () => {
    await new ReviewQueueCountReadDao().count(REVIEWER);
    expect(statements[0].sql).toContain(
      'exists (select "actor"."id" from "users" as "actor" where "actor"."id" = ? and "actor"."role" in (?, ?))',
    );
    expect(statements[0].sql).not.toContain('userId');
    expect(statements[0].sql).not.toContain('deleteAt');
    expect(statements[0].sql).not.toContain('photo');
  });
  it.each(['0', '1', '17'])(
    'converts PostgreSQL int8 %s into a nonnegative integer',
    async (value) => {
      aggregate = value;
      const result = await new ReviewQueueCountReadDao().count(REVIEWER);
      expect(result).toEqual({ count: Number(value) });
      expect(Number.isInteger(result.count)).toBe(true);
    },
  );
  it('always reads a fresh aggregate after approval, rejection and skip; never invokes a queue command', async () => {
    const dao = new ReviewQueueCountReadDao();
    for (const count of [4, 3, 2, 1, 0]) {
      aggregate = String(count);
      expect(await dao.count(REVIEWER)).toEqual({ count });
    }
    expect(statements).toHaveLength(5);
    expect(statements.every((s) => s.sql.startsWith('select count(*)'))).toBe(
      true,
    );
  });
  it.each(['-1', '0.5', 'not-a-number', '9007199254740992'])(
    'never emits invalid aggregate %s',
    async (value) => {
      aggregate = value;
      await expect(
        new ReviewQueueCountReadDao().count(REVIEWER),
      ).rejects.toThrow('Некорректный результат');
    },
  );
});
