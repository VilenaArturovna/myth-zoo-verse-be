import knex from 'knex';
import { Role } from '@modules/users/types';
import { ReviewSkipsObjectionRepository } from './review-skips.objection.repository';
import { ReviewSkipObjectionOrmEntity } from '../entities/review-skip/review-skip.objection.orm-entity';

// Compile real Knex SQL; the runner is replaced, so no database is contacted.
describe('Current skip rounds SQL', () => {
  const db = knex({ client: 'pg' });
  let sql: { sql: string; bindings?: readonly unknown[] };
  let result: any;
  let repository: ReviewSkipsObjectionRepository;
  beforeEach(() => {
    result = 1;
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            sql = builder.toSQL();
            return result;
          },
        }) as any,
    );
    repository = new ReviewSkipsObjectionRepository(
      { getTrx: () => db } as any,
      'tx',
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it('resets only when at least one current reviewer exists and none remain without a skip', async () => {
    expect(await repository.resetIfCompleted('report')).toBe(true);
    expect(sql.sql).toContain('delete from "reportReviewSkips"');
    expect(sql.sql).toContain('and exists (select "eligible"."id"');
    expect(sql.sql).toContain('and not exists (select "eligible"."id"');
    expect(sql.sql).toContain(
      '"seen"."reportId" = "reportReviewSkips"."reportId"',
    );
    expect(sql.sql).toContain('"seen"."reviewerId" = "eligible"."id"');
    expect(sql.bindings).toEqual([
      'report',
      Role.reviewer,
      Role.admin,
      Role.reviewer,
      Role.admin,
    ]);
    expect(sql.sql).not.toContain('reportReviewHistory');
  });
  it('does not report a reset when the SQL predicate leaves the current round intact', async () => {
    result = 0;
    expect(await repository.resetIfCompleted('report')).toBe(false);
  });
  it('rechecks current roles at queue fetch and locks completed pending rounds without blocking other workers', async () => {
    result = [{ id: 'report' }];
    expect(await repository.findCompletedRounds('reviewer')).toEqual(result);
    expect(sql.sql).toContain('"eligible"."role" in (?, ?)');
    expect(sql.sql).toContain('"seen"."reviewerId" = "eligible"."id"');
    expect(sql.sql).toContain('for update of "r" skip locked');
    expect(sql.sql).toContain('"r"."submittedAt" asc nulls last, "r"."id" asc');
    expect(sql.bindings).toContain(25);
    expect(sql.sql).not.toContain('skipReviewerId');
  });
  it('excludes every reviewer who skipped this report, using the composite relation', () => {
    const compiled = repository.exclusion('reviewer', 'reports.id').toSQL();
    expect(compiled.sql).toContain('"excluded"."reportId" = "reports"."id"');
    expect(compiled.bindings).toEqual(['reviewer']);
  });
  it('records distinct reviewers and ignores repeats using the composite unique key', async () => {
    const q: any = {
      insert: jest.fn().mockReturnThis(),
      onConflict: jest.fn().mockReturnThis(),
      ignore: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(ReviewSkipObjectionOrmEntity, 'query').mockReturnValue(q);
    for (const reviewer of ['first', 'second', 'first'])
      await repository.record(
        'report',
        reviewer,
        new Date('2026-11-15T10:00:00Z'),
      );
    expect(q.insert.mock.calls.map(([row]) => row.reviewerId)).toEqual([
      'first',
      'second',
      'first',
    ]);
    expect(q.onConflict).toHaveBeenCalledWith(['reportId', 'reviewerId']);
    expect(q.ignore).toHaveBeenCalledTimes(3);
  });
});
