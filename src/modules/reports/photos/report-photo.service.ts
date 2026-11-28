import { ReportThumbnailService } from './report-thumbnail.service';
import { ReportStatus } from '../types';
import {
  Injectable,
  Logger,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { UuidVO } from '@libs/value-objects';
import { Result } from '@libs/utils';
import { StorageService } from '@modules/storage/storage.service';
import { StorageSettings } from '@src/common/config/storage-configuration';
import { ReportsUnitOfWork } from '../database/unit-of-work';
import { ReportObjectionRepository } from '../database/repositories';
import {
  PHOTO_FIELDS,
  thumbnailKeyFor,
  ReportPhotoType,
  isReportPhotoKey,
} from './report-photo.type';
import { ReportImageUpload, validateReportImage } from './report-image';

@Injectable()
export class ReportPhotoService {
  private readonly logger = new Logger(ReportPhotoService.name);
  private readonly settings: StorageSettings;
  constructor(
    private readonly unitOfWork: ReportsUnitOfWork,
    private readonly storage: StorageService,
    config: ConfigService,
    private readonly thumbnails: ReportThumbnailService,
  ) {
    this.settings = config.get<StorageSettings>('storage');
  }
  private async transaction<T>(
    work: (repo: ReportObjectionRepository) => Promise<T>,
  ): Promise<T> {
    const id = await this.unitOfWork.start();
    const result = await this.unitOfWork.execute(id, async () =>
      Result.ok(await work(this.unitOfWork.getReportRepository(id))),
    );
    return result.unwrap();
  }
  private async checkEditable(reportId: string, userId: string): Promise<void> {
    await this.transaction(async (repo) => {
      const report = (await repo.getOneById(new UuidVO(reportId))).unwrap();
      report.checkIsMyReport(new UuidVO(userId));
      report.checkCanUpdate();
    });
  }
  async upload(
    reportId: string,
    userId: string,
    type: ReportPhotoType,
    file: ReportImageUpload,
  ): Promise<{ reportId: string; type: ReportPhotoType }> {
    reportId = reportId.toLowerCase();
    if (!Object.values(ReportPhotoType).includes(type))
      throw new BadRequestException('Неизвестный тип фотографии');
    await this.checkEditable(reportId, userId);
    const image = await validateReportImage(file, this.settings.maxFileBytes);
    const key = `reports/${reportId}/${type}/${randomUUID()}.${image.extension}`;
    const plannedThumbnail =
      type === ReportPhotoType.screenshot ? undefined : thumbnailKeyFor(key);
    await this.transaction(async (repo) =>
      (
        await repo.stagePhotoKeys(new UuidVO(reportId), new UuidVO(userId), [
          key,
          ...(plannedThumbnail ? [plannedThumbnail] : []),
        ])
      ).unwrap(),
    );
    try {
      await this.storage.upload(key, file.buffer, image.contentType);
    } catch (error) {
      // PUT can succeed remotely even if its response is lost. This unique key is not bound yet.
      await this.removeUnused(key, reportId, type);
      if (plannedThumbnail)
        await this.removeUnused(plannedThumbnail, reportId, type);
      throw error;
    }
    let thumbnailKey: string;
    if (plannedThumbnail) {
      try {
        const preview = await this.thumbnails.create(file.buffer);
        await this.storage.upload(plannedThumbnail, preview, 'image/webp');
        thumbnailKey = plannedThumbnail;
      } catch {
        this.logger.warn({ event: 'report_thumbnail_failed', reportId, type });
        await this.removeUnused(plannedThumbnail, reportId, type);
      }
    }
    try {
      await this.transaction(async (repo) => {
        const report = (await repo.getOneById(new UuidVO(reportId))).unwrap();
        report.checkIsMyReport(new UuidVO(userId));
        report.checkCanUpdate();
        (
          await repo.savePhotoKey(
            report.id,
            new UuidVO(userId),
            type,
            key,
            thumbnailKey,
          )
        ).unwrap();
      });
    } catch (error) {
      // A failed COMMIT response is ambiguous: never delete a potentially committed object.
      for (const objectKey of [key, thumbnailKey].filter(Boolean)) {
        try {
          const referenced = await this.transaction(async (repo) =>
            (
              await repo.isPhotoReferenced(new UuidVO(reportId), objectKey)
            ).unwrap(),
          );
          if (!referenced) await this.removeUnused(objectKey, reportId, type);
        } catch {
          this.logger.warn({
            event: 'report_photo_cleanup_deferred',
            reportId,
            type,
          });
        }
      }
      throw error;
    }
    // Replaced keys are persisted atomically by savePhotoKey and removed by the existing job.
    return { reportId, type };
  }
  private async removeUnused(
    key: string,
    reportId: string,
    type: ReportPhotoType,
  ) {
    try {
      await this.storage.delete(key);
      await this.transaction(async (repo) =>
        (await repo.forgetUnusedPhotoKey(new UuidVO(reportId), key)).unwrap(),
      );
    } catch {
      this.logger.warn({
        event: 'report_photo_cleanup_deferred',
        reportId,
        type,
      });
    }
  }
  async signedPhoto(
    reportId: string,
    userId: string,
    type: ReportPhotoType,
  ): Promise<{
    reportId: string;
    type: ReportPhotoType;
    url: string;
    expiresIn: number;
  }> {
    reportId = reportId.toLowerCase();
    if (!Object.values(ReportPhotoType).includes(type))
      throw new BadRequestException('Неизвестный тип фотографии');
    const access = await this.transaction(async (repo) => {
      const report = (await repo.getOneById(new UuidVO(reportId))).unwrap();
      const seconds = (
        await repo.photoReadSeconds(
          report,
          new UuidVO(userId),
          this.settings.signedUrlSeconds,
        )
      ).unwrap();
      if (seconds < 1) throw new ForbiddenException('Фотография недоступна');
      const key = report.getCopiedProps()[PHOTO_FIELDS[type]]?.value;
      if (!key || !isReportPhotoKey(key, reportId, type))
        throw new NotFoundException('Фотография не найдена');
      const props = report.getCopiedProps();
      const retentionEnd =
        props.status === ReportStatus.approved && props.approvedAt
          ? +new Date(props.approvedAt.ISOString) + 7 * 24 * 60 * 60 * 1000
          : undefined;
      return { key, seconds, checkedAt: Date.now(), retentionEnd };
    });
    // Account for time spent committing, so a review URL cannot outlive its assignment.
    let expiresIn =
      access.seconds - Math.ceil((Date.now() - access.checkedAt) / 1000);
    const signingDate =
      access.retentionEnd === undefined ? undefined : new Date(Date.now());
    if (signingDate)
      expiresIn = Math.min(
        expiresIn,
        Math.floor((access.retentionEnd - +signingDate) / 1000),
      );
    if (expiresIn < 1) throw new ForbiddenException('Срок доступа истек');
    const url = signingDate
      ? await this.storage.signedGetUrl(access.key, expiresIn, signingDate)
      : await this.storage.signedGetUrl(access.key, expiresIn);
    return { reportId, type, url, expiresIn };
  }
}
