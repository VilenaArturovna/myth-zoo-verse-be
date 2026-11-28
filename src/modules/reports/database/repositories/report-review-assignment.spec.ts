import { UuidVO } from '@libs/value-objects';
import { Result } from '@libs/utils';
import { ConflictException } from '@libs/exceptions';
import { ReportEntity } from '@modules/reports/domain';
import { ReportStatus } from '@modules/reports/types';
import { Role } from '@modules/users/types';
import { ReportObjectionRepository } from './report.objection.repository';
import { UnitOfWork } from '@libs/unit-of-work';
import { ReportReviewAction } from '../../types/report-review-action.type';

const REVIEWER = '00000000-0000-4000-8000-000000000001';
const REPORT = '00000000-0000-4000-8000-000000000002';
const OTHER = '00000000-0000-4000-8000-000000000003';
const ASSIGNMENT = '00000000-0000-4000-8000-000000000004';
const NOW = new Date('2026-11-15T10:00:00.000Z');
function builder(first?: any, rows: any[] = []) {
  const qb: any = {};
  for (const name of [
    'where',
    'orderBy',
    'forUpdate',
    'forShare',
    'skipLocked',
    'whereNotExists',
    'whereNotIn',
    'limit',
  ])
    qb[name] = jest.fn(() => qb);
  qb.first = jest.fn(async () => first);
  qb.select = jest.fn(async () => rows);
  qb.update = jest.fn(async () => 1);
  return qb;
}
function fixture(
  current?: { id: string },
  selected?: { id: string },
  expiredRows: any[] = [],
) {
  const actor = builder({ role: Role.reviewer }),
    active = builder(current),
    expired = builder(undefined, expiredRows),
    pending = builder(selected),
    patch = builder();
  const expiryPatches = expiredRows.map(() => builder());
  const trx: any = jest.fn();
  for (const qb of [actor, active, expired, ...expiryPatches, pending, patch])
    trx.mockReturnValueOnce(qb);
  trx.raw = jest
    .fn()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ now: NOW }] });
  const uow = { getTrx: jest.fn(() => trx) };
  const repository = new ReportObjectionRepository(
    uow as unknown as UnitOfWork,
    'same-transaction',
  );
  const report = {
    id: new UuidVO(current?.id ?? selected?.id ?? REPORT),
  } as unknown as ReportEntity;
  jest.spyOn(repository, 'getOneById').mockResolvedValue(Result.ok(report));
  const history = { append: jest.fn(async (_entity: any) => Result.ok()) };
  const skips = {
    exclusion: jest.fn(() => 'skip-subquery'),
    findCompletedRounds: jest.fn(async (): Promise<{ id: string }[]> => []),
    resetIfCompleted: jest.fn(async () => true),
  };
  Object.assign(repository, { history, skips });
  return {
    repository,
    report,
    trx,
    active,
    expired,
    pending,
    patch,
    actor,
    uow,
    history,
    skips,
    expiryPatches,
  };
}

describe('Report review assignment repository (SQL interactions, no database)', () => {
  it('returns the active assignment without writes, expiry renewal, or skip-round changes', async () => {
    const f = fixture({ id: REPORT });
    expect(
      (await f.repository.getOrAssignForReview(new UuidVO(REVIEWER))).unwrap(),
    ).toBe(f.report);
    expect(f.trx.raw.mock.calls[0]).toEqual([
      'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      [`reports:reviewer:${REVIEWER}`],
    ]);
    expect(f.active.where).toHaveBeenCalledWith('reviewExpiresAt', '>', NOW);
    expect(f.active.forUpdate).toHaveBeenCalled();
    expect(f.trx).toHaveBeenCalledTimes(2);
    expect(f.patch.update).not.toHaveBeenCalled();
    expect(f.history.append).not.toHaveBeenCalled();
    expect(f.skips.findCompletedRounds).not.toHaveBeenCalled();
  });
  it('serializes the initially unassigned reviewer, verifies their current role and locks only pending candidates', async () => {
    const f = fixture(undefined, { id: REPORT });
    await f.repository.getOrAssignForReview(new UuidVO(REVIEWER));
    expect(f.trx.raw.mock.invocationCallOrder[0]).toBeLessThan(
      f.trx.mock.invocationCallOrder[0],
    );
    expect(f.actor.forShare).toHaveBeenCalled();
    expect(f.pending.forUpdate).toHaveBeenCalled();
    expect(f.pending.skipLocked).toHaveBeenCalled();
    expect(f.patch.update).toHaveBeenCalledWith({
      status: ReportStatus.inReview,
      reviewerId: REVIEWER,
      reviewExpiresAt: new Date(+NOW + 300000),
      reviewAssignmentId: expect.any(String),
    });
  });
  it('selects FIFO by submission time/id and excludes the separate current-round skip relation', async () => {
    const f = fixture(undefined, { id: REPORT });
    await f.repository.getOrAssignForReview(new UuidVO(REVIEWER));
    expect(f.pending.orderBy.mock.calls).toEqual([
      ['submittedAt', 'asc', 'last'],
      ['id', 'asc'],
    ]);
    expect(f.skips.exclusion).toHaveBeenCalledWith(REVIEWER, 'reports.id');
    expect(f.pending.whereNotExists).toHaveBeenCalledWith('skip-subquery');
    expect(JSON.stringify(f.pending.where.mock.calls)).not.toContain(
      'skipReviewerId',
    );
  });
  it('allows self-review without author exclusions', async () => {
    const f = fixture(undefined, { id: REPORT });
    expect(
      (await f.repository.getOrAssignForReview(new UuidVO(REVIEWER))).unwrap(),
    ).toBe(f.report);
    expect(f.pending.where.mock.calls).toEqual([
      [{ status: ReportStatus.pending }],
    ]);
  });
  it('lazily releases expired assignments with one expired history event and no skip', async () => {
    const row = {
      id: REPORT,
      reviewerId: REVIEWER,
      reviewAssignmentId: ASSIGNMENT,
    };
    const f = fixture(undefined, { id: OTHER }, [row]);
    await f.repository.getOrAssignForReview(new UuidVO(REVIEWER));
    expect(f.expired.where).toHaveBeenCalledWith('reviewExpiresAt', '<=', NOW);
    expect(f.expiryPatches[0].update).toHaveBeenCalledWith({
      status: ReportStatus.pending,
      reviewerId: null,
      reviewExpiresAt: null,
      reviewAssignmentId: null,
    });
    const p = f.history.append.mock.calls[0][0].getCopiedProps();
    expect(p.action).toBe(ReportReviewAction.expired);
    expect(p.reviewAssignmentId.value).toBe(ASSIGNMENT);
    expect(f.expiryPatches[0].update.mock.invocationCallOrder[0]).toBeLessThan(
      f.pending.first.mock.invocationCallOrder[0],
    );
  });
  it('returns null for an empty queue without assigning or inventing history', async () => {
    const f = fixture();
    expect(
      (await f.repository.getOrAssignForReview(new UuidVO(REVIEWER))).unwrap(),
    ).toBeNull();
    expect(f.patch.update).not.toHaveBeenCalled();
    expect(f.history.append).not.toHaveBeenCalled();
  });
  it('manual acquisition of the same active report is idempotent', async () => {
    const f = fixture({ id: REPORT });
    expect(
      (
        await f.repository.getOrAssignForReview(
          new UuidVO(REVIEWER),
          new UuidVO(REPORT),
        )
      ).unwrap(),
    ).toBe(f.report);
    expect(f.trx).toHaveBeenCalledTimes(2);
  });
  it('manual acquisition cannot bypass the one-active-assignment limit', async () => {
    const f = fixture({ id: REPORT });
    const result = await f.repository.getOrAssignForReview(
      new UuidVO(REVIEWER),
      new UuidVO(OTHER),
    );
    expect(() => result.unwrap()).toThrow(ConflictException);
    expect(f.patch.update).not.toHaveBeenCalled();
  });
  it('manual acquisition locks only the explicitly requested pending report', async () => {
    const f = fixture(undefined, { id: REPORT });
    await f.repository.getOrAssignForReview(
      new UuidVO(REVIEWER),
      new UuidVO(REPORT),
    );
    expect(f.pending.where).toHaveBeenCalledWith('id', REPORT);
    expect(f.pending.skipLocked).toHaveBeenCalled();
  });
  it('manual acquisition rejects an unavailable report', async () => {
    const f = fixture();
    const result = await f.repository.getOrAssignForReview(
      new UuidVO(REVIEWER),
      new UuidVO(REPORT),
    );
    expect(() => result.unwrap()).toThrow(ConflictException);
    expect(f.patch.update).not.toHaveBeenCalled();
  });
  it('excludes just-reset reports only from this automatic request, permitting a new round on the next request', async () => {
    const first = fixture();
    first.skips.findCompletedRounds.mockResolvedValue([{ id: REPORT }]);
    expect(
      (
        await first.repository.getOrAssignForReview(new UuidVO(REVIEWER))
      ).unwrap(),
    ).toBeNull();
    expect(first.skips.resetIfCompleted).toHaveBeenCalledWith(REPORT);
    expect(first.pending.whereNotIn).toHaveBeenCalledWith('id', [REPORT]);
    const next = fixture(undefined, { id: REPORT });
    expect(
      (
        await next.repository.getOrAssignForReview(new UuidVO(REVIEWER))
      ).unwrap(),
    ).toBe(next.report);
    expect(next.pending.whereNotIn).not.toHaveBeenCalled();
  });
  it('surfaces write errors as failed Result for the enclosing transaction to roll back', async () => {
    const f = fixture(undefined, { id: REPORT }),
      error = new Error('write failed');
    f.patch.update.mockRejectedValue(error);
    const result = await f.repository.getOrAssignForReview(
      new UuidVO(REVIEWER),
    );
    expect(() => result.unwrap()).toThrow(error);
    expect(f.repository.getOneById).not.toHaveBeenCalled();
  });
});
