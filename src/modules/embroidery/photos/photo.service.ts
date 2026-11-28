import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { StorageService } from '@modules/storage/storage.service';
import { StorageSettings } from '@src/common/config/storage-configuration';
import { EmbroideryPhotoType } from '../types';
import {
  EmbroideryImageService,
  EmbroideryImageUpload,
} from './photo-image.service';
import { EmbroideryPhotoRepository } from './photo.repository';
import { EmbroideryPhotoCleanupRepository } from './photo-cleanup.repository';
import { EmbroideryPhotoCleanupService } from './photo-cleanup.service';
import {
  EmbroideryCoverType,
  CoverUploadDto,
  EmbroideryPhotoDto,
  PhotoRecord,
} from './photo.dto';
import { photoKeys } from './photo-keys';

@Injectable()
export class EmbroideryPhotoService {
  private readonly logger = new Logger(EmbroideryPhotoService.name);
  private readonly settings: StorageSettings;
  constructor(
    private readonly repository: EmbroideryPhotoRepository,
    private readonly images: EmbroideryImageService,
    private readonly storage: StorageService,
    private readonly garbage: EmbroideryPhotoCleanupRepository,
    private readonly cleanup: EmbroideryPhotoCleanupService,
    config: ConfigService,
  ) {
    this.settings = config.get<StorageSettings>('storage');
  }
  // Signs metadata already authorized and selected by the caller, without a database read.
  async thumbnailUrl(
    row: Pick<PhotoRecord, 'projectId' | 'id'> & {
      thumbnailKey: string | null;
    },
  ): Promise<string> {
    if (row.thumbnailKey !== photoKeys(row.projectId, row.id).thumbnailKey)
      throw new InternalServerErrorException(
        'Некорректные метаданные фотографии',
      );
    return this.storage.signedGetUrl(
      row.thumbnailKey,
      Math.min(this.settings.signedUrlSeconds, 300),
    );
  }
  private async dto(row: PhotoRecord): Promise<EmbroideryPhotoDto> {
    const expected = photoKeys(row.projectId, row.id);
    if (
      row.imageKey !== expected.imageKey ||
      row.thumbnailKey !== expected.thumbnailKey
    )
      throw new InternalServerErrorException(
        'Некорректные метаданные фотографии',
      );
    const expiresIn = Math.min(this.settings.signedUrlSeconds, 300);
    const [url, thumbnailUrl] = await Promise.all([
      this.storage.signedGetUrl(row.imageKey, expiresIn),
      this.thumbnailUrl(row),
    ]);
    return new EmbroideryPhotoDto(row, url, thumbnailUrl, expiresIn);
  }
  async cover(projectId: string, userId?: string) {
    const rows = await this.repository.read(projectId, userId);
    const row = rows.find((p) => p.slot === 0);
    return row ? this.dto(row) : null;
  }
  async photos(projectId: string, userId?: string) {
    const rows = await this.repository.read(projectId, userId);
    return {
      data: await Promise.all(
        rows.filter((p) => p.slot > 0).map((row) => this.dto(row)),
      ),
    };
  }
  async upload(
    userId: string,
    projectId: string,
    file: EmbroideryImageUpload,
    cover: boolean,
    input: CoverUploadDto = {},
  ) {
    projectId = projectId.toLowerCase();
    if (
      input.type !== undefined &&
      !Object.values(EmbroideryCoverType).includes(input.type)
    )
      throw new BadRequestException('Недопустимый тип обложки');
    await this.repository.ownerProject(userId, projectId);
    if (!this.settings.enabled)
      throw new ServiceUnavailableException(
        'Хранилище фотографий не настроено',
      );
    const image = await this.images.prepare(file);
    const id = randomUUID(),
      keys = photoKeys(projectId, id),
      objects = [keys.imageKey, keys.thumbnailKey];
    await this.repository.stage(userId, projectId, id, objects);
    let saved: PhotoRecord;
    try {
      await this.storage.upload(keys.imageKey, image.main, 'image/webp');
      await this.storage.upload(
        keys.thumbnailKey,
        image.thumbnail,
        'image/webp',
      );
      saved = await this.repository.publish(
        userId,
        projectId,
        {
          id,
          projectId,
          ...keys,
          mimeType: 'image/webp',
          sizeBytes: image.main.length,
          sourceSizeBytes: image.sourceSizeBytes,
          width: image.width,
          height: image.height,
          thumbnailSizeBytes: image.thumbnail.length,
          thumbnailWidth: image.thumbnailWidth,
          thumbnailHeight: image.thumbnailHeight,
        },
        cover,
        input,
      );
    } catch (error) {
      try {
        await this.garbage.abandon(projectId, id, objects);
      } catch {
        this.logger.warn({
          event: 'embroidery_upload_cleanup_deferred',
          projectId,
        });
      }
      await this.cleanup.clean(projectId);
      throw error;
    }
    await this.cleanup.clean(projectId);
    return this.dto(saved);
  }
  async changeCover(
    userId: string,
    projectId: string,
    type: EmbroideryCoverType,
  ) {
    if (!Object.values(EmbroideryCoverType).includes(type))
      throw new BadRequestException('Недопустимый тип обложки');
    return this.dto(
      await this.repository.changeCover(
        userId,
        projectId,
        type as unknown as EmbroideryPhotoType,
      ),
    );
  }
  async removeCover(userId: string, projectId: string) {
    await this.repository.remove(userId, projectId);
    await this.cleanup.clean(projectId);
  }
  async removePhoto(userId: string, projectId: string, photoId: string) {
    await this.repository.remove(userId, projectId, photoId);
    await this.cleanup.clean(projectId);
  }
  async purgeProjectPhotos(userId: string, projectId: string) {
    await this.repository.detachForPurge(userId, projectId);
    await this.cleanup.clean(projectId);
  }
}
