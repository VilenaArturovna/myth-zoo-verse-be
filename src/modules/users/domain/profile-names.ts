import { randomInt } from 'crypto';
import { BadRequestException } from '@nestjs/common';
const LETTER = '(?=\\p{L})[\\p{Script=Latin}\\p{Script=Cyrillic}]';
export const USERNAME_PATTERN = new RegExp(
  `^(?:${LETTER}|[0-9_-]){3,30}$`,
  'u',
);
export const FIRST_NAME_PATTERN = new RegExp(
  `^(?=.*${LETTER})(?:${LETTER}|[ -]){1,50}$`,
  'u',
);
export const normalizeUsername = (value: string) => value.normalize('NFC');
export const normalizeFirstName = (value: string) =>
  value.trim().normalize('NFC');
export const validUsername = (value: unknown): value is string =>
  typeof value === 'string' && USERNAME_PATTERN.test(normalizeUsername(value));
export const validFirstName = (value: unknown): value is string =>
  typeof value === 'string' &&
  FIRST_NAME_PATTERN.test(normalizeFirstName(value));
export function checkUsername(value: unknown): string {
  if (!validUsername(value))
    throw new BadRequestException(
      'Никнейм: 3–30 букв, цифр, _ или -, без пробелов',
    );
  return normalizeUsername(value);
}
export function checkFirstName(value: unknown): string {
  if (!validFirstName(value))
    throw new BadRequestException('Имя: 1–50 букв, пробелов или дефисов');
  return normalizeFirstName(value);
}
export const fallbackUsername = () =>
  `Пользователь${randomInt(1000, 1000000000)}`;
