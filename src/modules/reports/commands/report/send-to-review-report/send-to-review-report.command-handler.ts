import { applyReportContent } from '../report-content';
import { CommandHandler } from '@nestjs/cqrs';
import { SendToReviewReportCommand } from './send-to-review-report.command';
import { Result } from '@libs/utils';
import { ExceptionBase } from '@libs/base-classes';
import { CommandHandlerBase } from '@libs/base-classes/command-handler.base';
import { ReportsUnitOfWork } from '@modules/reports/database/unit-of-work';
import { ReportEntity } from '@modules/reports/domain';
import { UuidVO } from '@libs/value-objects';

@CommandHandler(SendToReviewReportCommand)
export class SendToReviewReportCommandHandler extends CommandHandlerBase<
  ReportsUnitOfWork,
  ReportEntity
> {
  constructor(unitOfWork: ReportsUnitOfWork) {
    super(unitOfWork);
  }

  async handle(
    command: SendToReviewReportCommand,
  ): Promise<Result<ReportEntity, ExceptionBase>> {
    const { trxId, payload } = command;

    const repository = this.unitOfWork.getReportRepository(trxId);

    const reportResult = await repository.getOneById(new UuidVO(payload.id));
    const report = reportResult.unwrap();

    report.checkIsMyReport(new UuidVO(payload.userId));

    applyReportContent(report, payload);
    (await repository.checkPhotoKeysAvailable(report)).unwrap();

    report.sendToReview();

    return repository.saveOwnerContent(report, true);
  }
}
