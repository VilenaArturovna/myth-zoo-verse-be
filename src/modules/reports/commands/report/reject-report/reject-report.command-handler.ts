import { ReportReviewAction } from '@modules/reports/types/report-review-action.type';
import { CommandHandler } from '@nestjs/cqrs';
import { RejectReportCommand } from './reject-report.command';
import { Result } from '@libs/utils';
import { ExceptionBase } from '@libs/base-classes';
import { CommandHandlerBase } from '@libs/base-classes/command-handler.base';
import { ReportsUnitOfWork } from '@modules/reports/database/unit-of-work';
import { ReportEntity } from '@modules/reports/domain';
import { UuidVO } from '@libs/value-objects';

@CommandHandler(RejectReportCommand)
export class RejectReportCommandHandler extends CommandHandlerBase<
  ReportsUnitOfWork,
  ReportEntity
> {
  constructor(unitOfWork: ReportsUnitOfWork) {
    super(unitOfWork);
  }

  async handle(
    command: RejectReportCommand,
  ): Promise<Result<ReportEntity, ExceptionBase>> {
    const { trxId, payload } = command;

    const repository = this.unitOfWork.getReportRepository(trxId);

    // TODO add statistics
    return repository.completeReview(
      new UuidVO(payload.id),
      new UuidVO(payload.reviewerId),
      new UuidVO(payload.reviewAssignmentId),
      ReportReviewAction.rejected,
      payload.reviewerComment,
    );
  }
}
