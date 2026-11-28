import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  RegisterDto,
  ResetPasswordDto,
  ChangePasswordDto,
  LoginDto,
} from '../dto/auth.dto';
import { validNewPassword } from './password-policy';
const TOKEN = 'a'.repeat(43);
const examples: [string, boolean][] = [
  ['Aa1!aaa', false],
  ['Aa1!aaaa', true],
  ['Abcdefg1', true],
  ['Aa1!' + 'a'.repeat(16), true],
  ['Aa1!' + 'a'.repeat(60), true],
  ['Aa1!' + 'a'.repeat(61), false],
  ['Пароль1!', false],
  ['Password1!', true],
  ['password1!', false],
  ['PASSWORD1!', false],
  ['Password!!', false],
  ['Password12', true],
  ['Password1€', true],
  ['Password1😀', true],
  ['Aa1! aaa', false],
  [' Aa1!aaa', false],
  ['Aa1!aaa ', false],
  ['Aa1!aa\t', false],
  ['Aa1!aa\n', false],
  ['Aa1!aa\u00a0', false],
  ['Aa1!aa\u2003', false],
  ['Aa1!aa\ufeff', false],
];
describe('one new-password policy for every credential-setting scenario', () => {
  it.each(examples)(
    'validates %p consistently in the function and all DTOs: %s',
    (password, expected) => {
      expect(validNewPassword(password)).toBe(expected);
      const register = plainToInstance(RegisterDto, {
        firstName: 'Имя',
        username: 'Имя_1',
        email: 'test@example.com',
        password,
      });
      const reset = plainToInstance(ResetPasswordDto, {
        token: TOKEN,
        password,
      });
      const change = plainToInstance(ChangePasswordDto, {
        currentPassword: 'legacy password',
        newPassword: password,
      });
      for (const dto of [register, reset, change])
        expect(validateSync(dto).length === 0).toBe(expected);
      expect(register.password).toBe(password);
      expect(reset.password).toBe(password);
      expect(change.newPassword).toBe(password);
    },
  );
  it('keeps legacy login and current passwords independent of the new requirements', () => {
    for (const password of ['x', 'old password with spaces', 'a'.repeat(128)]) {
      expect(
        validateSync(
          plainToInstance(LoginDto, { email: 'test@example.com', password }),
        ),
      ).toEqual([]);
      expect(
        validateSync(
          plainToInstance(ChangePasswordDto, {
            currentPassword: password,
            newPassword: 'ValidPassword1!',
          }),
        ),
      ).toEqual([]);
    }
  });
  it.each([null, undefined, 123, {}, []])(
    'rejects non-string input %p',
    (value) => expect(validNewPassword(value)).toBe(false),
  );
});
