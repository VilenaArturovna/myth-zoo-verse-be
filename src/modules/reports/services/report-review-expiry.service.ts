import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ReportsUnitOfWork } from '../database/unit-of-work';

@Injectable()
export class ReportReviewExpiryService {
  private readonly logger = new Logger(ReportReviewExpiryService.name);
  constructor(private readonly unitOfWork: ReportsUnitOfWork) {}

  @Cron(CronExpression.EVERY_MINUTE, {
    name: 'reports-expired-reviews',
    waitForCompletion: true,
  })
  async releaseExpiredReviews(): Promise<void> {
    try {
      const trxId = await this.unitOfWork.start();
      const result = await this.unitOfWork.execute(trxId, () =>
        this.unitOfWork
          .getReportRepository(trxId)
          .releaseExpiredReviewBatch(50),
      );
      result.unwrap();
    } catch {
      this.logger.error({ event: 'report_review_expiry_failed' });
    }
  }
}
