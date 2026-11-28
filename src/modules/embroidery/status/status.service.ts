import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Knex } from 'knex';
import { EmbroideryProjectRepository } from '../database/embroidery-project.repository';
import { EmbroideryLimitsService } from '../embroidery-limits.service';
import { EmbroideryStatusRepository } from './status.repository';
import { EmbroideryProjectStatus as Status } from '../types';
import { OwnEmbroideryProjectDto } from '../project-view';
import { checkDate } from '../project-rules';
import { calendarToday } from './calendar';
import { assertHistory, assertTransition, StatusProject } from './status-rules';
import {
  CompleteProjectDto,
  CorrectStatusEventDto,
  TransitionStatusDto,
  StatusDateDto,
} from './status.dto';

@Injectable()
export class EmbroideryStatusService {
  constructor(
    private readonly projects: EmbroideryProjectRepository,
    private readonly history: EmbroideryStatusRepository,
    private readonly limits: EmbroideryLimitsService,
  ) {}
  list(userId: string, projectId: string) {
    return this.history.ownHistory(userId, projectId);
  }
  async transition(
    userId: string,
    projectId: string,
    input: TransitionStatusDto,
  ) {
    if (input.status === Status.completed)
      throw new BadRequestException(
        'Используйте отдельную операцию завершения',
      );
    return this.change(userId, projectId, input.status, input);
  }
  async complete(userId: string, projectId: string, input: CompleteProjectDto) {
    return this.change(userId, projectId, Status.completed, input);
  }
  private change(
    userId: string,
    projectId: string,
    target: Status,
    input: StatusDateDto,
  ) {
    const date = checkDate(
      input.effectiveDate ?? calendarToday(input.timeZone),
      false,
      new Date(),
      input.timeZone,
    );
    return this.projects.transaction(async (trx) => {
      // Owner -> project is the common lock order for creation and transitions.
      await this.limits.lockOwner(userId, trx);
      const current = await this.projects.lockOwn(trx, userId, projectId);
      assertTransition(current.status, target);
      const events = await this.history.events(trx, projectId);
      const reports = await this.history.reportDates(trx, projectId);
      const patch: Record<string, any> = { status: target };
      if (current.status === Status.planned) patch.startedAt = date;
      if (target === Status.completed)
        Object.assign(patch, {
          completedAt: date,
          completedYear: null,
          completedMonth: null,
        });
      const event = {
        projectId,
        sequence: events.length,
        previousStatus: current.status,
        newStatus: target,
        effectiveDate: date,
      };
      const result = { ...current, ...patch };
      assertHistory(result, [...events, event], reports, input.timeZone);
      if (target !== Status.completed)
        await this.limits.assertCanEnterStatus(userId, target, trx, projectId);
      await this.projects.patch(trx, projectId, userId, patch);
      await this.history.append(trx, event);
      return new OwnEmbroideryProjectDto(
        await this.projects.one(projectId, userId, trx),
      );
    });
  }
  async correctEvent(
    userId: string,
    projectId: string,
    eventId: string,
    input: CorrectStatusEventDto,
  ) {
    const date = checkDate(
      input.effectiveDate,
      false,
      new Date(),
      input.timeZone,
    );
    return this.projects.transaction(async (trx) => {
      await this.limits.lockOwner(userId, trx);
      const project = await this.projects.lockOwn(trx, userId, projectId);
      const events = await this.history.events(trx, projectId);
      const event = events.find((e) => e.id === eventId);
      if (!event) throw new NotFoundException('Событие не найдено');
      if (event.newStatus === Status.completed)
        throw new BadRequestException(
          'Дата завершения изменяется в карточке проекта',
        );
      const revised = events.map((e) =>
        e.id === eventId ? { ...e, effectiveDate: date } : e,
      );
      const firstStarted = revised.find((e) => e.newStatus !== Status.planned);
      const patch = firstStarted?.id === eventId ? { startedAt: date } : {};
      const reports = await this.history.reportDates(trx, projectId);
      assertHistory({ ...project, ...patch }, revised, reports, input.timeZone);
      await this.history.correct(trx, projectId, eventId, date);
      await this.projects.patch(trx, projectId, userId, patch);
      return this.history.events(trx, projectId);
    });
  }
  // Called by the existing owner PATCH while its project row lock is held; never changes status.
  async correctCompletionDate(
    trx: Knex.Transaction,
    project: StatusProject,
    patch: Record<string, any>,
    timeZone = 'UTC',
  ) {
    const events = await this.history.events(trx, project.id);
    const completion = events[events.length - 1];
    if (!completion || completion.newStatus !== Status.completed)
      throw new BadRequestException('Нет события завершения');
    const date: string | null = patch.completedAt ?? null;
    if (completion.sequence !== 0 && date === null)
      throw new BadRequestException(
        'Для завершённого переходом проекта требуется точная дата',
      );
    const revised = events.map((e) =>
      e.id === completion.id ? { ...e, effectiveDate: date } : e,
    );
    const reports = await this.history.reportDates(trx, project.id);
    assertHistory({ ...project, ...patch }, revised, reports, timeZone);
    await this.history.correct(trx, project.id, completion.id, date);
  }
}
