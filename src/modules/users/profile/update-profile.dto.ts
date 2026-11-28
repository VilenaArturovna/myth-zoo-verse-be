import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  FIRST_NAME_PATTERN,
  USERNAME_PATTERN,
  normalizeFirstName,
  normalizeUsername,
} from '../domain/profile-names';
export class UpdateProfileDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 50 })
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeFirstName(value) : value,
  )
  @ValidateIf((_o, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(FIRST_NAME_PATTERN)
  firstName?: string;
  @ApiPropertyOptional({ minLength: 3, maxLength: 30 })
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeUsername(value) : value,
  )
  @ValidateIf((_o, value) => value !== undefined)
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  @Matches(USERNAME_PATTERN)
  username?: string;
}
