import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsEnum,
  IsUUID,
  IsInt,
  Min,
  Max,
  MaxLength,
  MinLength,
  Matches,
  IsBoolean,
  IsDateString,
  IsTimeZone,
  ValidateIf,
  IsOptional,
  Equals,
} from 'class-validator';
import {
  EmbroideryProjectStatus,
  EmbroideryTrackingMethod,
  EmbroideryVisibility,
  EmbroideryPatternType,
} from './types';

const optional = () => ValidateIf((_o, v) => v !== undefined);
const trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
// Exact decimal strings match PostgreSQL NUMERIC(9,4); no float conversion.
const DECIMAL = /^\d{1,5}(\.\d{1,4})?$/;
export class ProjectChangesDto {
  @ApiPropertyOptional({ default: 'UTC', example: 'Asia/Omsk' })
  @optional()
  @IsTimeZone()
  timeZone?: string;

  @ApiPropertyOptional()
  @ValidateIf(
    (object, value) =>
      object instanceof CreateEmbroideryProjectDto || value !== undefined,
  )
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  designerId?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  article?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  technique?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fabricType?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fabricColor?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  threadManufacturer?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  notes?: string | null;
  @ApiPropertyOptional()
  @optional()
  @IsEnum(EmbroideryTrackingMethod)
  trackingMode?: EmbroideryTrackingMethod;
  @ApiPropertyOptional()
  @optional()
  @IsEnum(EmbroideryVisibility)
  visibility?: EmbroideryVisibility;
  @ApiPropertyOptional()
  @IsOptional()
  @IsEnum(EmbroideryPatternType)
  patternType?: EmbroideryPatternType | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  chartWidth?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  chartHeight?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  colorCount?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  totalCrosses?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  totalHalfCrosses?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  totalPetits?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  totalBeads?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  totalBackstitch?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DECIMAL)
  finishedWidthCm?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DECIMAL)
  finishedHeightCm?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DECIMAL)
  fabricCount?: string | null;
  @ApiPropertyOptional()
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  initialCrosses?: number;
  @ApiPropertyOptional()
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  initialHalfCrosses?: number;
  @ApiPropertyOptional()
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  initialPetits?: number;
  @ApiPropertyOptional()
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  initialBeads?: number;
  @ApiPropertyOptional()
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  initialBackstitch?: number;
  @ApiPropertyOptional()
  @optional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  initialMinutes?: number;
  @ApiPropertyOptional()
  @optional()
  @IsString()
  @Matches(/^(?:100(?:\.0{1,4})?|\d{1,2}(?:\.\d{1,4})?)$/)
  initialPercentage?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/)
  completedAt?: string | null;
  @ApiPropertyOptional()
  @optional()
  @IsBoolean()
  isPinned?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  pinnedPosition?: number | null;
}
export class CreateEmbroideryProjectDto extends ProjectChangesDto {
  @ApiProperty()
  title: string;
  @ApiPropertyOptional({
    enum: EmbroideryTrackingMethod,
    default: EmbroideryTrackingMethod.stitches,
    description: 'Progress tracking mode',
  })
  trackingMode?: EmbroideryTrackingMethod = EmbroideryTrackingMethod.stitches;

  @ApiPropertyOptional({
    enum: EmbroideryProjectStatus,
    default: EmbroideryProjectStatus.planned,
  })
  @optional()
  @IsEnum(EmbroideryProjectStatus)
  status?: EmbroideryProjectStatus;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  startedAt?: string | null;
}
export class PatchEmbroideryProjectDto extends ProjectChangesDto {
  // Global whitelist must not silently accept and discard a requested status transition.
  @Equals(undefined, {
    message: 'Use the separate status transition API when available',
  })
  status?: never;
  @Equals(undefined, {
    message: 'Start-date changes require status-history validation',
  })
  startedAt?: never;
}
export enum EmbroiderySort {
  createdAt = 'createdAt',
  updatedAt = 'updatedAt',
  title = 'title',
  lastActivity = 'lastActivity',
  completedAt = 'completedAt',
}
export class EmbroideryListDto {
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
  @ApiPropertyOptional()
  @optional()
  @IsEnum(EmbroideryProjectStatus)
  status?: EmbroideryProjectStatus;
  @ApiPropertyOptional()
  @optional()
  @IsUUID()
  designerId?: string;
  @ApiPropertyOptional()
  @optional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  q?: string;
  @ApiPropertyOptional()
  @optional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;
  @ApiPropertyOptional()
  @optional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  article?: string;
  @ApiPropertyOptional()
  @optional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  technique?: string;
  @ApiPropertyOptional()
  @optional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fabricType?: string;
  @ApiPropertyOptional()
  @optional()
  @IsString()
  @Matches(DECIMAL)
  fabricCount?: string;
  @ApiPropertyOptional()
  @optional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  onlyStitched?: boolean;
  @ApiPropertyOptional()
  @optional()
  @IsEnum(EmbroiderySort)
  sort?: EmbroiderySort;
  @ApiPropertyOptional()
  @optional()
  @Matches(/^(asc|desc)$/)
  direction?: 'asc' | 'desc';
}
export class DesignerListDto {
  @ApiPropertyOptional()
  @optional()
  @trim()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  q?: string;
  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
}
export class CreateEmbroideryDesignerDto {
  @ApiPropertyOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value.normalize('NFC').trim().replace(/\s+/g, ' ')
      : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name: string;
}

export class EmbroideryProjectSummaryDto {
  @ApiProperty({
    type: Object,
    description: 'All five statuses; includes zero counts and excludes trash',
  })
  counts: Record<EmbroideryProjectStatus, number>;
  @ApiProperty({
    type: Object,
    description: 'Free limits by status; null means unlimited',
  })
  freeLimits: Record<EmbroideryProjectStatus, number | null>;
  @ApiProperty()
  hasPremium: boolean;
}
