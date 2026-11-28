import { ExceptionBase } from '@libs/base-classes';
import { UnitOfWork, TrxId } from '@libs/unit-of-work';
import { Result } from '@libs/utils';
import { ReportReviewHistoryEntity } from '../../domain/entities/report-review-history.entity';
import { ReviewHistoryObjectionOrmEntity } from '../entities/review-history/review-history.objection.orm-entity';
import { ReviewHistoryOrmMapper } from '../mappers/review-history.orm-mapper';

// Intentionally append-only; no inherited generic update/remove API.
export class ReviewHistoryObjectionRepository {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly trxId: TrxId,
  ) {}
  async append(
    entity: ReportReviewHistoryEntity,
  ): Promise<Result<void, ExceptionBase>> {
    try {
      await ReviewHistoryObjectionOrmEntity.query(
        this.unitOfWork.getTrx(this.trxId),
      ).insert(new ReviewHistoryOrmMapper().toOrmEntity(entity));
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
