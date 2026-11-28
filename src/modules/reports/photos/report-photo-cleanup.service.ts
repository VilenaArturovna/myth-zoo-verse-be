import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { StorageService } from '@modules/storage/storage.service';
import { StorageSettings } from '@src/common/config/storage-configuration';
import {
  ReportPhotoCleanupRepository,
  PhotoCleanupClaim,
} from './report-photo-cleanup.repository';
import {
  PHOTO_FIELDS,
  THUMBNAIL_FIELDS,
  ALL_PHOTO_FIELDS,
  isReportObjectKey,
  isReportThumbnailKey,
  ReportPhotoType,
  isReportPhotoKey,
} from './report-photo.type';

@Injectable()
export class ReportPhotoCleanupService {
  private readonly logger = new Logger(ReportPhotoCleanupService.name);
  private readonly enabled: boolean;
  constructor(
    private readonly repository: ReportPhotoCleanupRepository,
    private readonly storage: StorageService,
    config: ConfigService,
  ) {
    this.enabled = config.get<StorageSettings>('storage').enabled;
  }
  @Cron(CronExpression.EVERY_DAY_AT_3AM, {
    name: 'reports-expired-photos',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  async cleanExpiredPhotos(): Promise<void> {
    if (!this.enabled) return;
    try {
      let afterId: string;
      while (true) {
        const batch = await this.repository.findBatch(afterId, 25);
        if (!batch.length) break;
        for (const candidate of batch) {
          afterId = candidate.id;
          let claim: PhotoCleanupClaim;
          try {
            claim = await this.repository.claim(candidate.id);
            if (claim) await this.cleanClaim(claim);
          } catch {
            this.logger.warn({
              event: 'report_photo_cleanup_failed',
              reportId: candidate.id,
            });
          } finally {
            if (claim) {
              try {
                await this.repository.release(claim);
              } catch {
                this.logger.warn({
                  event: 'report_photo_cleanup_release_failed',
                  reportId: claim.id,
                });
              }
            }
          }
        }
      }
    } catch {
      this.logger.error({ event: 'report_photo_cleanup_batch_failed' });
    }
  }
  private async cleanClaim(claim: PhotoCleanupClaim) {
    for (const field of ALL_PHOTO_FIELDS) {
      const type = Object.values(ReportPhotoType).find(
        (type) =>
          PHOTO_FIELDS[type] === field || THUMBNAIL_FIELDS[type] === field,
      );
      const key = claim[field];
      if (!key) continue;
      if (
        !(field === PHOTO_FIELDS[type]
          ? isReportPhotoKey(key, claim.id, type)
          : isReportThumbnailKey(key, claim.id, type))
      ) {
        this.logger.warn({
          event: 'report_photo_cleanup_invalid_binding',
          reportId: claim.id,
          type,
        });
        continue;
      }
      try {
        if (!(await this.repository.refreshFile(claim, field, key))) break;
        await this.storage.delete(key);
        if (!(await this.repository.clearKey(claim, field, key))) return;
      } catch {
        this.logger.warn({
          event: 'report_photo_cleanup_file_failed',
          reportId: claim.id,
          type,
        });
      }
    }
    for (const key of Object.keys(claim.photoCleanupKeys ?? {})) {
      if (
        !isReportObjectKey(key, claim.id) ||
        ALL_PHOTO_FIELDS.some((field) => claim[field] === key)
      )
        continue;
      try {
        if (!(await this.repository.refreshUnused(claim, key))) continue;
        await this.storage.delete(key);
        await this.repository.clearUnused(claim, key);
      } catch {
        this.logger.warn({
          event: 'report_photo_cleanup_file_failed',
          reportId: claim.id,
        });
      }
    }
  }
}
