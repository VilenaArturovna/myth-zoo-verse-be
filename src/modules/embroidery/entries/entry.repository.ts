import { Injectable, NotFoundException } from '@nestjs/common';
import { Knex } from 'knex';
import { Model } from 'objection';
import {
  EmbroideryEntryObjectionOrmEntity as Entry,
  EmbroideryProjectObjectionOrmEntity as Project,
  EmbroideryEntryOrmEntityProps,
} from '../database/entities';
import { EntryRow } from './entry.dto';

@Injectable()
export class EmbroideryEntryRepository {
  readSnapshot<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    return Model.knex().transaction(work, {
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
  }
  async ownProject(trx: Knex.Transaction, userId: string, projectId: string) {
    const project = await Project.query(trx)
      .select('id', 'trackingMethod')
      .where({ id: projectId, userId })
      .whereNull('deletedAt')
      .first();
    if (!project) throw new NotFoundException('Проект не найден');
    return project;
  }
  private fields(trx: Knex.Transaction, projectId: string) {
    return Entry.query(trx)
      .select(
        'id',
        'deltaCrosses',
        'deltaHalfCrosses',
        'deltaPetits',
        'deltaBeads',
        'deltaBackstitch',
        'deltaPercentage',
        'minutes',
        'createdAt',
        'updatedAt',
      )
      .select(trx.raw('to_char("reportDate", \'YYYY-MM-DD\') AS "reportDate"'))
      .where({ projectId });
  }
  async one(
    trx: Knex.Transaction,
    projectId: string,
    entryId: string,
  ): Promise<EntryRow> {
    const row = await this.fields(trx, projectId).where('id', entryId).first();
    if (!row) throw new NotFoundException('Запись не найдена');
    return row as unknown as EntryRow;
  }
  async list(
    trx: Knex.Transaction,
    projectId: string,
    page: number,
    limit: number,
  ) {
    const total = await Entry.query(trx).where({ projectId }).resultSize();
    const rows = await this.fields(trx, projectId)
      .orderBy('reportDate', 'desc')
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .offset((page - 1) * limit);
    return { rows: rows as unknown as EntryRow[], total, page, limit };
  }
  async insert(trx: Knex.Transaction, values: EmbroideryEntryOrmEntityProps) {
    const entry = await Entry.query(trx).insert(values);
    return this.one(trx, values.projectId, entry.id);
  }
  async patch(
    trx: Knex.Transaction,
    projectId: string,
    entryId: string,
    values: Partial<EmbroideryEntryOrmEntityProps>,
  ) {
    const affected = await Entry.query(trx)
      .where({ id: entryId, projectId })
      .patch({ ...values, updatedAt: new Date().toISOString() });
    if (affected !== 1) throw new NotFoundException('Запись не найдена');
    return this.one(trx, projectId, entryId);
  }
  async remove(trx: Knex.Transaction, projectId: string, entryId: string) {
    const affected = await Entry.query(trx)
      .where({ id: entryId, projectId })
      .delete();
    if (affected !== 1) throw new NotFoundException('Запись не найдена');
  }
  async sumPercentages(
    trx: Knex.Transaction,
    projectId: string,
    excludeEntryId?: string,
  ): Promise<string> {
    const query = trx('embroideryEntries').where({ projectId });
    if (excludeEntryId !== undefined) query.whereNot('id', excludeEntryId);
    // SUM(NUMERIC) remains exact; text bypasses any global numeric parser.
    const row = await query.first<{ percentage: string }>(
      trx.raw('coalesce(sum("deltaPercentage"), 0)::text AS "percentage"'),
    );
    return row.percentage;
  }
}
