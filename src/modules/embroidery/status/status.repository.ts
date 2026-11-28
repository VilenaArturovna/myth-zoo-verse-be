import { Injectable, NotFoundException } from '@nestjs/common';
import { Knex } from 'knex';
import { Model } from 'objection';
import {
  EmbroideryStatusEventObjectionOrmEntity as Event,
  EmbroideryProjectObjectionOrmEntity as Project,
} from '../database/entities';
import { StatusEvent } from './status-rules';

@Injectable()
export class EmbroideryStatusRepository {
  events(trx: Knex.Transaction, projectId: string): Promise<StatusEvent[]> {
    return Event.query(trx)
      .select(
        'id',
        'projectId',
        'sequence',
        'previousStatus',
        'newStatus',
        'createdAt',
      )
      .select(
        trx.raw('to_char("effectiveDate", \'YYYY-MM-DD\') AS "effectiveDate"'),
      )
      .where({ projectId })
      .orderBy('sequence', 'asc') as unknown as Promise<StatusEvent[]>;
  }
  async reportDates(
    trx: Knex.Transaction,
    projectId: string,
  ): Promise<string[]> {
    const rows = await trx('embroideryEntries')
      .distinct(
        trx.raw('to_char("reportDate", \'YYYY-MM-DD\') AS "reportDate"'),
      )
      .where({ projectId })
      .orderBy('reportDate');
    return rows.map((r) => r.reportDate);
  }
  async append(trx: Knex.Transaction, event: StatusEvent) {
    return Event.query(trx).insert(event);
  }
  async correct(
    trx: Knex.Transaction,
    projectId: string,
    id: string,
    effectiveDate: string | null,
  ) {
    await Event.query(trx).where({ id, projectId }).patch({ effectiveDate });
  }
  async ownHistory(userId: string, projectId: string) {
    return Model.knex().transaction(
      async (trx) => {
        const project = await Project.query(trx)
          .select('id')
          .where({ id: projectId, userId })
          .whereNull('deletedAt')
          .first();
        if (!project) throw new NotFoundException('Проект не найден');
        return this.events(trx, projectId);
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
}
