import { BadRequestException, Injectable } from '@nestjs/common';
import { EmbroideryProjectRepository } from '../database/embroidery-project.repository';
import { EmbroideryStatusRepository } from '../status/status.repository';
import { assertDiaryActionAllowed } from '../status/status-rules';
import { calendarToday } from '../status/calendar';
import { STITCH_KINDS } from '../project-fields';
import { EmbroideryTrackingMethod as Tracking } from '../types';
import { EmbroideryEntryRepository } from './entry.repository';
import { EmbroideryPercentageGuard } from './percentage-guard';
import {
  CreateEmbroideryEntryDto,
  PatchEmbroideryEntryDto,
  EntryChangesDto,
  EntryListDto,
  EntryTimeZoneDto,
  EmbroideryEntryDto,
} from './entry.dto';

const STITCH_FIELDS = STITCH_KINDS.map((kind) => `delta${kind}`);
function changes(input: EntryChangesDto, mode: Tracking): Record<string, any> {
  if (
    mode === Tracking.percentage &&
    STITCH_FIELDS.some((field) => input[field] !== undefined)
  )
    throw new BadRequestException(
      'Для процентного учёта нельзя указывать количество стежков',
    );
  if (mode === Tracking.stitches && input.deltaPercentage !== undefined)
    throw new BadRequestException(
      'Для учёта стежков нельзя указывать процентный прирост',
    );
  const values: Record<string, any> = {};
  const fields =
    mode === Tracking.percentage ? ['deltaPercentage'] : STITCH_FIELDS;
  for (const field of [...fields, 'reportDate', 'minutes'])
    if (input[field] !== undefined) values[field] = input[field];
  return values;
}
@Injectable()
export class EmbroideryEntryService {
  constructor(
    private readonly projects: EmbroideryProjectRepository,
    private readonly entries: EmbroideryEntryRepository,
    private readonly statuses: EmbroideryStatusRepository,
    private readonly percentages: EmbroideryPercentageGuard,
  ) {}
  async create(
    userId: string,
    projectId: string,
    input: CreateEmbroideryEntryDto,
  ) {
    return this.projects.transaction(async (trx) => {
      // Entry writes need only the project lock; they never acquire an owner lock afterwards.
      // Status operations acquire owner -> project; both serialize on this same parent row.
      const project = await this.projects.lockOwn(trx, userId, projectId);
      const values = changes(input, project.trackingMethod);
      const date = input.reportDate ?? calendarToday(input.timeZone);
      const events = await this.statuses.events(trx, projectId);
      assertDiaryActionAllowed(project, events, date, input.timeZone);
      if (project.trackingMethod === Tracking.percentage) {
        values.deltaPercentage ??= '0';
        await this.percentages.assertWithinLimit(
          trx,
          project,
          values.deltaPercentage,
        );
      } else for (const field of STITCH_FIELDS) values[field] ??= 0;
      const row = await this.entries.insert(trx, {
        ...values,
        projectId,
        reportDate: date,
        minutes: input.minutes ?? null,
      });
      return new EmbroideryEntryDto(row, project.trackingMethod);
    });
  }
  async update(
    userId: string,
    projectId: string,
    entryId: string,
    input: PatchEmbroideryEntryDto,
  ) {
    return this.projects.transaction(async (trx) => {
      const project = await this.projects.lockOwn(trx, userId, projectId);
      const current = await this.entries.one(trx, projectId, entryId);
      const values = changes(input, project.trackingMethod);
      if (!Object.keys(values).length)
        throw new BadRequestException('Укажите изменения записи');
      const events = await this.statuses.events(trx, projectId);
      assertDiaryActionAllowed(
        project,
        events,
        values.reportDate ?? current.reportDate,
        input.timeZone,
      );
      if (project.trackingMethod === Tracking.percentage)
        await this.percentages.assertWithinLimit(
          trx,
          project,
          values.deltaPercentage ?? current.deltaPercentage,
          entryId,
        );
      const row = await this.entries.patch(trx, projectId, entryId, values);
      return new EmbroideryEntryDto(row, project.trackingMethod);
    });
  }
  async remove(
    userId: string,
    projectId: string,
    entryId: string,
    input: EntryTimeZoneDto,
  ) {
    await this.projects.transaction(async (trx) => {
      const project = await this.projects.lockOwn(trx, userId, projectId);
      const current = await this.entries.one(trx, projectId, entryId);
      const events = await this.statuses.events(trx, projectId);
      assertDiaryActionAllowed(
        project,
        events,
        current.reportDate,
        input.timeZone,
      );
      await this.entries.remove(trx, projectId, entryId);
    });
  }
  async list(userId: string, projectId: string, input: EntryListDto) {
    return this.entries.readSnapshot(async (trx) => {
      const project = await this.entries.ownProject(trx, userId, projectId);
      const { rows, ...pagination } = await this.entries.list(
        trx,
        projectId,
        input.page ?? 1,
        input.limit ?? 24,
      );
      return {
        data: rows.map(
          (row) => new EmbroideryEntryDto(row, project.trackingMethod),
        ),
        ...pagination,
      };
    });
  }
  async one(userId: string, projectId: string, entryId: string) {
    return this.entries.readSnapshot(async (trx) => {
      const project = await this.entries.ownProject(trx, userId, projectId);
      return new EmbroideryEntryDto(
        await this.entries.one(trx, projectId, entryId),
        project.trackingMethod,
      );
    });
  }
}
