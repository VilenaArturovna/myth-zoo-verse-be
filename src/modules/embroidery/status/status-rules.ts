import { BadRequestException, ConflictException } from '@nestjs/common';
import { EmbroideryProjectStatus as Status } from '../types';
import { checkDate, completionValue } from '../project-rules';

export interface StatusEvent {
  id?: string;
  projectId: string;
  sequence: number;
  previousStatus: Status | null;
  newStatus: Status;
  effectiveDate: string | null;
  createdAt?: string;
}
export interface StatusProject {
  id: string;
  status: Status;
  startedAt?: string | null;
  completedAt?: string | null;
  completedYear?: number | null;
  completedMonth?: number | null;
  deletedAt?: string | null;
}
export const ALLOWED_TRANSITIONS: Record<Status, readonly Status[]> = {
  [Status.planned]: [Status.inProgress],
  [Status.inProgress]: [Status.paused, Status.abandoned, Status.completed],
  [Status.paused]: [Status.inProgress, Status.abandoned, Status.completed],
  [Status.abandoned]: [Status.inProgress, Status.paused, Status.completed],
  [Status.completed]: [],
};
export function assertTransition(from: Status, to: Status) {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to))
    throw new BadRequestException(`Переход ${from} → ${to} запрещён`);
}
// A day is active if it starts inProgress OR has an inProgress event on that day.
// Same-day pause/resume order affects the NEXT day's state; it never fabricates report times.
export function isActiveCalendarDay(
  project: StatusProject,
  events: readonly StatusEvent[],
  day: string,
): boolean {
  if (!project.startedAt || day < project.startedAt) return false;
  const completed = completionValue(project);
  if (completed && day > completed) return false;
  let state: Status = Status.planned;
  let active = false;
  for (const event of events) {
    if (event.effectiveDate === null) continue;
    if (event.effectiveDate < day) state = event.newStatus;
    else if (event.effectiveDate === day) {
      if (state === Status.inProgress || event.newStatus === Status.inProgress)
        active = true;
      state = event.newStatus;
    } else break;
  }
  return active || state === Status.inProgress;
}
// Shared gate for create/edit/delete diary operations in stage 2.3. Caller holds the project row lock.
export function assertDiaryActionAllowed(
  project: StatusProject,
  events: readonly StatusEvent[],
  reportDate: string,
  timeZone = 'UTC',
) {
  checkDate(reportDate, false, new Date(), timeZone);
  if (project.deletedAt || project.status !== Status.inProgress)
    throw new ConflictException('Дневник доступен только у проекта в процессе');
  if (!isActiveCalendarDay(project, events, reportDate))
    throw new BadRequestException(
      'Дата записи попадает вне периода работы над проектом',
    );
}
// Existing reports are checked historically, independently of the CURRENT diary write lock.
export function assertHistory(
  project: StatusProject,
  events: readonly StatusEvent[],
  reportDates: readonly string[],
  timeZone = 'UTC',
) {
  if (
    !events.length ||
    events[0].previousStatus !== null ||
    events[0].sequence !== 0
  )
    throw new ConflictException('Повреждена начальная история проекта');
  let previousDate: string | null = null;
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    if (event.projectId !== project.id || event.sequence !== index)
      throw new ConflictException('Нарушена последовательность событий');
    if (index) {
      if (event.previousStatus !== events[index - 1].newStatus)
        throw new ConflictException('Нарушена цепочка статусов');
      assertTransition(event.previousStatus, event.newStatus);
    }
    if (event.effectiveDate === null) {
      if (
        index !== 0 ||
        ![Status.planned, Status.completed].includes(event.newStatus)
      )
        throw new BadRequestException(
          'Для события необходима фактическая дата',
        );
    } else {
      checkDate(event.effectiveDate, false, new Date(), timeZone);
      if (previousDate && event.effectiveDate < previousDate)
        throw new BadRequestException('Дата нарушает хронологию переходов');
      previousDate = event.effectiveDate;
    }
  }
  if (events[events.length - 1].newStatus !== project.status)
    throw new ConflictException('Статус проекта не совпадает с историей');
  const firstStarted = events.find((e) => e.newStatus !== Status.planned);
  if (
    firstStarted &&
    firstStarted.newStatus !== Status.completed &&
    firstStarted.effectiveDate !== project.startedAt
  )
    throw new ConflictException('Дата начала не совпадает с историей');
  if (project.status === Status.planned && project.startedAt)
    throw new ConflictException('Запланированный проект не начат');
  const finish = completionValue(project);
  if (finish) checkDate(finish, true, new Date(), timeZone);
  if (
    finish &&
    project.startedAt &&
    finish < project.startedAt.slice(0, finish.length)
  )
    throw new BadRequestException('Завершение раньше начала');
  const last = events[events.length - 1];
  if (
    last.newStatus === Status.completed &&
    last.effectiveDate !== (project.completedAt ?? null)
  )
    throw new ConflictException('Дата завершения не совпадает с историей');
  for (const day of reportDates) {
    checkDate(day, false, new Date(), timeZone);
    if (!isActiveCalendarDay(project, events, day))
      throw new BadRequestException(
        'Изменение оставляет запись в запрещённом периоде',
      );
  }
}
