import { Injectable, NotFoundException } from '@nestjs/common';
import { Knex } from 'knex';
import { Model } from 'objection';
import { EmbroideryProjectObjectionOrmEntity as Project } from '../database/entities';
import {
  Aggregate,
  AnalyticsProject,
  Period,
  PeriodAggregate,
  STITCH_FIELDS,
  WindowAggregate,
} from './analytics.types';

const suffix = (key: string) => key[0].toUpperCase() + key.slice(1);
function aggregates(trx: Knex.Transaction) {
  const counted = `p."trackingMethod" = 'stitches'`;
  const timed = `${counted} AND e.minutes > 0`;
  const expressions = STITCH_FIELDS.flatMap((key) => [
    `coalesce(sum(e."delta${suffix(key)}"::numeric) FILTER (WHERE ${counted}), 0)::text AS "${key}"`,
    `coalesce(sum(e."delta${suffix(key)}"::numeric) FILTER (WHERE ${timed}), 0)::text AS "timed${suffix(key)}"`,
  ]);
  return trx.raw(
    [
      ...expressions,
      'count(*)::text AS "entryCount"',
      `coalesce(sum(e."deltaPercentage") FILTER (WHERE p."trackingMethod" = 'percentage'), 0)::text AS "percentageDelta"`,
      'coalesce(sum(e.minutes::numeric), 0)::text AS "recordedMinutes"',
      'count(*) FILTER (WHERE e.minutes IS NULL)::text AS "missingTimeEntries"',
      'count(*) FILTER (WHERE e.minutes = 0)::text AS "zeroTimeEntries"',
      `count(*) FILTER (WHERE ${timed})::text AS "timedEntryCount"`,
      `coalesce(sum(e.minutes::numeric) FILTER (WHERE ${timed}), 0)::text AS "timedMinutes"`,
      `to_char(min(e."reportDate"), 'YYYY-MM-DD') AS "firstReportDate"`,
      `to_char(max(e."reportDate"), 'YYYY-MM-DD') AS "lastReportDate"`,
    ].join(', '),
  );
}
@Injectable()
export class EmbroideryAnalyticsRepository {
  readSnapshot<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    return Model.knex().transaction(work, {
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
  }
  async ownProject(
    trx: Knex.Transaction,
    userId: string,
    projectId: string,
  ): Promise<AnalyticsProject> {
    const row = await Project.query(trx)
      .select(
        'id',
        'status',
        'trackingMethod',
        'initialPercentage',
        'initialMinutes',
        ...STITCH_FIELDS.flatMap((key) => [
          `initial${suffix(key)}`,
          `total${suffix(key)}`,
        ]),
      )
      .select(
        trx.raw('to_char("startedAt", \'YYYY-MM-DD\') AS "startedAt"'),
        trx.raw('to_char("completedAt", \'YYYY-MM-DD\') AS "completedAt"'),
      )
      .where({ id: projectId, userId })
      .whereNull('deletedAt')
      .first();
    if (!row) throw new NotFoundException('Проект не найден');
    return row as AnalyticsProject;
  }
  private ownedEntries(trx: Knex.Transaction, userId: string) {
    return trx('embroideryEntries as e')
      .join('embroideryProjects as p', 'p.id', 'e.projectId')
      .where('p.userId', userId)
      .whereNull('p.deletedAt');
  }
  async projectTotals(
    trx: Knex.Transaction,
    userId: string,
    projectId: string,
  ): Promise<Aggregate> {
    return this.ownedEntries(trx, userId)
      .where('p.id', projectId)
      .first<Aggregate>(aggregates(trx));
  }
  async pageTotals(
    trx: Knex.Transaction,
    userId: string,
    projectIds: readonly string[],
  ): Promise<Record<string, Aggregate>> {
    if (!projectIds.length) return {};
    const rows = (await this.ownedEntries(trx, userId)
      .whereIn('p.id', [...projectIds])
      .select('e.projectId')
      .select(aggregates(trx))
      .groupBy('e.projectId')) as unknown as Array<
      Aggregate & { projectId: string }
    >;
    return Object.fromEntries(rows.map((row) => [row.projectId, row]));
  }
  async periodTotals(
    trx: Knex.Transaction,
    userId: string,
    period: Period,
    groupBy: 'day' | 'week' | 'month',
    projectId?: string,
  ): Promise<PeriodAggregate[]> {
    const query = this.ownedEntries(trx, userId).whereBetween('e.reportDate', [
      period.from,
      period.to,
    ]);
    if (projectId !== undefined) query.where('p.id', projectId);
    return query
      .select(aggregates(trx))
      .select(
        trx.raw(
          'to_char(date_trunc(?, e."reportDate"::timestamp), \'YYYY-MM-DD\') AS "periodStart"',
          [groupBy],
        ),
      )
      .groupBy('periodStart')
      .orderBy('periodStart', 'asc') as unknown as Promise<PeriodAggregate[]>;
  }
  async userWindow(
    trx: Knex.Transaction,
    userId: string,
    period: Period,
  ): Promise<WindowAggregate> {
    const base = this.ownedEntries(trx, userId).where(
      'p.trackingMethod',
      'stitches',
    );
    const history = base.clone().select(trx.raw('1')).limit(1);
    return base
      .whereBetween('e.reportDate', [period.from, period.to])
      .select(aggregates(trx))
      .first<WindowAggregate>(trx.raw('exists (?) AS "hasHistory"', [history]));
  }
}
