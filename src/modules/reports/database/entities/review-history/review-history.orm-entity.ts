import { ModelBase, OrmEntityBase } from '@libs/base-classes';
import { ReportReviewAction } from '@modules/reports/types/report-review-action.type';
export interface ReviewHistoryOrmProps {
  reportId: string;
  reviewerId: string;
  reviewAssignmentId: string;
  action: ReportReviewAction;
  reviewerComment?: string;
  actedAt: string;
}
export class ReviewHistoryOrmEntity
  extends OrmEntityBase<ReviewHistoryOrmProps>
  implements ReviewHistoryOrmProps
{
  reportId: string;
  reviewerId: string;
  reviewAssignmentId: string;
  action: ReportReviewAction;
  reviewerComment?: string;
  actedAt: string;
}
export class ReviewHistoryModel
  extends ModelBase
  implements ReviewHistoryOrmProps
{
  reportId: string;
  reviewerId: string;
  reviewAssignmentId: string;
  action: ReportReviewAction;
  reviewerComment?: string;
  actedAt: string;
}
