import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals,
  IsDateString,
  IsEnum,
  IsString,
  IsTimeZone,
  Matches,
  ValidateIf,
} from 'class-validator';
import { EmbroideryProjectStatus } from '../types';

export class StatusDateDto {
  @ApiPropertyOptional({
    format: 'date',
    description: 'Calendar date in the supplied timezone; defaults to today',
  })
  @ValidateIf(
    (object, value) =>
      object instanceof CorrectStatusEventDto || value !== undefined,
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  effectiveDate?: string;
  @ApiPropertyOptional({ default: 'UTC', example: 'Asia/Omsk' })
  @ValidateIf((_o, value) => value !== undefined)
  @IsString()
  @IsTimeZone()
  timeZone?: string;
}
export class TransitionStatusDto extends StatusDateDto {
  @ApiProperty({ enum: EmbroideryProjectStatus })
  @IsEnum(EmbroideryProjectStatus)
  status: EmbroideryProjectStatus;
  @Equals(undefined) eventId?: never;
  @Equals(undefined) sequence?: never;
}
export class CompleteProjectDto extends StatusDateDto {
  @Equals(undefined) status?: never;
}
export class CorrectStatusEventDto extends StatusDateDto {
  @ApiProperty({ format: 'date' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  effectiveDate: string;
  @Equals(undefined) status?: never;
  @Equals(undefined) previousStatus?: never;
  @Equals(undefined) newStatus?: never;
  @Equals(undefined) sequence?: never;
  @Equals(undefined) projectId?: never;
  @Equals(undefined) effectiveAt?: never;
}
