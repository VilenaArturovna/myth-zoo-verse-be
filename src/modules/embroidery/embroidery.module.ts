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
  imports: [CqrsModule, PremiumModule],
  controllers: [
    EmbroideryController,
    EmbroideryStatusController,
    EmbroideryEntryController,
  ],
  providers: [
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
  exports: [EmbroideryLimitsService, EmbroideryStatusService],
})
export class EmbroideryModule {}
