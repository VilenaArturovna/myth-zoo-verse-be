import { Model } from 'objection';
import { CoreTables } from '@libs/tables';
export class ReviewSkipObjectionOrmEntity extends Model {
  static tableName = CoreTables.reportReviewSkips;
  static idColumn = ['reportId', 'reviewerId'];
  reportId: string;
  reviewerId: string;
  createdAt: string;
  static jsonSchema = {
    type: 'object',
    required: ['reportId', 'reviewerId'],
    properties: {
      reportId: { type: 'string' },
      reviewerId: { type: 'string' },
      createdAt: { type: 'string' },
    },
  };
}
