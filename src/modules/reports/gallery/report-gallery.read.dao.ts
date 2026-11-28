import { Injectable } from '@nestjs/common';
import { Knex } from 'knex';
import { Model } from 'objection';
import { CoreTables } from '@libs/tables';
import { StitchesProps } from '../domain/value-objects/stitches.value-object';
import { ReportStatus } from '../types';
import { ReportPhotoType } from '../photos/report-photo.type';

export interface ReportGalleryRecord {
  id: string;
  approvedAt: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  submittedAt?: Date | string;
  codeWord?: string;
  authorId: string;
  authorUsername?: string;
  reviewerUsername?: string;
  startThumbnailKey?: string;
  finishThumbnailKey?: string;
  stitchesRaw: StitchesProps;
  stitchesNormalized: number;
  startPhotoKey: string;
  finishPhotoKey: string;
  sagaScreenshotKey?: string;
}
export interface GallerySnapshot {
  now: Date;
  rows: ReportGalleryRecord[];
  total: number;
}
const COLUMNS = [
  'id',
  'approvedAt',
  'stitchesRaw',
  'stitchesNormalized',
  'startPhotoKey',
  'finishPhotoKey',
  'sagaScreenshotKey',
  'startThumbnailKey',
  'finishThumbnailKey',
  'createdAt',
  'updatedAt',
  'submittedAt',
].map((column) => `reports.${column}`);
const FILE_PATTERN =
  '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png|webp)$';

@Injectable()
export class ReportGalleryReadDao {
  private eligible(trx: Knex.Transaction, now: Date) {
    const q = trx(CoreTables.reports)
      .where('reports.status', ReportStatus.approved)
      .where(
        'reports.approvedAt',
        '>',
        trx.raw("?::timestamptz - interval '168 hours'", [now]),
      );
    // Check binding before pagination/counting; malformed legacy keys never form public entries.
    for (const type of [ReportPhotoType.start, ReportPhotoType.finish]) {
      const column =
        type === ReportPhotoType.start ? 'startPhotoKey' : 'finishPhotoKey';
      q.whereNotNull(`reports.${column}`).whereRaw(
        "?? ~ ('^reports/' || ??::text || ?)",
        [`reports.${column}`, 'reports.id', `/${type}/${FILE_PATTERN}`],
      );
    }
    return q;
  }
  private publicFields(q: Knex.QueryBuilder) {
    // approve() clears reports.reviewerId. Only the final approved history event identifies its reviewer.
    return q
      .leftJoin(`${CoreTables.users} as author`, 'author.id', 'reports.userId')
      .leftJoin(
        `${CoreTables.codeWords} as word`,
        'word.id',
        'reports.codeWordId',
      )
      .joinRaw(
        `LEFT JOIN LATERAL (
        SELECT h."reviewerId" FROM "${CoreTables.reportReviewHistory}" h
        WHERE h."reportId" = reports.id AND h.action = ?
        ORDER BY h."actedAt" DESC, h.id DESC LIMIT 1
      ) approval ON true`,
        ['approved'],
      )
      .leftJoin(
        `${CoreTables.users} as reviewer`,
        'reviewer.id',
        'approval.reviewerId',
      )
      .select(
        ...COLUMNS,
        'reports.userId as authorId',
        'author.username as authorUsername',
        'reviewer.username as reviewerUsername',
        'word.word as codeWord',
      );
  }
  async page(
    page: number,
    limit: number,
    authorId?: string,
  ): Promise<GallerySnapshot> {
    return Model.knex().transaction(
      async (trx) => {
        const now = (await trx.raw('SELECT clock_timestamp() AS now')).rows[0]
          .now as Date;
        const q = this.eligible(trx, now);
        if (authorId) q.where('reports.userId', authorId);
        const count = await q.clone().count({ total: '*' }).first();
        const rows = await this.publicFields(q)
          .orderBy('reports.approvedAt', 'desc')
          .orderBy('reports.id', 'desc')
          .limit(limit)
          .offset((page - 1) * limit);
        return { now, rows, total: Number(count.total) };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
  async one(id: string): Promise<GallerySnapshot> {
    return Model.knex().transaction(
      async (trx) => {
        const now = (await trx.raw('SELECT clock_timestamp() AS now')).rows[0]
          .now as Date;
        const row = await this.publicFields(this.eligible(trx, now))
          .where('reports.id', id)
          .first();
        return { now, rows: row ? [row] : [], total: row ? 1 : 0 };
      },
      { readOnly: true },
    );
  }
}
