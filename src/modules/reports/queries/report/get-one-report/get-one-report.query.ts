import { QueryBase } from '@libs/base-classes';

export class GetOneReportQuery extends QueryBase<{
  id: string;
  userId: string;
}> {}
