import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateBy,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import {
  FIRST_NAME_PATTERN,
  USERNAME_PATTERN,
  normalizeFirstName,
  normalizeUsername,
} from '@modules/users/domain/profile-names';
import {
  normalizeEmail,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from '../domain/auth.security';
import {
  validNewPassword,
  PASSWORD_REQUIREMENTS,
  EXISTING_PASSWORD_MAX_LENGTH,
} from '../domain/password-policy';
const IsNewPassword = () =>
  ValidateBy({
    name: 'isNewPassword',
    validator: {
      validate: validNewPassword,
      defaultMessage: () => PASSWORD_REQUIREMENTS,
    },
  });

export class EmailDto {
  @ApiProperty({
    example: 'user@example.com',
    maxLength: 254,
    description: 'ASCII email; trim + lowercase, без изменения точек/суффиксов',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  )
  @IsString()
  @IsEmail({ allow_utf8_local_part: false })
  @MaxLength(254)
  @Matches(/^[\x21-\x7e]+$/)
  email: string;
}
export class RegisterDto extends EmailDto {
  @ApiProperty({ minLength: 1, maxLength: 50 })
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeFirstName(value) : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(FIRST_NAME_PATTERN)
  firstName: string;
  @ApiProperty({ minLength: 3, maxLength: 30 })
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeUsername(value) : value,
  )
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  @Matches(USERNAME_PATTERN)
  username: string;
  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
    description: PASSWORD_REQUIREMENTS,
  })
  @IsString()
  @IsNewPassword()
  password: string;
}
export class LoginDto extends EmailDto {
  @ApiProperty({ maxLength: 128 })
  @IsString()
  @Length(1, 128)
  password: string;
}
export class TokenDto {
  @ApiProperty({
    description: 'Одноразовый токен из fragment ссылки; погашается только POST',
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token: string;
}
export class ResetPasswordDto extends TokenDto {
  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
    description: PASSWORD_REQUIREMENTS,
  })
  @IsString()
  @IsNewPassword()
  password: string;
}
export class ChangePasswordDto {
  @ApiProperty({ maxLength: EXISTING_PASSWORD_MAX_LENGTH })
  @IsString()
  @Length(1, EXISTING_PASSWORD_MAX_LENGTH)
  currentPassword: string;
  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString()
  @IsNewPassword()
  newPassword: string;
}
export class MessageDto {
  @ApiProperty() message: string;
}
export class ProfileDto {
  @ApiProperty() id: string;
  @ApiProperty() firstName: string;
  @ApiProperty() username: string;
  @ApiProperty({ nullable: true }) email: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  emailVerifiedAt: string | null;
  @ApiProperty({ nullable: true }) avatarUrl: string | null;
  @ApiProperty() role: string;
  @ApiProperty() totalStitches: number;
  @ApiProperty() hasPassword: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt: string;
}
export class SessionDto {
  @ApiProperty() accessToken: string;
  @ApiProperty({ example: 900 }) expiresIn: number;
  @ApiProperty({ type: ProfileDto }) user: ProfileDto;
}
