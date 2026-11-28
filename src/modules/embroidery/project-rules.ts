import { BadRequestException } from '@nestjs/common';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Tracking,
} from './types';
import { calendarToday } from './status/calendar';
import { INITIAL_FIELDS, STITCH_KINDS } from './project-fields';

export function normalizeSearch(value: string) {
  return value
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/ё/g, 'е');
}
export function checkDate(
  value: string,
  partial = false,
  now = new Date(),
  timeZone = 'UTC',
) {
  if (
    typeof value !== 'string' ||
    !(partial ? /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/ : /^\d{4}-\d{2}-\d{2}$/).test(
      value,
    )
  ) {
    throw new BadRequestException('Некорректная дата');
  }
  const [year, month, day] = value.split('-').map(Number);
  const full = `${value}${value.length === 4 ? '-01-01' : value.length === 7 ? '-01' : ''}`;
  const date = new Date(`${full}T00:00:00Z`);
  if (
    !year ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== (month ?? 1) ||
    date.getUTCDate() !== (day ?? 1)
  )
    throw new BadRequestException('Некорректная календарная дата');
  // A partial date compares only its known components, never an invented day.
  if (value > calendarToday(timeZone, now).slice(0, value.length))
    throw new BadRequestException('Дата не может быть в будущем');
  return value;
}
export function completionColumns(value: string | null, timeZone = 'UTC') {
  if (!value)
    return { completedAt: null, completedYear: null, completedMonth: null };
  checkDate(value, true, new Date(), timeZone);
  if (value.length === 10)
    return { completedAt: value, completedYear: null, completedMonth: null };
  const [year, month] = value.split('-').map(Number);
  return {
    completedAt: null,
    completedYear: year,
    completedMonth: month ?? null,
  };
}
export function completionValue(row: {
  completedAt?: string;
  completedYear?: number;
  completedMonth?: number;
}) {
  if (row.completedAt) return row.completedAt;
  if (!row.completedYear) return null;
  return (
    String(row.completedYear).padStart(4, '0') +
    (row.completedMonth
      ? `-${String(row.completedMonth).padStart(2, '0')}`
      : '')
  );
}
export function assertInitialState(state: Record<string, any>) {
  const counted = STITCH_KINDS.some((k) => (state[`initial${k}`] ?? 0) !== 0);
  const percentage = Number(state.initialPercentage ?? 0);
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)
    throw new BadRequestException(
      'Начальная готовность должна быть от 0 до 100%',
    );
  if (state.trackingMethod === Tracking.percentage && counted)
    throw new BadRequestException(
      'Для процентного учёта нельзя задавать начальные стежки',
    );
  if (state.trackingMethod === Tracking.stitches && percentage !== 0)
    throw new BadRequestException(
      'Для учёта стежков нельзя задавать начальный процент',
    );
  if (
    state.status === Status.planned &&
    (state.startedAt || INITIAL_FIELDS.some((k) => Number(state[k] ?? 0) !== 0))
  )
    throw new BadRequestException('Запланированный проект ещё не начат');
  const completed = completionValue(state);
  if (completed && state.status !== Status.completed)
    throw new BadRequestException(
      'Дата завершения допустима только для завершённой работы',
    );
  if (
    completed &&
    state.startedAt &&
    completed < state.startedAt.slice(0, completed.length)
  )
    throw new BadRequestException('Завершение не может быть раньше начала');
}
