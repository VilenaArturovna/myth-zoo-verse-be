import { Injectable } from '@nestjs/common';
import { calendarToday } from '../status/calendar';
import { EmbroideryAnalyticsRepository } from './analytics.repository';
import {
  EmbroideryProgressCalculator,
  sumAggregates,
} from './progress.calculator';
import { recent30Days, resolvePeriod } from './analytics-calendar';
import {
  AnalyticsTimeZoneDto,
  ProgressResponseDto,
  StatisticsRequestDto,
  StatisticsResponseDto,
} from './analytics.dto';

@Injectable()
export class EmbroideryStatisticsService {
  constructor(
    private readonly repository: EmbroideryAnalyticsRepository,
    private readonly calculator: EmbroideryProgressCalculator,
  ) {}
  async progress(
    userId: string,
    projectId: string,
    input: AnalyticsTimeZoneDto,
  ): Promise<ProgressResponseDto> {
    const asOf = calendarToday(input.timeZone);
    return this.repository.readSnapshot(async (trx) => {
      const project = await this.repository.ownProject(trx, userId, projectId);
      const totals = await this.repository.projectTotals(
        trx,
        userId,
        projectId,
      );
      return {
        asOf,
        timeZone: input.timeZone ?? 'UTC',
        progress: this.calculator.progress(project, totals),
      };
    });
  }
  async project(
    userId: string,
    projectId: string,
    input: StatisticsRequestDto,
  ): Promise<StatisticsResponseDto> {
    const period = resolvePeriod(input);
    return this.repository.readSnapshot(async (trx) => {
      const project = await this.repository.ownProject(trx, userId, projectId);
      const rows = await this.repository.periodTotals(
        trx,
        userId,
        period,
        period.groupBy,
        projectId,
      );
      return {
        period,
        summary: this.calculator.summary(
          sumAggregates(rows),
          project.trackingMethod,
        ),
        buckets: rows.map((row) => ({
          periodStart: row.periodStart,
          ...this.calculator.summary(row, project.trackingMethod),
        })),
      };
    });
  }
  async my(
    userId: string,
    input: StatisticsRequestDto,
  ): Promise<StatisticsResponseDto> {
    const period = resolvePeriod(input);
    const window = recent30Days(period.asOf);
    return this.repository.readSnapshot(async (trx) => {
      const rows = await this.repository.periodTotals(
        trx,
        userId,
        period,
        period.groupBy,
      );
      const recent = await this.repository.userWindow(trx, userId, window);
      return {
        period,
        summary: this.calculator.summary(sumAggregates(rows), 'mixed'),
        buckets: rows.map((row) => ({
          periodStart: row.periodStart,
          ...this.calculator.summary(row, 'mixed'),
        })),
        tempo30: this.calculator.userTempo(recent, window),
      };
    });
  }
}
