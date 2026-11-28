import { CoreTables } from '@libs/tables';
import { ReviewHistoryModel } from './review-history.orm-entity';
import { ReportReviewAction } from '@modules/reports/types/report-review-action.type';
export class ReviewHistoryObjectionOrmEntity extends ReviewHistoryModel {
  static tableName = CoreTables.reportReviewHistory;
  static jsonSchema = {
    type: 'object',
    required: [
      'id',
      'reportId',
      'reviewerId',
      'reviewAssignmentId',
      'action',
      'actedAt',
    ],
    properties: {
      id: { type: 'string' },
      reportId: { type: 'string' },
      reviewerId: { type: 'string' },
      reviewAssignmentId: { type: 'string' },
      action: { type: 'string', enum: Object.values(ReportReviewAction) },
      reviewerComment: { type: ['string', 'null'] },
      actedAt: { type: 'string' },
      createdAt: { type: 'string' },
      updatedAt: { type: 'string' },
    },
  };
}
