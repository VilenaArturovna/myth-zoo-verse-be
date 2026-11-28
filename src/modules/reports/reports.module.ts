import { ReviewQueueCountController } from './review-queue/review-queue-count.controller';
import { GetReviewQueueCountHandler } from './review-queue/review-queue-count.query';
import { ReviewQueueCountReadDao } from './review-queue/review-queue-count.read.dao';
import { ReportThumbnailService } from './photos/report-thumbnail.service';
import { ReportGalleryController } from './gallery/report-gallery.controller';
import { ReportGalleryService } from './gallery/report-gallery.service';
import { ReportGalleryReadDao } from './gallery/report-gallery.read.dao';
import {
  GetReportGalleryHandler,
  GetPublicReportHandler,
} from './gallery/report-gallery.query';
import { ReportPhotoCleanupRepository } from './photos/report-photo-cleanup.repository';
import { ReportPhotoCleanupService } from './photos/report-photo-cleanup.service';
import { reportPhotoUploadOptions } from './photos/report-image';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { StorageModule } from '@modules/storage/storage.module';
import { StorageSettings } from '@src/common/config/storage-configuration';
import { ReportPhotoController } from './photos/report-photo.controller';
import { ReportPhotoService } from './photos/report-photo.service';
import { ScheduleModule } from '@nestjs/schedule';
import { ReportReviewExpiryService } from './services/report-review-expiry.service';
import { ReportReviewerGuard } from './guards/report-reviewer.guard';
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ReportsUnitOfWork } from '@modules/reports/database/unit-of-work';
import { commandControllers, commandHandlers } from '@modules/reports/commands';
import { queryControllers, queryHandlers } from '@modules/reports/queries';
import { readDaoProviders } from '@modules/reports/database';

@Module({
  imports: [
    CqrsModule,
    ScheduleModule.forRoot(),
    StorageModule,
    MulterModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        reportPhotoUploadOptions(
          config.get<StorageSettings>('storage').maxFileBytes,
        ),
    }),
  ],
  exports: [],
  providers: [
    GetReviewQueueCountHandler,
    ReviewQueueCountReadDao,
    ReportGalleryService,
    ReportGalleryReadDao,
    GetReportGalleryHandler,
    GetPublicReportHandler,
    ReportPhotoCleanupRepository,
    ReportPhotoCleanupService,
    ReportPhotoService,
    ReportThumbnailService,
    ReportReviewExpiryService,
    ReportReviewerGuard,
    ReportsUnitOfWork,
    ...commandHandlers,
    ...queryHandlers,
    ...readDaoProviders,
  ],
  controllers: [
    ReviewQueueCountController,
    ReportGalleryController,
    ReportPhotoController,
    ...commandControllers,
    ...queryControllers,
  ],
})
export class ReportsModule {}
