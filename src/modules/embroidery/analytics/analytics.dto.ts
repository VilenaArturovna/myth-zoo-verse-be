import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsTimeZone,
  Matches,
  ValidateIf,
} from 'class-validator';
import { EmbroideryProgressCalculator } from './progress.calculator';
import { Tempo } from './analytics.types';

const optional = () => ValidateIf((_object, value) => value !== undefined);
export class AnalyticsTimeZoneDto {
  @ApiPropertyOptional({ default: 'UTC', example: 'Asia/Omsk' })
  @optional()
  @IsTimeZone()
  timeZone?: string;
}
export enum StatisticsPeriod {
  day = 'day',
  week = 'week',
  month = 'month',
  range = 'range',
}
export enum StatisticsGrouping {
  day = 'day',
  week = 'week',
  month = 'month',
}
export class StatisticsRequestDto extends AnalyticsTimeZoneDto {
  @ApiPropertyOptional({
    enum: StatisticsPeriod,
    default: StatisticsPeriod.month,
  })
  @IsEnum(StatisticsPeriod)
  period = StatisticsPeriod.month;
  @ApiPropertyOptional({
    format: 'date',
    description: 'Anchor for the calendar day/week/month; defaults to today',
  })
  @optional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  date?: string;
  @ApiPropertyOptional({ format: 'date' })
  @optional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  from?: string;
  @ApiPropertyOptional({ format: 'date' })
  @optional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  to?: string;
  @ApiPropertyOptional({ enum: StatisticsGrouping })
  @optional()
  @IsEnum(StatisticsGrouping)
  groupBy?: StatisticsGrouping;
}
export class ProgressResponseDto {
  @ApiProperty({ format: 'date' }) asOf: string;
  @ApiProperty() timeZone: string;
  @ApiProperty({
    type: Object,
    description:
      'Exact integer counts/minutes and decimal percentages are strings; missing values are null',
  })
  progress: ReturnType<EmbroideryProgressCalculator['progress']>;
}
export class StatisticsResponseDto {
  @ApiProperty({ type: Object }) period: {
    from: string;
    to: string;
    groupBy: string;
    timeZone: string;
    asOf: string;
  };
  @ApiProperty({ type: Object }) summary: ReturnType<
    EmbroideryProgressCalculator['summary']
  >;
  @ApiProperty({
    type: [Object],
    description:
      'Only periods containing diary entries. Weekly buckets start on Monday; initial progress is excluded',
  })
  buckets: Array<
    ReturnType<EmbroideryProgressCalculator['summary']> & {
      periodStart: string;
    }
  >;
  @ApiPropertyOptional({ type: Object }) tempo30?: Tempo;
}
export interface ForecastEstimate {
  date: string | null;
  days: string | null;
  approximate: true;
  remaining: string | null;
  tempo: Tempo | null;
  reason:
    | 'insufficient_data'
    | 'zero_rate'
    | 'completed'
    | 'not_in_progress'
    | 'not_applicable'
    | 'out_of_range'
    | null;
  detail: string | null;
}
export class ForecastResponseDto {
  @ApiProperty({ format: 'date' }) asOf: string;
  @ApiProperty() timeZone: string;
  @ApiProperty({ type: Object }) project: ForecastEstimate;
  @ApiProperty({ type: Object }) user: ForecastEstimate;
}
