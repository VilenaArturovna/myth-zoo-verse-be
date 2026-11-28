import { UuidVO, DateVO } from '@libs/value-objects';
import { Result } from '@libs/utils';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@libs/exceptions';
import { Role } from '@modules/users/types';
import { ReportEntity, CodeWordEntity, StitchesVO } from '../../domain';
import { ReportStatus } from '../../types';
import { ReportReviewAction as Action } from '../../types/report-review-action.type';
import { ReportsUnitOfWork } from '../unit-of-work';
import { ReportObjectionRepository } from './report.objection.repository';
import { ApproveReportCommandHandler } from '../../commands/report/approve-report/approve-report.command-handler';
import { ApproveReportCommand } from '../../commands/report/approve-report/approve-report.command';

const ACTOR = '00000000-0000-4000-8000-000000000001',
  REPORT = '00000000-0000-4000-8000-000000000002',
  ASSIGNMENT = '00000000-0000-4000-8000-000000000003';
const OTHER = '00000000-0000-4000-8000-000000000004',
  NOW = new Date('2026-11-15T10:00:00Z');
function query(first: any) {
  const q: any = {};
  for (const key of ['where', 'forUpdate', 'forShare'])
    q[key] = jest.fn(() => q);
  q.first = jest.fn(async () => first);
  return q;
}
function fixture(overrides: any = {}) {
  const row = {
    id: REPORT,
    userId: ACTOR,
    stitchesNormalized: 100,
    status: ReportStatus.inReview,
    reviewerId: ACTOR,
    reviewAssignmentId: ASSIGNMENT,
    reviewExpiresAt: new Date(+NOW + 300000),
    ...overrides,
  };
  const actor = query({ role: Role.reviewer }),
    reportQuery = query(row);
  const trx: any = jest
    .fn()
    .mockReturnValueOnce(actor)
    .mockReturnValueOnce(reportQuery);
  trx.raw = jest.fn(async () => ({ rows: [{ now: NOW }] }));
  trx.commit = jest.fn(async () => undefined);
  trx.rollback = jest.fn(async () => undefined);
  const uow = new ReportsUnitOfWork();
  (uow as any).transactions.set('tx', trx);
  const repo = new ReportObjectionRepository(uow, 'tx');
  const entity = new ReportEntity({
    id: new UuidVO(REPORT),
    props: {
      codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
      userId: new UuidVO(row.userId),
      status: ReportStatus.inReview,
      reviewerId: new UuidVO(ACTOR),
      reviewAssignmentId: new UuidVO(ASSIGNMENT),
      reviewExpiresAt: new DateVO(new Date(+NOW + 300000)),
      stitchesNormalized: row.stitchesNormalized,
      stitchesRaw: new StitchesVO({
        crosses: 100,
        halfCrosses: 0,
        petits: 0,
        beads: 0,
      }),
    },
  });
  jest.spyOn(repo, 'getOneById').mockResolvedValue(Result.ok(entity));
  jest.spyOn(repo, 'update').mockResolvedValue(Result.ok(entity));
  const history = { append: jest.fn(async (_entity: any) => Result.ok()) };
  const skips = {
    record: jest.fn(async () => undefined),
    resetIfCompleted: jest.fn(async () => false),
    clear: jest.fn(async () => undefined),
  };
  const grants = {
    append: jest.fn(async (_entity: any) => Result.ok()),
    incrementUserTotal: jest.fn(async (_userId: UuidVO, _count: number) =>
      Result.ok(),
    ),
  };
  Object.assign(repo, { history, skips, grants });
  jest.spyOn(uow, 'getReportRepository').mockReturnValue(repo);
  return {
    row,
    trx,
    actor,
    reportQuery,
    uow,
    repo,
    entity,
    history,
    skips,
    grants,
  };
}
const decision = (
  f: ReturnType<typeof fixture>,
  action = Action.skipped,
  comment?: string,
  assignment = ASSIGNMENT,
) =>
  f.repo.completeReview(
    new UuidVO(REPORT),
    new UuidVO(ACTOR),
    new UuidVO(assignment),
    action as any,
    comment,
  );

describe('Atomic review decisions (mock transaction contracts)', () => {
  it.each([Action.approved, Action.rejected, Action.skipped])(
    'records %s for the original assignment and clears its lease',
    async (action) => {
      const f = fixture();
      const result = await decision(
        f,
        action,
        action === Action.rejected ? 'Нужно исправить' : undefined,
      );
      expect(result.unwrap()).toBe(f.entity);
      expect(f.reportQuery.forUpdate).toHaveBeenCalled();
      const p = f.history.append.mock.calls[0][0].getCopiedProps();
      expect(p).toMatchObject({ action });
      expect(p.reviewerId.value).toBe(ACTOR);
      expect(p.reviewAssignmentId.value).toBe(ASSIGNMENT);
      expect(p.actedAt.ISOString).toBe(NOW.toISOString());
      expect(f.entity.getCopiedProps()).toMatchObject({
        reviewerId: null,
        reviewAssignmentId: null,
        reviewExpiresAt: null,
      });
      if (action === Action.skipped) {
        expect(f.skips.record).toHaveBeenCalledWith(REPORT, ACTOR, NOW);
        expect(f.skips.resetIfCompleted).toHaveBeenCalledWith(REPORT);
      } else expect(f.skips.clear).toHaveBeenCalledWith(REPORT);
    },
  );
  it.each([
    ['foreign reviewer', { reviewerId: OTHER }],
    ['expired', { reviewExpiresAt: new Date(+NOW - 1) }],
    ['at expiry boundary', { reviewExpiresAt: NOW }],
    ['completed', { status: ReportStatus.approved }],
  ])(
    'rejects %s before changing status or appending history',
    async (_label, values) => {
      const f = fixture(values),
        result = await decision(f);
      expect(() => result.unwrap()).toThrow(ConflictException);
      expect(f.repo.update).not.toHaveBeenCalled();
      expect(f.history.append).not.toHaveBeenCalled();
    },
  );
  it('rejects a stale request for an older assignment even if the same report is reassigned to the same reviewer', async () => {
    const f = fixture({ reviewAssignmentId: OTHER });
    const result = await decision(f);
    expect(() => result.unwrap()).toThrow(ConflictException);
    expect(f.history.append).not.toHaveBeenCalled();
  });
  it('rejects a user who lost reviewer rights', async () => {
    const f = fixture();
    f.actor.first.mockResolvedValue({ role: Role.user });
    const result = await decision(f);
    expect(() => result.unwrap()).toThrow(ForbiddenException);
    expect(f.history.append).not.toHaveBeenCalled();
  });
  it.each(['', ' \n\t'])(
    'requires a non-blank rejection comment',
    async (comment) => {
      const f = fixture(),
        result = await decision(f, Action.rejected, comment);
      expect(() => result.unwrap()).toThrow(BadRequestException);
      expect(f.repo.update).not.toHaveBeenCalled();
    },
  );
  it('a repeated decision cannot add a second event for a completed assignment', async () => {
    const f = fixture();
    await decision(f);
    f.trx.mockReturnValueOnce(f.actor).mockReturnValueOnce(f.reportQuery);
    f.row.status = ReportStatus.pending;
    const result = await decision(f);
    expect(result.isErr).toBe(true);
    expect(f.history.append).toHaveBeenCalledTimes(1);
  });
  it('failure saving history rolls back the same UoW transaction used for the status change', async () => {
    const f = fixture(),
      error = new Error('history unavailable');
    f.history.append.mockResolvedValue(Result.fail(error) as any);
    const result = await new ApproveReportCommandHandler(f.uow).execute(
      new ApproveReportCommand({
        trxId: 'tx',
        payload: {
          id: REPORT,
          reviewerId: ACTOR,
          reviewAssignmentId: ASSIGNMENT,
        },
      }),
    );
    expect(() => result.unwrap()).toThrow(error);
    expect(f.repo.update).toHaveBeenCalled();
    expect(f.trx.rollback).toHaveBeenCalledTimes(1);
    expect(f.trx.commit).not.toHaveBeenCalled();
    expect((f.uow as any).transactions.size).toBe(0);
  });
  it('successful skip is committed once with no automatic reassignment in that request', async () => {
    const f = fixture();
    f.skips.resetIfCompleted.mockResolvedValue(true);
    jest.spyOn(f.repo, 'getOrAssignForReview');
    const result = await f.uow.execute('tx', () => decision(f));
    expect(result.unwrap().getCopiedProps().status).toBe(ReportStatus.pending);
    expect(f.trx.commit).toHaveBeenCalledTimes(1);
    expect(f.repo.getOrAssignForReview).not.toHaveBeenCalled();
  });
});

const approve = (f: ReturnType<typeof fixture>) =>
  new ApproveReportCommandHandler(f.uow).execute(
    new ApproveReportCommand({
      trxId: 'tx',
      payload: {
        id: REPORT,
        reviewerId: ACTOR,
        reviewAssignmentId: ASSIGNMENT,
      },
    }),
  );

describe('Atomic platform stitch grants during approval', () => {
  it.each([ACTOR, OTHER])(
    'credits the persisted owner %s, including self-review, using the saved count, not raw data',
    async (ownerId) => {
      const f = fixture({ userId: ownerId, stitchesNormalized: 137 });
      const result = await approve(f);
      expect(result.unwrap().getCopiedProps().status).toBe(
        ReportStatus.approved,
      );
      expect(f.entity.getCopiedProps().stitchesRaw.calcNormalized()).toBe(100);
      const grant = f.grants.append.mock.calls[0][0].getCopiedProps();
      expect(grant.userId.value).toBe(ownerId);
      expect(grant.reportId.value).toBe(REPORT);
      expect(grant.stitchesNormalized).toBe(137);
      expect(grant.calculationVersion).toBe(1);
      expect(f.grants.incrementUserTotal).toHaveBeenCalledWith(
        new UuidVO(ownerId),
        137,
      );
      expect(
        jest.mocked(f.repo.update).mock.invocationCallOrder[0],
      ).toBeLessThan(f.grants.append.mock.invocationCallOrder[0]);
      expect(f.grants.append.mock.invocationCallOrder[0]).toBeLessThan(
        f.grants.incrementUserTotal.mock.invocationCallOrder[0],
      );
      expect(
        f.grants.incrementUserTotal.mock.invocationCallOrder[0],
      ).toBeLessThan(f.history.append.mock.invocationCallOrder[0]);
      expect(f.history.append).toHaveBeenCalledTimes(1);
      expect(f.trx.commit).toHaveBeenCalledTimes(1);
      expect(f.trx.rollback).not.toHaveBeenCalled();
    },
  );
  it.each([
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    '100',
    null,
    undefined,
    Number.MAX_SAFE_INTEGER + 1,
  ])(
    'rejects invalid saved normalized count %s before writes',
    async (count) => {
      const f = fixture({ stitchesNormalized: count });
      const result = await approve(f);
      expect(result.isErr).toBe(true);
      expect(f.repo.update).not.toHaveBeenCalled();
      expect(f.grants.append).not.toHaveBeenCalled();
      expect(f.grants.incrementUserTotal).not.toHaveBeenCalled();
      expect(f.trx.rollback).toHaveBeenCalledTimes(1);
      expect(f.trx.commit).not.toHaveBeenCalled();
    },
  );
  it.each([
    { status: ReportStatus.approved },
    { reviewAssignmentId: OTHER },
    { reviewExpiresAt: NOW },
    { reviewerId: OTHER },
  ])(
    'never grants for a completed, stale, expired or foreign assignment (%o)',
    async (values) => {
      const f = fixture(values);
      expect((await approve(f)).isErr).toBe(true);
      expect(f.grants.append).not.toHaveBeenCalled();
      expect(f.grants.incrementUserTotal).not.toHaveBeenCalled();
      expect(f.history.append).not.toHaveBeenCalled();
    },
  );
  it.each(['update', 'grant', 'increment', 'history'])(
    'rolls back the entire transaction on %s failure',
    async (step) => {
      const f = fixture(),
        error = new Error(`failed ${step}`);
      if (step === 'update')
        jest.mocked(f.repo.update).mockResolvedValue(Result.fail(error) as any);
      if (step === 'grant')
        f.grants.append.mockResolvedValue(Result.fail(error) as any);
      if (step === 'increment')
        f.grants.incrementUserTotal.mockResolvedValue(
          Result.fail(error) as any,
        );
      if (step === 'history')
        f.history.append.mockResolvedValue(Result.fail(error) as any);
      const result = await approve(f);
      expect(() => result.unwrap()).toThrow(error);
      expect(f.trx.rollback).toHaveBeenCalledTimes(1);
      expect(f.trx.commit).not.toHaveBeenCalled();
      if (step === 'update' || step === 'grant')
        expect(f.grants.incrementUserTotal).not.toHaveBeenCalled();
      if (step !== 'history') expect(f.history.append).not.toHaveBeenCalled();
      expect((f.uow as any).transactions.size).toBe(0);
    },
  );
  it('does not silently repair an inReview report that already has a grant', async () => {
    const f = fixture();
    f.grants.append.mockResolvedValue(
      Result.fail(new ConflictException('existing grant')) as any,
    );
    const result = await approve(f);
    expect(() => result.unwrap()).toThrow(ConflictException);
    expect(f.grants.incrementUserTotal).not.toHaveBeenCalled();
    expect(f.history.append).not.toHaveBeenCalled();
    expect(f.trx.rollback).toHaveBeenCalledTimes(1);
  });
  it('a repeated HTTP approval after commit cannot create another grant or increment', async () => {
    const f = fixture();
    await approve(f);
    (f.uow as any).transactions.set('tx', f.trx);
    f.row.status = ReportStatus.approved;
    f.trx.mockReturnValueOnce(f.actor).mockReturnValueOnce(f.reportQuery);
    expect((await approve(f)).isErr).toBe(true);
    expect(f.grants.append).toHaveBeenCalledTimes(1);
    expect(f.grants.incrementUserTotal).toHaveBeenCalledTimes(1);
    expect(f.history.append).toHaveBeenCalledTimes(1);
  });
  it('a second concurrent approval checks the status after the first transaction releases its row lock', async () => {
    const first = fixture(),
      second = fixture();
    let unlock: () => void;
    const locked = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    let persistedStatus = ReportStatus.inReview;
    first.trx.commit.mockImplementation(async () => {
      persistedStatus = ReportStatus.approved;
      unlock();
    });
    second.reportQuery.first.mockImplementation(async () => {
      await locked;
      return { ...second.row, status: persistedStatus };
    });
    const results = await Promise.all([approve(first), approve(second)]);
    expect(results.map((r) => r.isErr)).toEqual([false, true]);
    expect(first.reportQuery.forUpdate).toHaveBeenCalled();
    expect(second.reportQuery.forUpdate).toHaveBeenCalled();
    expect(first.grants.append).toHaveBeenCalledTimes(1);
    expect(second.grants.append).not.toHaveBeenCalled();
    expect(second.grants.incrementUserTotal).not.toHaveBeenCalled();
    expect(second.trx.rollback).toHaveBeenCalledTimes(1);
  });
  it.each([Action.rejected, Action.skipped])(
    'never credits %s decisions',
    async (action) => {
      const f = fixture();
      await decision(f, action, 'reason');
      expect(f.grants.append).not.toHaveBeenCalled();
      expect(f.grants.incrementUserTotal).not.toHaveBeenCalled();
    },
  );
});
