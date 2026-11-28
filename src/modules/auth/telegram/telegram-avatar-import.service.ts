import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageSettings } from '@src/common/config/storage-configuration';
import { UserAvatarService } from '@modules/users/avatars/user-avatar.service';
import { TelegramAvatarDownloader } from './telegram-avatar-downloader';
@Injectable()
export class TelegramAvatarImportService {
  private readonly enabled: boolean;
  private readonly logger = new Logger(TelegramAvatarImportService.name);
  constructor(
    private readonly downloader: TelegramAvatarDownloader,
    private readonly avatars: UserAvatarService,
    config: ConfigService,
  ) {
    this.enabled = config.get<StorageSettings>('storage').enabled;
  }
  async run(
    userId: string,
    version: string,
    picture?: string,
  ): Promise<string | null> {
    if (!this.enabled || !picture || !version) return null;
    try {
      const file = await this.downloader.download(picture);
      const result = await this.avatars.importInitial(userId, version, file);
      return result?.avatarUrl ?? null;
    } catch {
      this.logger.warn({ event: 'telegram_avatar_import_failed' });
      return null;
    }
  }
}
