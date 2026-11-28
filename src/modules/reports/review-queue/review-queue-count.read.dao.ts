import { Injectable } from '@nestjs/common';
import { Model } from 'objection';
import { CoreTables } from '@libs/tables';
import { Role } from '@modules/users/types';
import { ReportStatus } from '../types';
import { ReviewQueueCountDto } from './review-queue-count.dto';

@Injectable()
export class ReviewQueueCountReadDao {
  async count(reviewerId: string): Promise<ReviewQueueCountDto> {
    return Model.knex().transaction(
      async (trx) => {
        const row = await trx(`${CoreTables.reports} as r`)
          .whereExists(
            trx(`${CoreTables.users} as actor`)
              .select('actor.id')
              .where('actor.id', reviewerId)
              .whereIn('actor.role', [Role.reviewer, Role.admin]),
          )
          .where((available) =>
            available
              .where((pending) =>
                pending
                  .where('r.status', ReportStatus.pending)
                  .whereNotExists(
                    trx(`${CoreTables.reportReviewSkips} as excluded`)
                      .select('excluded.reportId')
                      .whereRaw('?? = ??', ['excluded.reportId', 'r.id'])
                      .where('excluded.reviewerId', reviewerId),
                  ),
              )
              .orWhere((active) =>
                active
                  .where('r.status', ReportStatus.inReview)
                  .where('r.reviewerId', reviewerId)
                  .whereRaw('r."reviewExpiresAt" > statement_timestamp()'),
              ),
          )
          .count({ count: '*' })
          .first();
        // PostgreSQL COUNT returns int8 as a string. Only the aggregate leaves the DAO.
        const count = Number(row.count);
        if (!Number.isSafeInteger(count) || count < 0)
          throw new Error('Некорректный результат подсчёта очереди');
        return { count };
      },
      { readOnly: true },
    );
  }
}
