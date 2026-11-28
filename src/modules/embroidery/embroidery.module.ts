import { StorageModule } from '@modules/storage/storage.module';
import { ScheduleModule } from '@nestjs/schedule';
import { EmbroideryPhotoController } from './photos/photo.controller';
import { EmbroideryPhotoService } from './photos/photo.service';
import { EmbroideryPhotoRepository } from './photos/photo.repository';
import { EmbroideryImageService } from './photos/photo-image.service';
import { EmbroideryPhotoCleanupRepository } from './photos/photo-cleanup.repository';
import { EmbroideryPhotoCleanupService } from './photos/photo-cleanup.service';
import { EmbroideryPhotoReadGuard } from './photos/photo-read.guard';
import { embroideryPhotoHandlers } from './photos/photo.cqrs';
import { EmbroideryAnalyticsController } from './analytics/analytics.controller';
import { EmbroideryAnalyticsRepository } from './analytics/analytics.repository';
import { EmbroideryProgressCalculator } from './analytics/progress.calculator';
import { EmbroideryStatisticsService } from './analytics/statistics.service';
import { EmbroideryForecastService } from './analytics/forecast.service';
import { embroideryAnalyticsHandlers } from './analytics/analytics.cqrs';
import { EmbroideryEntryController } from './entries/entry.controller';
import { EmbroideryEntryRepository } from './entries/entry.repository';
import { EmbroideryEntryService } from './entries/entry.service';
import { EmbroideryPercentageGuard } from './entries/percentage-guard';
import { embroideryEntryHandlers } from './entries/entry.cqrs';
import { EmbroideryStatusController } from './status/status.controller';
import { EmbroideryStatusService } from './status/status.service';
import { EmbroideryStatusRepository } from './status/status.repository';
import { embroideryStatusHandlers } from './status/status.cqrs';
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { PremiumModule } from '@modules/premium/premium-access';
import { EmbroideryController } from './embroidery.controller';
import { embroideryHandlers } from './embroidery.cqrs';
import { EmbroideryProjectService } from './embroidery-project.service';
import { EmbroideryDesignerService } from './embroidery-designer.service';
import { EmbroideryLimitsService } from './embroidery-limits.service';
import { EmbroideryProjectRepository } from './database/embroidery-project.repository';
import { EmbroideryDesignerRepository } from './database/embroidery-designer.repository';
@Module({
  imports: [CqrsModule, PremiumModule, StorageModule, ScheduleModule],
  controllers: [
    EmbroideryAnalyticsController,
    EmbroideryPhotoController,
    EmbroideryController,
    EmbroideryStatusController,
    EmbroideryEntryController,
  ],
  providers: [
    ...embroideryAnalyticsHandlers,
    EmbroideryAnalyticsRepository,
    EmbroideryProgressCalculator,
    EmbroideryStatisticsService,
    EmbroideryForecastService,
    ...embroideryPhotoHandlers,
    EmbroideryPhotoService,
    EmbroideryPhotoRepository,
    EmbroideryImageService,
    EmbroideryPhotoCleanupRepository,
    EmbroideryPhotoCleanupService,
    EmbroideryPhotoReadGuard,
    ...embroideryHandlers,
    ...embroideryEntryHandlers,
    EmbroideryEntryService,
    EmbroideryEntryRepository,
    EmbroideryPercentageGuard,
    ...embroideryStatusHandlers,
    EmbroideryStatusService,
    EmbroideryStatusRepository,
    EmbroideryProjectService,
    EmbroideryDesignerService,
    EmbroideryLimitsService,
    EmbroideryProjectRepository,
    EmbroideryDesignerRepository,
  ],
  exports: [
    EmbroideryLimitsService,
    EmbroideryStatusService,
    EmbroideryPhotoService,
  ],
})
export class EmbroideryModule {}
