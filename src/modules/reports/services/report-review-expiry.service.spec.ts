import { Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { SCHEDULE_CRON_OPTIONS } from '@nestjs/schedule/dist/schedule.constants';
import { Result } from '@libs/utils';
import { ReportReviewExpiryService } from './report-review-expiry.service';
describe('Minute review expiry job', () => {
  it('runs every minute with no overlapping job in one process', () => {
    expect(
      Reflect.getMetadata(
        SCHEDULE_CRON_OPTIONS,
        ReportReviewExpiryService.prototype.releaseExpiredReviews,
      ),
    ).toMatchObject({
      cronTime: CronExpression.EVERY_MINUTE,
      waitForCompletion: true,
    });
  });
  it('uses one UoW transaction for a batch of 50', async () => {
    const repo = {
      releaseExpiredReviewBatch: jest.fn(async () => Result.ok(2)),
    };
    const uow = {
      start: jest.fn(async () => 'tx'),
      execute: jest.fn(async (_id, work) => work()),
      getReportRepository: jest.fn(() => repo),
    };
    await new ReportReviewExpiryService(uow as any).releaseExpiredReviews();
    expect(uow.execute).toHaveBeenCalledWith('tx', expect.any(Function));
    expect(uow.getReportRepository).toHaveBeenCalledWith('tx');
    expect(repo.releaseExpiredReviewBatch).toHaveBeenCalledWith(50);
  });
  it('handles a failed transaction without exposing report data', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const uow = {
      start: async () => 'tx',
      execute: async () => Result.fail(new Error('private details')),
    };
    await new ReportReviewExpiryService(uow as any).releaseExpiredReviews();
    expect(log).toHaveBeenCalledWith({ event: 'report_review_expiry_failed' });
    log.mockRestore();
  });
});
