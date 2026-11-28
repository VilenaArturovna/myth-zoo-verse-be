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
    Object.assign(result, completionColumns(input.completedAt));
  return result;
}
@Injectable()
export class EmbroideryProjectService {
  constructor(
    private readonly repository: EmbroideryProjectRepository,
    private readonly limits: EmbroideryLimitsService,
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
      startedAt: input.startedAt ?? null,
      createdAt: now,
      updatedAt: now,
    };
    if (values.startedAt) checkDate(values.startedAt);
    assertInitialState(values);
    return this.repository.transaction(async (trx) => {
      await this.limits.assertCanEnterStatus(userId, values.status, trx);
      if (
        values.designerId &&
        !(await this.repository.designerExists(trx, values.designerId))
      )
        throw new BadRequestException('Дизайнер не найден');
      const effectiveAt = values.startedAt
        ? `${values.startedAt}T00:00:00.000Z`
        : now;
      const created = await this.repository.insert(trx, values, effectiveAt);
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
    const { rows, ...pagination } = await this.repository.list(input, userId);
    return {
      data: rows.map((row) =>
        userId === undefined
          ? new PublicEmbroideryProjectDto(row)
          : new OwnEmbroideryProjectDto(row),
      ),
      ...pagination,
    };
  }
}
