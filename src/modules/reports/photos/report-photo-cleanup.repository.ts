import { Injectable } from '@nestjs/common';
import { Model } from 'objection';
import { randomUUID } from 'crypto';
import { CoreTables } from '@libs/tables';
import { ReportStatus } from '../types';
import {
  PHOTO_FIELDS,
  ALL_PHOTO_FIELDS,
  PhotoKeyField,
  ReportPhotoType,
} from './report-photo.type';

export interface PhotoCleanupClaim {
  id: string;
  photoCleanupToken: string;
  startPhotoKey?: string;
  finishPhotoKey?: string;
  sagaScreenshotKey?: string;
  startThumbnailKey?: string;
  finishThumbnailKey?: string;
  photoCleanupKeys?: Record<string, string>;
}
@Injectable()
export class ReportPhotoCleanupRepository {
  private eligible() {
    return Model.knex()(CoreTables.reports).where((q) =>
      q.where((expired) =>
        expired
          .where('status', ReportStatus.approved)
          .whereRaw(`"approvedAt" <= clock_timestamp() - interval '168 hours'`)
          .where((files) => {
            for (const field of ALL_PHOTO_FIELDS) files.orWhereNotNull(field);
          }),
      )
        .orWhereRaw(`EXISTS (SELECT 1 FROM jsonb_each_text("photoCleanupKeys") AS garbage(key, deadline)
        WHERE garbage.deadline::timestamptz <= clock_timestamp())`),
    );
  }
  private available() {
    return this.eligible().where((q) =>
      q
        .whereNull('photoCleanupUntil')
        .orWhereRaw('"photoCleanupUntil" <= clock_timestamp()'),
    );
  }
  async findBatch(afterId?: string, limit = 25): Promise<{ id: string }[]> {
    const q = this.available().select('id').orderBy('id', 'asc').limit(limit);
    if (afterId) q.where('id', '>', afterId);
    return q;
  }
  async claim(id: string): Promise<PhotoCleanupClaim | undefined> {
    // One atomic UPDATE competes for a durable, expiring lease; no transaction spans S3 I/O.
    const rows = await this.available()
      .where('id', id)
      .update({
        photoCleanupToken: randomUUID(),
        photoCleanupUntil: Model.knex().raw(
          "clock_timestamp() + interval '5 minutes'",
        ),
      })
      .returning([
        'id',
        'photoCleanupToken',
        ...ALL_PHOTO_FIELDS,
        'photoCleanupKeys',
      ]);
    return rows[0];
  }
  async refreshFile(
    claim: PhotoCleanupClaim,
    type: ReportPhotoType | PhotoKeyField,
    key: string,
  ): Promise<boolean> {
    const changed = await this.eligible()
      .where('status', ReportStatus.approved)
      .whereRaw(`"approvedAt" <= clock_timestamp() - interval '168 hours'`)
      .where({
        id: claim.id,
        photoCleanupToken: claim.photoCleanupToken,
        [PHOTO_FIELDS[type] ?? type]: key,
      })
      .whereRaw('"photoCleanupUntil" > clock_timestamp()')
      .update({
        photoCleanupUntil: Model.knex().raw(
          "clock_timestamp() + interval '5 minutes'",
        ),
      });
    return changed === 1;
  }
  async clearKey(
    claim: PhotoCleanupClaim,
    type: ReportPhotoType | PhotoKeyField,
    key: string,
  ): Promise<boolean> {
    const changed = await this.eligible()
      .where('status', ReportStatus.approved)
      .whereRaw(`"approvedAt" <= clock_timestamp() - interval '168 hours'`)
      .where({
        id: claim.id,
        photoCleanupToken: claim.photoCleanupToken,
        [PHOTO_FIELDS[type] ?? type]: key,
      })
      .whereRaw('"photoCleanupUntil" > clock_timestamp()')
      .update({ [PHOTO_FIELDS[type] ?? type]: null });
    return changed === 1;
  }
  private unused(claim: PhotoCleanupClaim, key: string) {
    const q = Model.knex()(CoreTables.reports)
      .where({ id: claim.id, photoCleanupToken: claim.photoCleanupToken })
      .whereRaw('"photoCleanupUntil" > clock_timestamp()')
      .whereRaw(
        '("photoCleanupKeys"->>?::text)::timestamptz <= clock_timestamp()',
        [key],
      );
    for (const field of ALL_PHOTO_FIELDS)
      q.whereRaw('?? IS DISTINCT FROM ?', [field, key]);
    return q;
  }
  async refreshUnused(claim: PhotoCleanupClaim, key: string): Promise<boolean> {
    const changed = await this.unused(claim, key).update({
      photoCleanupUntil: Model.knex().raw(
        "clock_timestamp() + interval '5 minutes'",
      ),
    });
    return changed === 1;
  }
  async clearUnused(claim: PhotoCleanupClaim, key: string): Promise<boolean> {
    const changed = await this.unused(claim, key).update({
      photoCleanupKeys: Model.knex().raw('"photoCleanupKeys" - ?::text', [key]),
    });
    return changed === 1;
  }
  async release(claim: PhotoCleanupClaim): Promise<void> {
    await Model.knex()(CoreTables.reports)
      .where({ id: claim.id, photoCleanupToken: claim.photoCleanupToken })
      .update({ photoCleanupToken: null, photoCleanupUntil: null });
  }
}
