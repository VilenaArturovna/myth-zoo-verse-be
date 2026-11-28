const sharp: typeof import('sharp').default = require('sharp');
import { PayloadTooLargeException, BadRequestException } from '@nestjs/common';
import {
  Injectable,
  ConflictException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { StorageService } from '@modules/storage/storage.service';
import { StorageSettings } from '@src/common/config/storage-configuration';
import {
  validateReportImage,
  imageProcessingError,
  ReportImageUpload,
} from '@modules/reports/photos/report-image';
import {
  UserProfileRepository,
  AvatarState,
} from '../profile/user-profile.repository';
export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;
export function isAvatarKey(key: string, userId: string): boolean {
  const prefix = `avatars/${userId}/`;
  return (
    typeof key === 'string' &&
    key.startsWith(prefix) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(
      key.slice(prefix.length),
    )
  );
}
@Injectable()
export class UserAvatarService {
  private readonly logger = new Logger(UserAvatarService.name);
  private readonly enabled: boolean;
  constructor(
    private readonly repository: UserProfileRepository,
    private readonly storage: StorageService,
    config: ConfigService,
  ) {
    this.enabled = config.get<StorageSettings>('storage').enabled;
  }
  async url(userId: string, key?: string): Promise<string | null> {
    if (!this.enabled || !key || !isAvatarKey(key, userId)) return null;
    try {
      return await this.storage.signedGetUrl(key);
    } catch {
      return null;
    }
  }
  async ownUrl(userId: string) {
    const state = await this.repository.avatarState(userId);
    return { avatarUrl: await this.url(userId, state.avatarKey) };
  }
  async upload(userId: string, file: ReportImageUpload) {
    return this.store(userId, file);
  }
  async importInitial(
    userId: string,
    version: string,
    file: ReportImageUpload,
  ) {
    if (!this.enabled) return { avatarUrl: null };
    const before = await this.repository.avatarState(userId);
    if (before.avatarKey || before.avatarVersion !== version)
      return { avatarUrl: null };
    return this.store(userId, file, before);
  }
  private async store(
    userId: string,
    file: ReportImageUpload,
    observed?: AvatarState,
  ) {
    if (!this.enabled)
      throw new ServiceUnavailableException('Хранилище аватаров не настроено');
    if (
      file &&
      (file.buffer?.length > AVATAR_MAX_BYTES || file.size > AVATAR_MAX_BYTES)
    )
      throw new PayloadTooLargeException(
        'Максимальный размер фотографии — 10 МБ.',
      );
    await validateReportImage(file, AVATAR_MAX_BYTES);
    let optimized: Buffer;
    try {
      optimized = await sharp(file.buffer, {
        limitInputPixels: 40_000_000,
        failOn: 'warning',
        animated: false,
      })
        .rotate()
        .resize({
          width: 512,
          height: 512,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .toBuffer();
    } catch (error) {
      imageProcessingError(error, 'avatar');
    }

    const before = observed ?? (await this.repository.avatarState(userId));
    const key = `avatars/${userId}/${randomUUID()}.webp`;
    try {
      await this.storage.upload(key, optimized, 'image/webp');
    } catch (error) {
      await this.discard(userId, key);
      throw error;
    }
    try {
      if (!(await this.repository.swapAvatar(before, key)))
        throw new ConflictException(
          'Аватар уже изменён другим запросом; повторите загрузку',
        );
    } catch (error) {
      try {
        const current = await this.repository.avatarState(userId);
        if (current.avatarKey !== key) await this.discard(userId, key);
      } catch {
        this.logger.warn({ event: 'avatar_cleanup_deferred', userId, key });
      }
      throw error;
    }
    await this.retryCleanup(userId);
    // Another upload/delete may have won after our commit: respond with the current avatar.
    return this.ownUrl(userId);
  }
  async remove(userId: string) {
    const before = await this.repository.avatarState(userId);
    if (!(await this.repository.swapAvatar(before, null)))
      throw new ConflictException(
        'Аватар уже изменён другим запросом; повторите удаление',
      );
    await this.retryCleanup(userId);
    return { avatarUrl: null };
  }
  private async discard(userId: string, key: string) {
    try {
      await this.storage.delete(key);
    } catch {
      try {
        await this.repository.enqueueUnused(userId, key);
      } catch {
        this.logger.warn({ event: 'avatar_cleanup_deferred', userId, key });
      }
    }
  }
  private async retryCleanup(userId: string) {
    try {
      for (const key of await this.repository.cleanupKeys(userId)) {
        if (!isAvatarKey(key, userId)) continue;
        try {
          await this.storage.delete(key);
          await this.repository.clearCleanupKey(userId, key);
        } catch {
          this.logger.warn({ event: 'avatar_cleanup_deferred', userId, key });
        }
      }
    } catch {
      this.logger.warn({ event: 'avatar_cleanup_deferred', userId });
    }
  }
}
