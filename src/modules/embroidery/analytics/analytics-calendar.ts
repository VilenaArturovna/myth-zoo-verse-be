import { BadRequestException } from '@nestjs/common';
import { calendarToday } from '../status/calendar';
import {
  isActiveCalendarDay,
  StatusEvent,
  StatusProject,
} from '../status/status-rules';
import { Period } from './analytics.types';

const DAY_MS = 86400000;
// UTC is used solely as a calendar arithmetic representation; stored DATEs are not timezone-shifted.
export function dayIndex(day: string): number {
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    day.startsWith('0000')
  )
    throw new BadRequestException('Некорректная календарная дата');
  const instant = new Date(`${day}T00:00:00Z`);
  if (
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString().slice(0, 10) !== day
  )
    throw new BadRequestException('Некорректная календарная дата');
  return instant.getTime() / DAY_MS;
}
export function fromDayIndex(index: number) {
  const iso = new Date(index * DAY_MS).toISOString();
  if (!/^\d{4}-/.test(iso) || iso.startsWith('0000'))
    throw new BadRequestException('Дата вне поддерживаемого диапазона');
  return iso.slice(0, 10);
}
export const addCalendarDays = (day: string, offset: number) =>
  fromDayIndex(dayIndex(day) + offset);
export const recent30Days = (today: string): Period => ({
  from: addCalendarDays(today, -29),
  to: today,
});
export function activeCalendarDays(
  project: StatusProject,
  events: readonly StatusEvent[],
  period: Period,
): number {
  const start = dayIndex(period.from),
    stop = dayIndex(period.to) + 1;
  if (stop <= start) return 0;
  // State can change on an event day and on the next day. Count constant-state spans,
  // reusing the stage-2.2 interpretation instead of looping over every historical day.
  const boundaries = new Set([start, stop]);
  for (const event of events)
    if (event.effectiveDate) {
      const day = dayIndex(event.effectiveDate);
      for (const boundary of [day, day + 1])
        if (boundary > start && boundary < stop) boundaries.add(boundary);
    }
  const ordered = [...boundaries].sort((a, b) => a - b);
  let count = 0;
  for (let index = 0; index < ordered.length - 1; index++) {
    if (isActiveCalendarDay(project, events, fromDayIndex(ordered[index])))
      count += ordered[index + 1] - ordered[index];
  }
  return count;
}
export interface PeriodInput {
  period?: 'day' | 'week' | 'month' | 'range';
  date?: string;
  from?: string;
  to?: string;
  groupBy?: 'day' | 'week' | 'month';
  timeZone?: string;
}
export function resolvePeriod(input: PeriodInput, now = new Date()) {
  const today = calendarToday(input.timeZone, now);
  const kind = input.period ?? 'month';
  let period: Period;
  if (kind === 'range') {
    if (!input.from || !input.to || input.date !== undefined)
      throw new BadRequestException('Для диапазона укажите from и to без date');
    if (dayIndex(input.from) > dayIndex(input.to))
      throw new BadRequestException('Начало диапазона позже окончания');
    period = { from: input.from, to: input.to };
  } else {
    if (input.from !== undefined || input.to !== undefined)
      throw new BadRequestException('from и to используются только для range');
    const date = input.date ?? today;
    const index = dayIndex(date);
    if (kind === 'day') period = { from: date, to: date };
    else if (kind === 'week') {
      // ISO calendar weeks start on Monday, matching PostgreSQL date_trunc('week').
      const weekday = new Date(index * DAY_MS).getUTCDay();
      const from = index - ((weekday + 6) % 7);
      period = { from: fromDayIndex(from), to: fromDayIndex(from + 6) };
    } else {
      const from = `${date.slice(0, 7)}-01`;
      const next = new Date(`${from}T00:00:00Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      period = { from, to: fromDayIndex(next.getTime() / DAY_MS - 1) };
    }
  }
  return {
    ...period,
    groupBy: input.groupBy ?? (kind === 'range' ? 'day' : kind),
    timeZone: input.timeZone ?? 'UTC',
    asOf: today,
  };
}
