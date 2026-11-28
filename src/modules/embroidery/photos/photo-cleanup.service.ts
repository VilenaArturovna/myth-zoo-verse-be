import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { StorageSettings } from '@src/common/config/storage-configuration';
import { StorageService } from '@modules/storage/storage.service';
import {
  EmbroideryPhotoCleanupRepository,
  PhotoCleanupClaim,
} from './photo-cleanup.repository';
import { isEmbroideryPhotoKey } from './photo-keys';

@Injectable()
export class EmbroideryPhotoCleanupService {
  private readonly logger = new Logger(EmbroideryPhotoCleanupService.name);
  private readonly enabled: boolean;
  constructor(
    private readonly repository: EmbroideryPhotoCleanupRepository,
    private readonly storage: StorageService,
    config: ConfigService,
  ) {
    this.enabled = config.get<StorageSettings>('storage').enabled;
  }
  @Cron(CronExpression.EVERY_5_MINUTES, {
    name: 'embroidery-unused-photos',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  async retryPending() {
    await this.clean();
  }
  async clean(projectId?: string): Promise<void> {
    if (!this.enabled) return;
    try {
      for (const item of await this.repository.candidates(projectId)) {
        if (!isEmbroideryPhotoKey(item.key, item.projectId)) {
          this.logger.warn({
            event: 'embroidery_cleanup_invalid_key',
            projectId: item.projectId,
          });
          continue;
        }
        let claim: PhotoCleanupClaim;
        try {
          claim = await this.repository.claim(item.key);
          if (!claim) continue;
          if (!(await this.repository.refreshUnused(claim))) {
            await this.repository.release(claim);
            continue;
          }
          await this.storage.delete(claim.key);
          await this.repository.finish(claim);
        } catch {
          this.logger.warn({
            event: 'embroidery_cleanup_deferred',
            projectId: item.projectId,
          });
          if (claim)
            try {
              await this.repository.release(claim);
            } catch {
              /* Expiring lease permits another retry. */
            }
        }
      }
    } catch {
      this.logger.warn({
        event: 'embroidery_cleanup_batch_deferred',
        projectId,
      });
    }
  }
}
