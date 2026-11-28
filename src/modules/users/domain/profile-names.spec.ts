import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  checkFirstName,
  checkUsername,
  fallbackUsername,
} from './profile-names';
import { UpdateProfileDto } from '../profile/update-profile.dto';
import { UserEntity } from './entities/user.entity';
import { UserResponseDto } from '../dtos/user.response.dto';
import { UserOrmMapper } from '../database/mappers/user.orm-mapper';
import { publicProfile } from '@modules/auth/domain/auth.security';
describe('Shared user name rules and compatibility', () => {
  it.each([
    'Вилена_арт',
    'vilena_arturovna',
    'Вышивальщица-25',
    'Софія',
    'François',
  ])('accepts username %s in DTO and domain', (username) => {
    expect(checkUsername(username)).toBe(username);
    expect(
      validateSync(plainToInstance(UpdateProfileDto, { username })),
    ).toEqual([]);
  });
  it.each([
    'ab',
    'a'.repeat(31),
    'bad nick',
    ' name',
    'name ',
    'user@name',
    '😀abc',
    '你好abc',
    'e\u0483ab',
  ])('rejects invalid username %s', (username) => {
    expect(() => checkUsername(username)).toThrow();
    expect(
      validateSync(plainToInstance(UpdateProfileDto, { username })).length,
    ).toBeGreaterThan(0);
  });
  it.each(['  Анна-Мария  ', 'Élodie', 'Софія', 'A', 'А'.repeat(50)])(
    'trims and accepts firstName %s',
    (firstName) => {
      expect(checkFirstName(firstName)).toBe(firstName.trim());
      expect(
        validateSync(plainToInstance(UpdateProfileDto, { firstName })),
      ).toEqual([]);
    },
  );
  it.each(['', '   ', '---', 'А'.repeat(51), 'Name123', 'name_', '😀'])(
    'rejects invalid firstName %s',
    (firstName) => {
      expect(() => checkFirstName(firstName)).toThrow();
      expect(
        validateSync(plainToInstance(UpdateProfileDto, { firstName })).length,
      ).toBeGreaterThan(0);
    },
  );
  it.each(['firstName', 'username'])(
    'rejects explicit null for %s',
    (field) => {
      expect(
        validateSync(plainToInstance(UpdateProfileDto, { [field]: null }))
          .length,
      ).toBeGreaterThan(0);
    },
  );
  it('uses the same NFC normalization in DTO and creation', () => {
    const dto = plainToInstance(UpdateProfileDto, {
      firstName: ' E\u0301lodie ',
      username: 'E\u0301lodie',
    });
    const user = UserEntity.create({
      firstName: dto.firstName,
      username: 'E\u0301lodie',
    });
    expect(user.getCopiedProps().firstName).toBe('Élodie');
    expect(user.getCopiedProps().username).toBe(dto.username);
  });
  it.each([
    { email: 'a@example.org', passwordHash: 'secret' },
    { tgId: '123456789' },
    { tgId: '123', username: 'invalid space' },
  ])(
    'creates legacy accounts with mandatory safe fallback names (%o)',
    (input) => {
      const p = UserEntity.create(input).getCopiedProps();
      expect(p.firstName).toBe('Пользователь');
      expect(p.username).toMatch(/^Пользователь\d{4,9}$/);
      expect(checkUsername(p.username)).toBe(p.username);
      expect(p).not.toHaveProperty('crystals');
    },
  );
  it('keeps valid supplied names and retains unrelated state during partial changes', () => {
    const user = UserEntity.create({
      firstName: 'Вилена',
      username: 'Вилена_арт',
      email: 'private@example.org',
      passwordHash: 'secret',
    });
    user.addStitches(137);
    const before = user.getCopiedProps();
    user.update({ firstName: ' Анна ' });
    const after = user.getCopiedProps();
    expect(after.username).toBe(before.username);
    expect(after.firstName).toBe('Анна');
    expect(after.totalStitches).toBe(137);
    expect(after.passwordHash).toBe('secret');
  });
  it('omits the retired currency and private storage keys from all profile projections', () => {
    const entity = UserEntity.create({ username: 'valid_user' });
    const row = new UserOrmMapper().toOrmEntity(entity);
    expect(row).not.toHaveProperty('crystals');
    expect(row).not.toHaveProperty('photoUrl');
    const restored = new UserOrmMapper().toDomainEntity(row);
    expect(new UserResponseDto(restored)).not.toHaveProperty('crystals');
    expect(
      publicProfile({
        ...row,
        crystals: 100,
        avatarKey: 'private',
        passwordHash: 'secret',
      }),
    ).not.toHaveProperty('crystals');
    expect(publicProfile(row)).not.toHaveProperty('avatarKey');
    expect(publicProfile(row)).not.toHaveProperty('passwordHash');
    expect(publicProfile(row).avatarUrl).toBeNull();
  });
});
