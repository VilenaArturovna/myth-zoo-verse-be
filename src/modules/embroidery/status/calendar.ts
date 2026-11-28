import { BadRequestException } from '@nestjs/common';

// Until a platform profile timezone exists, clients can supply their IANA timezone.
export function calendarToday(timeZone = 'UTC', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    return ['year', 'month', 'day']
      .map((type) => parts.find((p) => p.type === type).value)
      .join('-');
  } catch {
    throw new BadRequestException('Укажите корректный часовой пояс IANA');
  }
}
