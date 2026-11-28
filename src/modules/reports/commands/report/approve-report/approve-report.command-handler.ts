import { ReportReviewAction } from '@modules/reports/types/report-review-action.type';
import { CommandHandler } from '@nestjs/cqrs';
import { ApproveReportCommand } from './approve-report.command';
import { Result } from '@libs/utils';
import { ExceptionBase } from '@libs/base-classes';
import { CommandHandlerBase } from '@libs/base-classes/command-handler.base';
import { ReportsUnitOfWork } from '@modules/reports/database/unit-of-work';
import { ReportEntity } from '@modules/reports/domain';
import { UuidVO } from '@libs/value-objects';

@CommandHandler(ApproveReportCommand)
export class ApproveReportCommandHandler extends CommandHandlerBase<
  ReportsUnitOfWork,
  ReportEntity
> {
  constructor(unitOfWork: ReportsUnitOfWork) {
    super(unitOfWork);
  }

  async handle(
    command: ApproveReportCommand,
  ): Promise<Result<ReportEntity, ExceptionBase>> {
    const { trxId, payload } = command;

    const repository = this.unitOfWork.getReportRepository(trxId);

    // completeReview persists approval, stitch grant, SQL total increment and
    // review history using this command's single UnitOfWork transaction.
    return repository.completeReview(
      new UuidVO(payload.id),
      new UuidVO(payload.reviewerId),
      new UuidVO(payload.reviewAssignmentId),
      ReportReviewAction.approved,
    );
  }
}
