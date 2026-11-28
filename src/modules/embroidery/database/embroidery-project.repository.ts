import { EmbroideryAnalyticsRepository } from '../analytics/analytics.repository';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Knex } from 'knex';
import { Model } from 'objection';
import {
  EmbroideryProjectObjectionOrmEntity as Project,
  EmbroideryStatusEventObjectionOrmEntity as StatusEvent,
  EmbroideryEntryObjectionOrmEntity as Entry,
  EmbroideryDesignerObjectionOrmEntity as Designer,
} from './entities';
import { INITIAL_FIELDS, PUBLIC_FIELDS } from '../project-fields';
import { EmbroideryListDto, EmbroiderySort } from '../embroidery.dto';
import { normalizeSearch } from '../project-rules';
import { EmbroideryProjectStatus as Status } from '../types';

// All identifiers here are server constants; search text is always bound separately.
export const normalizedColumn = (db: Knex, column: string) =>
  db.raw("translate(lower(??), 'ё', 'е')", [column]);
export const literalPattern = (text: string) =>
  `%${normalizeSearch(text).replace(/[\\%_]/g, '\\$&')}%`;
export const aliasSimilarity = (
  db: Knex,
  designerColumn: string,
  query: string,
) =>
  db.raw(
    `coalesce((select max(similarity(translate(lower(a.name), 'ё', 'е'), ?))
    from "embroideryDesignerAliases" a where a."designerId" = ??), 0)`,
    [normalizeSearch(query), designerColumn],
  );
export const completionOrder = `coalesce(to_char(p."completedAt", 'YYYY-MM-DD'), lpad(p."completedYear"::text, 4, '0') || coalesce('-' || lpad(p."completedMonth"::text, 2, '0'), ''))`;

@Injectable()
export class EmbroideryProjectRepository {
  constructor(private readonly analytics: EmbroideryAnalyticsRepository) {}
  transaction<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    return Model.knex().transaction(work, { isolationLevel: 'read committed' });
  }
  async insert(
    trx: Knex.Transaction,
    values: Record<string, any>,
    effectiveDate: string | null,
  ) {
    const project = await Project.query(trx).insert(values);
    await StatusEvent.query(trx).insert({
      projectId: project.id,
      previousStatus: null,
      newStatus: project.status,
      effectiveDate,
      sequence: 0,
    });
    return project;
  }
  async lockOwn(trx: Knex.Transaction, userId: string, id: string) {
    const row = await Project.query(trx)
      .where({ id, userId })
      .whereNull('deletedAt')
      .forUpdate()
      .first();
    if (!row) throw new NotFoundException('Проект не найден');
    // DATE values must not pass through host-local Date/timezone conversion.
    const dates = await trx('embroideryProjects')
      .where({ id })
      .select(
        trx.raw('to_char("startedAt", \'YYYY-MM-DD\') AS "startedAt"'),
        trx.raw('to_char("completedAt", \'YYYY-MM-DD\') AS "completedAt"'),
      )
      .first();
    Object.assign(row, dates);
    return row;
  }
  async hasEntries(trx: Knex.Transaction, projectId: string) {
    return !!(await Entry.query(trx).where({ projectId }).first());
  }
  async designerExists(trx: Knex.Transaction, id: string) {
    return !!(await Designer.query(trx).findById(id));
  }
  async patch(
    trx: Knex.Transaction,
    id: string,
    userId: string,
    changes: Record<string, any>,
  ) {
    await Project.query(trx)
      .where({ id, userId })
      .whereNull('deletedAt')
      .patch({ ...changes, updatedAt: new Date().toISOString() });
  }
  private base(trx: Knex.Transaction, userId?: string) {
    const q = Project.query(trx).alias('p').whereNull('p.deletedAt');
    if (userId !== undefined) q.where('p.userId', userId);
    else q.where('p.visibility', 'public');
    return q
      .leftJoin('embroideryDesigners as d', 'd.id', 'p.designerId')
      .leftJoin('users as u', 'u.id', 'p.userId')
      .leftJoin('embroideryPhotos as c', function () {
        this.on('c.projectId', '=', 'p.id').andOnVal('c.slot', '=', 0);
      });
  }
  private fields(
    q: ReturnType<EmbroideryProjectRepository['base']>,
    trx: Knex.Transaction,
    own: boolean,
  ) {
    const names = [
      ...PUBLIC_FIELDS.filter((k) => !['startedAt', 'completedAt'].includes(k)),
      'trackingMethod',
      'completedYear',
      'completedMonth',
    ];
    if (own)
      names.push(
        ...INITIAL_FIELDS,
        'userId',
        'notes',
        'visibility',
        'isPinned',
        'pinnedPosition',
      );
    q.select([...new Set(names)].map((k) => `p.${k}`));
    q.select(
      trx.raw('to_char(p."startedAt", \'YYYY-MM-DD\') AS "startedAt"'),
      trx.raw('to_char(p."completedAt", \'YYYY-MM-DD\') AS "completedAt"'),
    );
    q.select(
      'd.name as designerName',
      'u.id as authorId',
      'u.username as authorUsername',
      'u.firstName as authorFirstName',
      'c.id as coverId',
      'c.type as coverType',
      'c.width as coverWidth',
      'c.height as coverHeight',
      'c.mimeType as coverMimeType',
      'c.uploadedAt as coverUploadedAt',
    );
    return q;
  }
  private filter(
    q: ReturnType<EmbroideryProjectRepository['base']>,
    trx: Knex.Transaction,
    f: EmbroideryListDto,
  ) {
    for (const key of [
      'status',
      'designerId',
      'technique',
      'fabricType',
      'fabricCount',
    ])
      if (f[key] !== undefined) q.where(`p.${key}`, f[key]);
    for (const [key, column] of [
      ['title', 'p.title'],
      ['article', 'p.article'],
    ]) {
      if (f[key])
        q.whereRaw('(? LIKE ? OR ? % ?)', [
          normalizedColumn(trx, column),
          literalPattern(f[key]),
          normalizedColumn(trx, column),
          normalizeSearch(f[key]),
        ]);
    }
    if (f.q)
      q.where((builder) => {
        for (const column of ['p.title', 'p.article', 'd.name'])
          builder.orWhereRaw('(? LIKE ? OR ? % ?)', [
            normalizedColumn(trx, column),
            literalPattern(f.q),
            normalizedColumn(trx, column),
            normalizeSearch(f.q),
          ]);
        builder.orWhereExists(
          trx('embroideryDesignerAliases as a')
            .select(trx.raw('1'))
            .whereRaw('?? = ??', ['a.designerId', 'p.designerId'])
            .whereRaw('(? LIKE ? OR ? % ?)', [
              normalizedColumn(trx, 'a.name'),
              literalPattern(f.q),
              normalizedColumn(trx, 'a.name'),
              normalizeSearch(f.q),
            ]),
        );
      });
    if (f.onlyStitched)
      q.where('p.status', Status.completed).where('c.type', 'personal');
    return q;
  }
  private order(
    q: ReturnType<EmbroideryProjectRepository['base']>,
    trx: Knex.Transaction,
    f: EmbroideryListDto,
    own: boolean,
  ) {
    if (own)
      q.orderBy('p.isPinned', 'desc').orderByRaw(
        'case when p."isPinned" then p."pinnedPosition" end asc nulls last',
      );
    const sort =
      f.sort ??
      (own && f.status === Status.completed
        ? EmbroiderySort.completedAt
        : own && f.status === Status.inProgress
          ? EmbroiderySort.lastActivity
          : EmbroiderySort.createdAt);
    const direction =
      f.direction ?? (sort === EmbroiderySort.title ? 'asc' : 'desc');
    if (!f.sort && f.q && !(own && f.status === Status.inProgress)) {
      const exprs = ['p.title', 'p.article', 'd.name'].map((column) =>
        trx.raw('coalesce(similarity(?, ?), 0)', [
          normalizedColumn(trx, column),
          normalizeSearch(f.q),
        ]),
      );
      exprs.push(aliasSimilarity(trx, 'p.designerId', f.q));
      q.orderBy(trx.raw('greatest(?, ?, ?, ?)', exprs), 'desc');
    }
    if (sort === EmbroiderySort.completedAt)
      q.orderBy(trx.raw(completionOrder), direction, 'last');
    else if (sort === EmbroiderySort.lastActivity) {
      // No synthetic diary activity: NULL last report falls back to the actual creation time.
      q.orderBy(
        trx.raw(
          'coalesce((select max(e."reportDate")::timestamp AT TIME ZONE \'UTC\' from "embroideryEntries" e where e."projectId" = p.id), p."createdAt")',
        ),
        direction,
      );
    } else q.orderBy(`p.${sort}`, direction);
    q.orderBy('p.id', 'desc');
    return q;
  }
  async list(filters: EmbroideryListDto, userId?: string) {
    return Model.knex().transaction(
      async (trx) => {
        const q = this.filter(this.base(trx, userId), trx, filters);
        const count = await q.clone().resultSize();
        const page = filters.page ?? 1,
          limit = userId === undefined ? 24 : (filters.limit ?? 24);
        const pageQuery = this.fields(q, trx, userId !== undefined);
        if (userId !== undefined)
          pageQuery.select('c.thumbnailKey as coverThumbnailKey');
        const rows = await this.order(
          pageQuery,
          trx,
          filters,
          userId !== undefined,
        )
          .limit(limit)
          .offset((page - 1) * limit)
          .castTo<
            Array<
              Project & {
                coverId: string | null;
                coverThumbnailKey: string | null;
              }
            >
          >();
        // Aggregate only the selected owner page, in the same repeatable-read snapshot.
        // Public catalogue reads retain their original queries and response projection.
        if (userId !== undefined) {
          const entryTotals = await this.analytics.pageTotals(
            trx,
            userId,
            rows.map((row) => row.id),
          );
          return { rows, entryTotals, total: count, page, limit };
        }
        return { rows, total: count, page, limit };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
  async one(
    id: string,
    userId?: string,
    trx?: Knex.Transaction,
  ): Promise<Record<string, any>> {
    const db = trx ?? Model.knex();
    const row = await this.fields(
      this.base(db as Knex.Transaction, userId),
      db as Knex.Transaction,
      userId !== undefined,
    )
      .where('p.id', id)
      .first();
    if (!row) throw new NotFoundException('Проект не найден');
    return row;
  }
}
