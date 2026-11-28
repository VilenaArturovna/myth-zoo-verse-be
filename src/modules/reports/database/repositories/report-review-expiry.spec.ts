import { Result } from '@libs/utils';
import { ReportObjectionRepository } from './report.objection.repository';
import { ReportReviewAction } from '../../types/report-review-action.type';
const NOW = new Date('2026-11-15T10:00:00Z');
const row = {
  id: '00000000-0000-4000-8000-000000000001',
  reviewerId: '00000000-0000-4000-8000-000000000002',
  reviewAssignmentId: '00000000-0000-4000-8000-000000000003',
};
function builder() {
  const q: any = {};
  for (const key of ['where', 'orderBy', 'limit', 'forUpdate', 'skipLocked'])
    q[key] = jest.fn(() => q);
  q.select = jest.fn(async () => [row, row]);
  q.update = jest.fn(async () => 1);
  return q;
}
describe('Expired review batch (mock transaction)', () => {
  function fixture() {
    const batch = builder(),
      first = builder(),
      stale = builder();
    stale.update.mockResolvedValue(0);
    const trx: any = jest
      .fn()
      .mockReturnValueOnce(batch)
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(stale);
    trx.raw = jest.fn(async () => ({ rows: [{ now: NOW }] }));
    const history = { append: jest.fn(async (_event: any) => Result.ok()) },
      skips = { record: jest.fn() };
    const repo = new ReportObjectionRepository(
      { getTrx: () => trx } as any,
      'tx',
    );
    Object.assign(repo, { history, skips });
    return { repo, batch, first, stale, history, skips };
  }
  it('locks a bounded batch and records expiry only if that assignment was actually released', async () => {
    const f = fixture();
    expect((await f.repo.releaseExpiredReviewBatch()).unwrap()).toBe(1);
    expect(f.batch.limit).toHaveBeenCalledWith(50);
    expect(f.batch.forUpdate).toHaveBeenCalled();
    expect(f.batch.skipLocked).toHaveBeenCalled();
    expect(f.batch.where).toHaveBeenCalledWith('reviewExpiresAt', '<=', NOW);
    expect(f.first.where).toHaveBeenCalledWith({
      id: row.id,
      status: 'inReview',
      reviewAssignmentId: row.reviewAssignmentId,
    });
    expect(f.first.update).toHaveBeenCalledWith({
      status: 'pending',
      reviewerId: null,
      reviewExpiresAt: null,
      reviewAssignmentId: null,
    });
    expect(f.history.append).toHaveBeenCalledTimes(1);
    expect(f.history.append.mock.calls[0][0].getCopiedProps().action).toBe(
      ReportReviewAction.expired,
    );
    expect(f.skips.record).not.toHaveBeenCalled();
  });
  it('propagates history failures for rollback of the entire batch', async () => {
    const f = fixture(),
      error = new Error('history unavailable');
    f.history.append.mockResolvedValue(Result.fail(error) as any);
    const result = await f.repo.releaseExpiredReviewBatch();
    expect(() => result.unwrap()).toThrow(error);
    expect(f.stale.update).not.toHaveBeenCalled();
  });
});
