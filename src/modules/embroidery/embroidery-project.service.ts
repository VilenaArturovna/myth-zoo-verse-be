import {
  EmbroideryProgressCalculator,
  emptyAggregate,
} from './analytics/progress.calculator';
import { AnalyticsProject } from './analytics/analytics.types';
import { EmbroideryPhotoService } from './photos/photo.service';
import { EmbroideryPercentageGuard } from './entries/percentage-guard';
import { calendarToday } from './status/calendar';
import { EmbroideryStatusService } from './status/status.service';
import { BadRequestException, Injectable } from '@nestjs/common';
import { EmbroideryProjectRepository } from './database/embroidery-project.repository';
import { EmbroideryLimitsService } from './embroidery-limits.service';
import {
  CreateEmbroideryProjectDto,
  PatchEmbroideryProjectDto,
  EmbroideryListDto,
} from './embroidery.dto';
import { CHANGE_FIELDS, INITIAL_FIELDS } from './project-fields';
import {
  assertInitialState,
  checkDate,
  completionColumns,
} from './project-rules';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod,
  EmbroideryVisibility,
} from './types';
import {
  OwnEmbroideryProjectDto,
  OwnEmbroideryProjectListItemDto,
  PublicEmbroideryProjectDto,
} from './project-view';

function changes(input: Record<string, any>) {
  const result: Record<string, any> = {};
  for (const key of CHANGE_FIELDS)
    if (
      input[key] !== undefined &&
      !['trackingMode', 'completedAt'].includes(key)
    )
      result[key] = input[key];
  if (input.trackingMode !== undefined)
    result.trackingMethod = input.trackingMode;
  if (input.completedAt !== undefined)
    Object.assign(result, completionColumns(input.completedAt, input.timeZone));
  return result;
}
@Injectable()
export class EmbroideryProjectService {
  constructor(
    private readonly repository: EmbroideryProjectRepository,
    private readonly limits: EmbroideryLimitsService,
    private readonly statuses: EmbroideryStatusService,
    private readonly percentages: EmbroideryPercentageGuard,
    private readonly calculator: EmbroideryProgressCalculator,
    private readonly photos: EmbroideryPhotoService,
  ) {}
  async create(userId: string, input: CreateEmbroideryProjectDto) {
    if (!input.title?.trim())
      throw new BadRequestException('Укажите название проекта');
    const trackingMode =
      input.trackingMode === undefined
        ? EmbroideryTrackingMethod.stitches
        : input.trackingMode;
    if (!Object.values(EmbroideryTrackingMethod).includes(trackingMode))
      throw new BadRequestException(
        'Укажите trackingMode: stitches или percentage',
      );
    const now = new Date().toISOString();
    const values: Record<string, any> = {
      ...changes(input),
      userId,
      title: input.title.trim(),
      status: input.status ?? Status.planned,
      visibility: input.visibility ?? EmbroideryVisibility.public,
      trackingMethod: trackingMode,
      startedAt:
        input.startedAt ??
        ([Status.inProgress, Status.paused, Status.abandoned].includes(
          input.status,
        )
          ? calendarToday(input.timeZone)
          : null),
      createdAt: now,
      updatedAt: now,
    };
    if (values.startedAt)
      checkDate(values.startedAt, false, new Date(), input.timeZone);
    assertInitialState(values);
    return this.repository.transaction(async (trx) => {
      await this.limits.assertCanEnterStatus(userId, values.status, trx);
      if (
        values.designerId &&
        !(await this.repository.designerExists(trx, values.designerId))
      )
        throw new BadRequestException('Дизайнер не найден');
      const effectiveDate =
        values.status === Status.planned
          ? null
          : values.status === Status.completed
            ? (values.completedAt ?? null)
            : values.startedAt;
      const created = await this.repository.insert(trx, values, effectiveDate);
      return new OwnEmbroideryProjectDto(
        await this.repository.one(created.id, userId, trx),
      );
    });
  }
  async update(userId: string, id: string, input: PatchEmbroideryProjectDto) {
    if (input.status !== undefined || input.startedAt !== undefined)
      throw new BadRequestException(
        'Статус и дата начала изменяются отдельно от характеристик',
      );
    const patch = changes(input);
    if (!Object.keys(patch).length)
      throw new BadRequestException('Укажите изменения проекта');
    return this.repository.transaction(async (trx) => {
      const current = await this.repository.lockOwn(trx, userId, id);
      if (
        current.status === Status.completed &&
        INITIAL_FIELDS.some((k) => input[k] !== undefined)
      )
        throw new BadRequestException(
          'Начальный прогресс завершённой работы нельзя менять',
        );
      if (
        patch.trackingMethod !== undefined &&
        patch.trackingMethod !== current.trackingMethod &&
        (current.status === Status.completed ||
          (await this.repository.hasEntries(trx, id)))
      )
        throw new BadRequestException(
          'Нельзя менять способ учёта проекта с историей прогресса',
        );
      if (
        patch.designerId &&
        !(await this.repository.designerExists(trx, patch.designerId))
      )
        throw new BadRequestException('Дизайнер не найден');
      assertInitialState({ ...current, ...patch });
      if (
        (patch.trackingMethod ?? current.trackingMethod) ===
          EmbroideryTrackingMethod.percentage &&
        (patch.initialPercentage !== undefined ||
          patch.trackingMethod !== undefined)
      )
        await this.percentages.assertWithinLimit(trx, { ...current, ...patch });
      if (
        input.completedAt !== undefined &&
        current.status === Status.completed
      )
        await this.statuses.correctCompletionDate(
          trx,
          current,
          patch,
          input.timeZone,
        );
      await this.repository.patch(trx, id, userId, patch);
      return new OwnEmbroideryProjectDto(
        await this.repository.one(id, userId, trx),
      );
    });
  }
  async own(userId: string, id: string) {
    return new OwnEmbroideryProjectDto(await this.repository.one(id, userId));
  }
  async publicOne(id: string) {
    return new PublicEmbroideryProjectDto(await this.repository.one(id));
  }
  async list(input: EmbroideryListDto, userId?: string) {
    const { rows, entryTotals, ...pagination } = await this.repository.list(
      input,
      userId,
    );
    return {
      data: await Promise.all(
        rows.map(async (row) => {
          if (userId === undefined) return new PublicEmbroideryProjectDto(row);
          const totals = entryTotals[row.id] ?? emptyAggregate();
          const progress = this.calculator.progress(
            row as unknown as AnalyticsProject,
            totals,
          );
          return new OwnEmbroideryProjectListItemDto(
            row,
            progress,
            totals.lastReportDate,
            row.coverId
              ? await this.photos.thumbnailUrl({
                  projectId: row.id,
                  id: row.coverId,
                  thumbnailKey: row.coverThumbnailKey,
                })
              : null,
          );
        }),
      ),
      ...pagination,
    };
  }
}
