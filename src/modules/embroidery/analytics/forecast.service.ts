import { Injectable } from '@nestjs/common';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from '../types';
import { EmbroideryStatusRepository } from '../status/status.repository';
import { calendarToday } from '../status/calendar';
import { percentageUnits } from '../entries/percentage-guard';
import { EmbroideryAnalyticsRepository } from './analytics.repository';
import { EmbroideryProgressCalculator } from './progress.calculator';
import {
  AnalyticsTimeZoneDto,
  ForecastEstimate,
  ForecastResponseDto,
} from './analytics.dto';
import { Tempo } from './analytics.types';
import { ceilDivide } from './exact-math';
import { addCalendarDays, dayIndex, recent30Days } from './analytics-calendar';

export function absentForecast(
  reason: ForecastEstimate['reason'],
  detail: string | null = null,
  tempo: Tempo | null = null,
  remaining: string | null = null,
): ForecastEstimate {
  return {
    date: null,
    days: null,
    approximate: true,
    remaining,
    tempo,
    reason,
    detail,
  };
}
export function estimate(
  today: string,
  remaining: string | null,
  tempo: Tempo,
): ForecastEstimate {
  if (remaining === null)
    return absentForecast('insufficient_data', 'unknown_plan', tempo);
  if (tempo.ratePerDay === null)
    return absentForecast('insufficient_data', tempo.detail, tempo, remaining);
  const rate = tempo.ratePerDay;
  if (BigInt(rate.numerator) === 0n)
    return absentForecast('zero_rate', null, tempo, remaining);
  const percentage = tempo.unit === 'percentagePoints';
  const units = percentage ? percentageUnits(remaining) : BigInt(remaining);
  const scale = percentage ? 10000n : 1n;
  const days = ceilDivide(
    units * BigInt(rate.denominator),
    scale * BigInt(rate.numerator),
  );
  if (days > BigInt(dayIndex('9999-12-31') - dayIndex(today)))
    return {
      ...absentForecast('out_of_range', null, tempo, remaining),
      days: days.toString(),
    };
  return {
    date: addCalendarDays(today, Number(days)),
    days: days.toString(),
    approximate: true,
    remaining,
    tempo,
    reason: null,
    detail: null,
  };
}
@Injectable()
export class EmbroideryForecastService {
  constructor(
    private readonly repository: EmbroideryAnalyticsRepository,
    private readonly calculator: EmbroideryProgressCalculator,
    private readonly history: EmbroideryStatusRepository,
  ) {}
  async project(
    userId: string,
    projectId: string,
    input: AnalyticsTimeZoneDto,
  ): Promise<ForecastResponseDto> {
    const asOf = calendarToday(input.timeZone);
    return this.repository.readSnapshot(async (trx) => {
      const project = await this.repository.ownProject(trx, userId, projectId);
      const base = { asOf, timeZone: input.timeZone ?? 'UTC' };
      if (project.status !== Status.inProgress) {
        const reason =
          project.status === Status.completed ? 'completed' : 'not_in_progress';
        return {
          ...base,
          project: absentForecast(reason),
          user: absentForecast(
            project.trackingMethod === Mode.percentage
              ? 'not_applicable'
              : reason,
          ),
        };
      }
      const totals = await this.repository.projectTotals(
        trx,
        userId,
        projectId,
      );
      const events = await this.history.events(trx, projectId);
      const progress = this.calculator.progress(project, totals);
      const projectTempo = this.calculator.projectTempo(
        project,
        totals,
        events,
        asOf,
      );
      const remaining =
        project.trackingMethod === Mode.percentage
          ? progress.remainingPercentage
          : progress.remainingNormalized;
      const own = estimate(asOf, remaining, projectTempo);
      if (project.trackingMethod === Mode.percentage)
        return {
          ...base,
          project: own,
          user: absentForecast('not_applicable'),
        };
      const period = recent30Days(asOf);
      const window = await this.repository.userWindow(trx, userId, period);
      return {
        ...base,
        project: own,
        user: estimate(
          asOf,
          remaining,
          this.calculator.userTempo(window, period),
        ),
      };
    });
  }
}
