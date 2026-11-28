import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { performance } from 'perf_hooks';
import { StorageSettings } from '@src/common/config/storage-configuration';
import { StorageService } from '@modules/storage/storage.service';
import {
  isReportPhotoKey,
  isReportThumbnailKey,
  thumbnailKeyFor,
  ReportPhotoType,
} from '../photos/report-photo.type';
import {
  ReportGalleryItemDto,
  ReportGalleryResponseDto,
} from './report-gallery.dto';
import {
  ReportGalleryReadDao,
  ReportGalleryRecord,
} from './report-gallery.read.dao';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
@Injectable()
export class ReportGalleryService {
  private readonly settings: StorageSettings;
  constructor(
    private readonly dao: ReportGalleryReadDao,
    private readonly storage: StorageService,
    config: ConfigService,
  ) {
    this.settings = config.get<StorageSettings>('storage');
  }
  private ready() {
    if (!this.settings.enabled)
      throw new ServiceUnavailableException('Галерея временно недоступна');
  }
  async page(
    page = 1,
    limit = 20,
    authorId?: string,
  ): Promise<ReportGalleryResponseDto> {
    this.ready();
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 50
    )
      throw new BadRequestException('Некорректная пагинация');
    if (authorId !== undefined && !isUUID(authorId))
      throw new BadRequestException('Некорректный authorId');
    const startedAt = performance.now();
    const snapshot = await this.dao.page(page, limit, authorId);
    const data: ReportGalleryItemDto[] = [];
    // At most 50 rows and three presigns per row; no S3 work is inside the read transaction.
    for (const row of snapshot.rows) {
      const item = await this.render(row, snapshot.now, startedAt, true);
      if (item) data.push(item);
    }
    // Entries can expire while signing later rows. Do not return expired links from early rows.
    const effectiveNow = +snapshot.now + (performance.now() - startedAt);
    return {
      data: data.filter((item) => {
        const end = +new Date(item.approvedAt) + RETENTION_MS;
        const seconds = Math.min(
          this.settings.signedUrlSeconds,
          Math.floor((end - +snapshot.now) / 1000),
        );
        return (
          end > effectiveNow &&
          Math.floor(+snapshot.now / 1000) * 1000 + seconds * 1000 >
            effectiveNow
        );
      }),
      page,
      limit,
      total: snapshot.total,
    };
  }
  async one(id: string): Promise<ReportGalleryItemDto> {
    this.ready();
    const startedAt = performance.now();
    const snapshot = await this.dao.one(id);
    const item =
      snapshot.rows[0] &&
      (await this.render(snapshot.rows[0], snapshot.now, startedAt));
    if (!item) throw new NotFoundException('Отчет не найден в галерее');
    return item;
  }
  private async render(
    row: ReportGalleryRecord,
    now: Date,
    startedAt: number,
    thumbnails = false,
  ): Promise<ReportGalleryItemDto | null> {
    if (
      !isReportPhotoKey(row.startPhotoKey, row.id, ReportPhotoType.start) ||
      !isReportPhotoKey(row.finishPhotoKey, row.id, ReportPhotoType.finish)
    )
      return null;
    const end = +new Date(row.approvedAt) + RETENTION_MS;
    const seconds = Math.min(
      this.settings.signedUrlSeconds,
      Math.floor((end - +now) / 1000),
    );
    const urlExpiresAt = Math.floor(+now / 1000) * 1000 + seconds * 1000;
    const alive = () =>
      seconds > 0 &&
      +now + (performance.now() - startedAt) < Math.min(end, urlExpiresAt);
    if (!alive()) return null;
    const thumbnail = (key: string, original: string, type: ReportPhotoType) =>
      isReportThumbnailKey(key, row.id, type) &&
      key === thumbnailKeyFor(original)
        ? key
        : original;
    const startKey = thumbnails
      ? thumbnail(
          row.startThumbnailKey,
          row.startPhotoKey,
          ReportPhotoType.start,
        )
      : row.startPhotoKey;
    const finishKey = thumbnails
      ? thumbnail(
          row.finishThumbnailKey,
          row.finishPhotoKey,
          ReportPhotoType.finish,
        )
      : row.finishPhotoKey;
    const [start, finish, screenshot] = await Promise.all([
      this.storage.signedGetUrl(startKey, seconds, now),
      this.storage.signedGetUrl(finishKey, seconds, now),
      row.sagaScreenshotKey &&
      isReportPhotoKey(
        row.sagaScreenshotKey,
        row.id,
        ReportPhotoType.screenshot,
      )
        ? this.storage.signedGetUrl(row.sagaScreenshotKey, seconds, now)
        : undefined,
    ]);
    if (!alive()) return null;
    return new ReportGalleryItemDto(row, {
      start,
      finish,
      screenshot,
      ...(thumbnails ? { startThumbnail: start, finishThumbnail: finish } : {}),
    });
  }
}
