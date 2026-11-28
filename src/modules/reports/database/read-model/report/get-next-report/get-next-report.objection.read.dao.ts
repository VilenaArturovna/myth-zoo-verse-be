import { Injectable } from '@nestjs/common';
import { ExceptionBase } from '@libs/base-classes';
import { Result } from '@libs/utils';
import { UuidVO } from '@libs/value-objects';
import { NotFoundException } from '@libs/exceptions';
import { GetNextReportQuery } from '@modules/reports/queries';
import { ReportsUnitOfWork } from '@modules/reports/database/unit-of-work';
import {
  GetNextReportDaoModel,
  GetNextReportReadDao,
} from './get-next-report.read.dao';

@Injectable()
export class GetNextReportObjectionReadDao extends GetNextReportReadDao {
  constructor(private readonly unitOfWork: ReportsUnitOfWork) {
    super();
  }

  async query(
    query: GetNextReportQuery,
  ): Promise<Result<GetNextReportDaoModel, ExceptionBase>> {
    try {
      const trxId = await this.unitOfWork.start();
      const result = await this.unitOfWork.execute(trxId, () =>
        this.unitOfWork
          .getReportRepository(trxId)
          .getOrAssignForReview(new UuidVO(query.params.reviewerId)),
      );
      const report = result.unwrap();
      // Commit expiry cleanup even when the queue is empty, then return the usual 404.
      if (!report)
        return Result.fail(new NotFoundException('Нет отчетов для проверки'));
      return Result.ok(new GetNextReportDaoModel(report));
    } catch (error) {
      return Result.fail(error);
    }
  }
}
