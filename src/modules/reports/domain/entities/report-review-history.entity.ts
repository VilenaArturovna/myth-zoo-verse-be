import { EntityBase } from '@libs/base-classes';
import { DateVO, UuidVO } from '@libs/value-objects';
import { BadRequestException } from '@libs/exceptions';
import { ReportReviewAction } from '@modules/reports/types/report-review-action.type';

export interface ReportReviewHistoryProps {
  reportId: UuidVO;
  reviewerId: UuidVO;
  reviewAssignmentId: UuidVO;
  action: ReportReviewAction;
  reviewerComment?: string;
  actedAt: DateVO;
}
export class ReportReviewHistoryEntity extends EntityBase<ReportReviewHistoryProps> {
  static create(props: ReportReviewHistoryProps) {
    return new ReportReviewHistoryEntity({
      props,
      createdAt: props.actedAt,
      updatedAt: props.actedAt,
    });
  }
  protected validate() {
    if (
      !Object.values(ReportReviewAction).includes(this.props.action) ||
      (this.props.action === ReportReviewAction.rejected &&
        !this.props.reviewerComment?.trim())
    ) {
      throw new BadRequestException(
        'Для отклонения требуется комментарий проверяющего',
      );
    }
  }
}
