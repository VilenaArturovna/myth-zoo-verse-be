import { ConflictException, Injectable } from '@nestjs/common';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from '../types';
import { percentageUnits } from '../entries/percentage-guard';
import { StatusEvent } from '../status/status-rules';
import { activeCalendarDays } from './analytics-calendar';
import {
  addStitches,
  decimalRatio,
  exactRate,
  normalizeStitches,
  percentageString,
  zeroStitches,
} from './exact-math';
import {
  Aggregate,
  AnalyticsProject,
  STITCH_FIELDS,
  StitchCounts,
  Tempo,
  Period,
  WindowAggregate,
} from './analytics.types';

const suffix = (key: string) => key[0].toUpperCase() + key.slice(1);
export function emptyAggregate(): Aggregate {
  return {
    ...zeroStitches(),
    entryCount: '0',
    percentageDelta: '0',
    recordedMinutes: '0',
    missingTimeEntries: '0',
    zeroTimeEntries: '0',
    timedEntryCount: '0',
    timedMinutes: '0',
    timedCrosses: '0',
    timedHalfCrosses: '0',
    timedPetits: '0',
    timedBeads: '0',
    timedBackstitch: '0',
    firstReportDate: null,
    lastReportDate: null,
  };
}
export function sumAggregates(rows: readonly Aggregate[]): Aggregate {
  const result = emptyAggregate();
  for (const row of rows) {
    for (const key of Object.keys(result).filter(
      (k) =>
        !['firstReportDate', 'lastReportDate', 'percentageDelta'].includes(k),
    ))
      result[key] = (BigInt(result[key]) + BigInt(row[key])).toString();
    result.percentageDelta = percentageString(
      percentageUnits(result.percentageDelta) +
        percentageUnits(row.percentageDelta),
    );
    if (
      row.firstReportDate &&
      (!result.firstReportDate || row.firstReportDate < result.firstReportDate)
    )
      result.firstReportDate = row.firstReportDate;
    if (
      row.lastReportDate &&
      (!result.lastReportDate || row.lastReportDate > result.lastReportDate)
    )
      result.lastReportDate = row.lastReportDate;
  }
  return result;
}
@Injectable()
export class EmbroideryProgressCalculator {
  time(aggregate: Aggregate, initialMinutes = 0) {
    return {
      recordedMinutes: (
        BigInt(initialMinutes) + BigInt(aggregate.recordedMinutes)
      ).toString(),
      initialMinutes: String(initialMinutes),
      diaryMinutes: aggregate.recordedMinutes,
      entriesWithoutTime: aggregate.missingTimeEntries,
      entriesWithZeroTime: aggregate.zeroTimeEntries,
      allEntriesHaveTime:
        BigInt(aggregate.entryCount) === 0n
          ? null
          : BigInt(aggregate.missingTimeEntries) === 0n,
    };
  }
  hourlySpeed(mode: Mode | 'mixed', aggregate: Aggregate) {
    if (mode === Mode.percentage)
      return { rate: null, reason: 'not_applicable' };
    if (
      BigInt(aggregate.timedEntryCount) === 0n ||
      BigInt(aggregate.timedMinutes) === 0n
    )
      return { rate: null, reason: 'insufficient_data' };
    const timed = Object.fromEntries(
      STITCH_FIELDS.map((key) => [key, aggregate[`timed${suffix(key)}`]]),
    ) as StitchCounts;
    return {
      rate: exactRate(
        normalizeStitches(timed) * 60n,
        BigInt(aggregate.timedMinutes),
      ),
      reason: null,
    };
  }
  progress(project: AnalyticsProject, aggregate: Aggregate) {
    const base = {
      trackingMode: project.trackingMethod,
      time: this.time(aggregate, project.initialMinutes),
      entryCount: aggregate.entryCount,
      hourlySpeed: this.hourlySpeed(project.trackingMethod, aggregate),
    };
    if (project.trackingMethod === Mode.percentage) {
      const units =
        percentageUnits(project.initialPercentage) +
        percentageUnits(aggregate.percentageDelta);
      if (units > 1000000n)
        throw new ConflictException('Процентные данные проекта превышают 100%');
      return {
        ...base,
        completedStitches: null,
        normalizedCompleted: null,
        plannedStitches: null,
        normalizedPlanned: null,
        percentage:
          project.status === Status.completed
            ? '100.0000'
            : percentageString(units),
        remainingNormalized: null,
        remainingPercentage: percentageString(1000000n - units),
      };
    }
    const initial = Object.fromEntries(
      STITCH_FIELDS.map((key) => [
        key,
        String(project[`initial${suffix(key)}`]),
      ]),
    ) as StitchCounts;
    const completedStitches = addStitches(initial, aggregate);
    const done = normalizeStitches(completedStitches);
    const plannedStitches = Object.fromEntries(
      STITCH_FIELDS.map((key) => [
        key,
        project[`total${suffix(key)}`] == null
          ? null
          : String(project[`total${suffix(key)}`]),
      ]),
    ) as Record<keyof StitchCounts, string | null>;
    const known = STITCH_FIELDS.every((key) => plannedStitches[key] !== null);
    const planned = known
      ? normalizeStitches(plannedStitches as StitchCounts)
      : null;
    return {
      ...base,
      completedStitches,
      normalizedCompleted: done.toString(),
      plannedStitches,
      normalizedPlanned: planned?.toString() ?? null,
      percentage:
        project.status === Status.completed
          ? '100.0000'
          : planned === null || planned === 0n
            ? null
            : decimalRatio((done < planned ? done : planned) * 100n, planned),
      remainingNormalized:
        planned === null
          ? null
          : (planned > done ? planned - done : 0n).toString(),
      remainingPercentage: null,
    };
  }
  summary(aggregate: Aggregate, mode: Mode | 'mixed') {
    return {
      hasEntries: BigInt(aggregate.entryCount) > 0n,
      entryCount: aggregate.entryCount,
      stitches:
        mode === Mode.percentage
          ? null
          : Object.fromEntries(
              STITCH_FIELDS.map((key) => [key, aggregate[key]]),
            ),
      normalizedStitches:
        mode === Mode.percentage
          ? null
          : normalizeStitches(aggregate).toString(),
      // Percentage points from different projects are not a combined readiness percentage.
      percentageDelta:
        mode === Mode.percentage
          ? percentageString(percentageUnits(aggregate.percentageDelta))
          : null,
      time: this.time(aggregate),
      hourlySpeed: this.hourlySpeed(mode, aggregate),
    };
  }
  projectTempo(
    project: AnalyticsProject,
    aggregate: Aggregate,
    events: readonly StatusEvent[],
    today: string,
  ): Tempo {
    const unit =
      project.trackingMethod === Mode.percentage
        ? 'percentagePoints'
        : 'normalizedStitches';
    const missing = (detail: string): Tempo => ({
      unit,
      period: null,
      dayCount: 0,
      dayBasis: 'active',
      volume: null,
      ratePerDay: null,
      reason: 'insufficient_data',
      detail,
    });
    if (!aggregate.firstReportDate || BigInt(aggregate.entryCount) === 0n)
      return missing('no_diary_entries');
    if (!project.startedAt) return missing('unknown_start_date');
    if (project.status === Status.completed && !project.completedAt)
      return missing('unknown_completion_date');
    const end =
      project.status === Status.completed ? project.completedAt : today;
    if (aggregate.firstReportDate > end)
      return missing('invalid_tracking_period');
    const period = { from: aggregate.firstReportDate, to: end };
    const activeDays = activeCalendarDays(project, events, period);
    if (!activeDays) return missing('no_active_days');
    const units =
      project.trackingMethod === Mode.percentage
        ? percentageUnits(aggregate.percentageDelta)
        : normalizeStitches(aggregate);
    const scale = project.trackingMethod === Mode.percentage ? 10000n : 1n;
    return {
      unit,
      period,
      dayCount: activeDays,
      dayBasis: 'active',
      volume: scale === 1n ? units.toString() : percentageString(units),
      ratePerDay: exactRate(units, BigInt(activeDays) * scale),
      reason: null,
      detail: null,
    };
  }
  userTempo(aggregate: WindowAggregate, period: Period): Tempo {
    if (!aggregate.hasHistory)
      return {
        unit: 'normalizedStitches',
        period,
        dayCount: 30,
        dayBasis: 'calendar',
        volume: null,
        ratePerDay: null,
        reason: 'insufficient_data',
        detail: 'no_quantitative_diary_history',
      };
    const volume = normalizeStitches(aggregate);
    return {
      unit: 'normalizedStitches',
      period,
      dayCount: 30,
      dayBasis: 'calendar',
      volume: volume.toString(),
      ratePerDay: exactRate(volume, 30n),
      reason: null,
      detail: null,
    };
  }
}
