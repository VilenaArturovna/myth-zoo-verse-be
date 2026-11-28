export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const EXISTING_PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_REQUIREMENTS =
  '8–64 символа: заглавная и строчная латинские буквы и цифра. Кириллица и пробелы запрещены.';
export const validNewPassword = (value: unknown): value is string =>
  typeof value === 'string' &&
  Array.from(value).length >= PASSWORD_MIN_LENGTH &&
  Array.from(value).length <= PASSWORD_MAX_LENGTH &&
  /[A-Z]/.test(value) &&
  /[a-z]/.test(value) &&
  /[0-9]/.test(value) &&
  !/[\s\p{White_Space}\p{Script=Cyrillic}]/u.test(value);
