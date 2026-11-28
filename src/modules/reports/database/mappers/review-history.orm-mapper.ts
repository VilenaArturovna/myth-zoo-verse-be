import { OrmMapper, OrmEntityProps } from '@libs/base-classes';
import { DateVO, UuidVO } from '@libs/value-objects';
import {
  ReportReviewHistoryEntity,
  ReportReviewHistoryProps,
} from '../../domain/entities/report-review-history.entity';
import { ReviewHistoryOrmEntity } from '../entities/review-history/review-history.orm-entity';
export class ReviewHistoryOrmMapper extends OrmMapper<
  ReportReviewHistoryEntity,
  ReportReviewHistoryProps,
  ReviewHistoryOrmEntity
> {
  protected getEntityConstructor() {
    return ReportReviewHistoryEntity;
  }
  protected getOrmEntityConstructor() {
    return ReviewHistoryOrmEntity;
  }
  protected toDomainProps(
    row: ReviewHistoryOrmEntity,
  ): ReportReviewHistoryProps {
    return {
      reportId: new UuidVO(row.reportId),
      reviewerId: new UuidVO(row.reviewerId),
      reviewAssignmentId: new UuidVO(row.reviewAssignmentId),
      action: row.action,
      reviewerComment: row.reviewerComment,
      actedAt: new DateVO(row.actedAt),
    };
  }
  protected toOrmProps(
    entity: ReportReviewHistoryEntity,
  ): OrmEntityProps<ReviewHistoryOrmEntity> {
    const p = entity.getCopiedProps();
    return {
      reportId: p.reportId.value,
      reviewerId: p.reviewerId.value,
      reviewAssignmentId: p.reviewAssignmentId.value,
      action: p.action,
      reviewerComment: p.reviewerComment ?? null,
      actedAt: p.actedAt.ISOString,
    };
  }
}
