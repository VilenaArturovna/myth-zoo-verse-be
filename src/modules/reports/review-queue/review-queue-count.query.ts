import { QueryHandler } from '@nestjs/cqrs';
import { QueryBase } from '@libs/base-classes';
import { Result } from '@libs/utils';
import { ReviewQueueCountReadDao } from './review-queue-count.read.dao';

export class GetReviewQueueCountQuery extends QueryBase<{
  reviewerId: string;
}> {}

@QueryHandler(GetReviewQueueCountQuery)
export class GetReviewQueueCountHandler {
  constructor(private readonly dao: ReviewQueueCountReadDao) {}

  async execute(query: GetReviewQueueCountQuery) {
    try {
      return Result.ok(await this.dao.count(query.params.reviewerId));
    } catch (error) {
      return Result.fail(error);
    }
  }
}
