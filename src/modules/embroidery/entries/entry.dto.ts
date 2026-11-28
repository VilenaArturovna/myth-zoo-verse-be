import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsTimeZone,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { EmbroideryTrackingMethod } from '../types';

const optional = () => ValidateIf((_object, value) => value !== undefined);
export class EntryTimeZoneDto {
  @ApiPropertyOptional({ default: 'UTC', example: 'Asia/Omsk' })
  @optional()
  @IsTimeZone()
  timeZone?: string;
}
export class EntryChangesDto extends EntryTimeZoneDto {
  @ApiPropertyOptional({ format: 'date' })
  @optional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  reportDate?: string;
  @ApiPropertyOptional({ minimum: 0 })
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  deltaCrosses?: number;
  @ApiPropertyOptional({ minimum: 0 })
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  deltaHalfCrosses?: number;
  @ApiPropertyOptional({ minimum: 0 })
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  deltaPetits?: number;
  @ApiPropertyOptional({ minimum: 0 })
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  deltaBeads?: number;
  @ApiPropertyOptional({ minimum: 0 })
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  deltaBackstitch?: number;
  @ApiPropertyOptional({
    type: String,
    example: '0.1250',
    description:
      'Exact decimal percentage points, up to four fractional digits',
  })
  @optional()
  @IsString()
  @Matches(/^\d{1,5}(\.\d{1,4})?$/)
  deltaPercentage?: string;
  @ApiPropertyOptional({ nullable: true, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  minutes?: number | null;
}
export class CreateEmbroideryEntryDto extends EntryChangesDto {}
export class PatchEmbroideryEntryDto extends EntryChangesDto {}
export class EntryListDto {
  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
  @ApiPropertyOptional({ default: 24 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 24;
}
export interface EntryRow {
  id: string;
  reportDate: string;
  deltaCrosses: number;
  deltaHalfCrosses: number;
  deltaPetits: number;
  deltaBeads: number;
  deltaBackstitch: number;
  deltaPercentage: string;
  minutes: number | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}
// An entry is always an owner response. Expose only the fields of its project's tracking mode.
export class EmbroideryEntryDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'date' }) reportDate: string;
  @ApiProperty({ nullable: true }) minutes: number | null;
  @ApiProperty({ format: 'date-time' }) createdAt: string;
  @ApiProperty({ format: 'date-time' }) updatedAt: string;
  @ApiPropertyOptional() deltaCrosses?: number;
  @ApiPropertyOptional() deltaHalfCrosses?: number;
  @ApiPropertyOptional() deltaPetits?: number;
  @ApiPropertyOptional() deltaBeads?: number;
  @ApiPropertyOptional() deltaBackstitch?: number;
  @ApiPropertyOptional({ type: String }) deltaPercentage?: string;
  constructor(row: EntryRow, mode: EmbroideryTrackingMethod) {
    this.id = row.id;
    this.reportDate = row.reportDate;
    this.minutes = row.minutes;
    this.createdAt = new Date(row.createdAt).toISOString();
    this.updatedAt = new Date(row.updatedAt).toISOString();
    if (mode === EmbroideryTrackingMethod.percentage)
      this.deltaPercentage = row.deltaPercentage;
    else {
      this.deltaCrosses = row.deltaCrosses;
      this.deltaHalfCrosses = row.deltaHalfCrosses;
      this.deltaPetits = row.deltaPetits;
      this.deltaBeads = row.deltaBeads;
      this.deltaBackstitch = row.deltaBackstitch;
    }
  }
}
