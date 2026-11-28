import { ConflictException } from '@nestjs/common';
import {
  EmbroideryProgressCalculator,
  emptyAggregate,
  sumAggregates,
} from './progress.calculator';
import {
  normalizeStitches,
  zeroStitches,
  exactRate,
  addStitches,
} from './exact-math';
import {
  AnalyticsProject,
  Aggregate,
  WindowAggregate,
} from './analytics.types';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from '../types';
import {
  resolvePeriod,
  recent30Days,
  activeCalendarDays,
} from './analytics-calendar';
import { estimate } from './forecast.service';
import { StatusEvent } from '../status/status-rules';

const calculator = new EmbroideryProgressCalculator();
function project(patch: Partial<AnalyticsProject> = {}): AnalyticsProject {
  return {
    id: 'project',
    status: Status.inProgress,
    trackingMethod: Mode.stitches,
    startedAt: '2026-11-01',
    completedAt: null,
    initialCrosses: 0,
    initialHalfCrosses: 0,
    initialPetits: 0,
    initialBeads: 0,
    initialBackstitch: 0,
    totalCrosses: 100,
    totalHalfCrosses: 0,
    totalPetits: 0,
    totalBeads: 0,
    totalBackstitch: 0,
    initialMinutes: 0,
    initialPercentage: '0.0000',
    ...patch,
  };
}
const aggregate = (patch: Partial<Aggregate> = {}): Aggregate => ({
  ...emptyAggregate(),
  ...patch,
});
const event = (
  sequence: number,
  previousStatus: Status | null,
  newStatus: Status,
  effectiveDate: string,
): StatusEvent => ({
  projectId: 'project',
  sequence,
  previousStatus,
  newStatus,
  effectiveDate,
});
const start = event(0, null, Status.inProgress, '2026-11-01');

describe('Exact embroidery progress, speed and calendar calculations', () => {
  beforeEach(() =>
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T20:00:00Z')),
  );
  afterEach(() => jest.useRealTimers());
  it.each([
    ['crosses', '3', '3'],
    ['halfCrosses', '1', '1'],
    ['halfCrosses', '2', '1'],
    ['backstitch', '2', '1'],
    ['petits', '3', '2'],
    ['beads', '3', '2'],
  ])('normalizes %s=%s to %s using exact sixths', (kind, amount, expected) => {
    expect(
      normalizeStitches({ ...zeroStitches(), [kind]: amount }).toString(),
    ).toBe(expected);
  });
  it('normalizes a combination of all five kinds once and handles integers beyond JS safe precision', () => {
    expect(
      normalizeStitches({
        crosses: '1',
        halfCrosses: '1',
        backstitch: '1',
        petits: '1',
        beads: '2',
      }),
    ).toBe(4n);
    expect(
      normalizeStitches({ ...zeroStitches(), crosses: '9007199254740993' }),
    ).toBe(9007199254740993n);
    expect(
      normalizeStitches({ ...zeroStitches(), halfCrosses: '9007199254740993' }),
    ).toBe(4503599627370497n);
  });
  it('sums raw records and initial counts BEFORE normalization rather than summing their rounded results', () => {
    const a = aggregate({ halfCrosses: '1', entryCount: '1' }),
      b = aggregate({ halfCrosses: '1', entryCount: '1' });
    expect(
      calculator.summary(sumAggregates([a, b]), Mode.stitches)
        .normalizedStitches,
    ).toBe('1');
    expect(calculator.summary(a, Mode.stitches).normalizedStitches).toBe('1');
    expect(calculator.summary(b, Mode.stitches).normalizedStitches).toBe('1');
    const result = calculator.progress(project({ initialHalfCrosses: 1 }), a);
    expect(result.completedStitches.halfCrosses).toBe('2');
    expect(result.normalizedCompleted).toBe('1');
  });
  it('includes initial progress in the current total, but does not attribute it to period statistics', () => {
    const totals = aggregate({ crosses: '30', entryCount: '2' });
    expect(
      calculator.progress(project({ initialCrosses: 20 }), totals),
    ).toMatchObject({
      normalizedCompleted: '50',
      normalizedPlanned: '100',
      percentage: '50.0000',
      remainingNormalized: '50',
    });
    expect(calculator.summary(totals, Mode.stitches).normalizedStitches).toBe(
      '30',
    );
  });
  it('preserves unknown plan kinds and never derives their values from chart dimensions', () => {
    const p = {
      ...project({ totalBeads: null }),
      chartWidth: 100,
      chartHeight: 100,
    };
    expect(calculator.progress(p, aggregate({ crosses: '1' }))).toMatchObject({
      normalizedCompleted: '1',
      normalizedPlanned: null,
      percentage: null,
      remainingNormalized: null,
      plannedStitches: { beads: null },
    });
  });
  it('handles a known zero plan without division and preserves counted overruns without a negative remainder', () => {
    expect(
      calculator.progress(project({ totalCrosses: 0 }), aggregate()),
    ).toMatchObject({
      normalizedPlanned: '0',
      percentage: null,
      remainingNormalized: '0',
    });
    expect(
      calculator.progress(project(), aggregate({ crosses: '150' })),
    ).toMatchObject({
      normalizedCompleted: '150',
      percentage: '100.0000',
      remainingNormalized: '0',
    });
  });
  it('displays 100% for completion without changing actual counts or inventing a closing report', () => {
    const totals = aggregate({ crosses: '10', entryCount: '1' }),
      copy = { ...totals };
    expect(
      calculator.progress(
        project({ status: Status.completed, completedAt: null }),
        totals,
      ),
    ).toMatchObject({
      normalizedCompleted: '10',
      percentage: '100.0000',
      entryCount: '1',
    });
    expect(totals).toEqual(copy);
  });
  it('adds percentage points exactly and never computes normalized crosses for percentage projects', () => {
    const p = project({
      trackingMethod: Mode.percentage,
      initialPercentage: '99.7000',
    });
    expect(
      calculator.progress(p, aggregate({ percentageDelta: '0.3000' })),
    ).toMatchObject({
      percentage: '100.0000',
      remainingPercentage: '0.0000',
      normalizedCompleted: null,
      normalizedPlanned: null,
    });
    expect(
      calculator.progress(
        { ...p, status: Status.completed, initialPercentage: '20.0000' },
        aggregate(),
      ),
    ).toMatchObject({ percentage: '100.0000', normalizedCompleted: null });
    expect(() =>
      calculator.progress(p, aggregate({ percentageDelta: '0.3001' })),
    ).toThrow(ConflictException);
  });
  it('adds recorded minutes and initial time while preserving missing-time and explicit-zero information', () => {
    const result = calculator.progress(
      project({ initialMinutes: 90 }),
      aggregate({
        recordedMinutes: '30',
        entryCount: '3',
        missingTimeEntries: '1',
        zeroTimeEntries: '1',
      }),
    );
    expect(result.time).toEqual({
      recordedMinutes: '120',
      initialMinutes: '90',
      diaryMinutes: '30',
      entriesWithoutTime: '1',
      entriesWithZeroTime: '1',
      allEntriesHaveTime: false,
    });
    expect(calculator.time(aggregate()).allEntriesHaveTime).toBeNull();
    expect(
      calculator.time(aggregate({ entryCount: '1', zeroTimeEntries: '1' }))
        .allEntriesHaveTime,
    ).toBe(true);
  });
  it('computes hourly speed from summed eligible raw counts only, excluding initial progress, missing time and zero-minute records', () => {
    const totals = aggregate({
      crosses: '10000',
      halfCrosses: '2',
      entryCount: '4',
      recordedMinutes: '120',
      missingTimeEntries: '1',
      zeroTimeEntries: '1',
      timedEntryCount: '2',
      timedMinutes: '120',
      timedHalfCrosses: '2',
    });
    const speed = calculator.progress(
      project({ initialCrosses: 9999, initialMinutes: 1000 }),
      totals,
    ).hourlySpeed;
    expect(speed.rate.value).toBe('0.500000000000');
    expect(speed.rate).toMatchObject({ numerator: '60', denominator: '120' });
    expect(calculator.hourlySpeed(Mode.stitches, aggregate()).rate).toBeNull();
    expect(
      calculator.hourlySpeed(
        Mode.stitches,
        aggregate({ entryCount: '1', zeroTimeEntries: '1' }),
      ).rate,
    ).toBeNull();
    expect(calculator.hourlySpeed(Mode.percentage, totals).rate).toBeNull();
    expect(
      calculator.hourlySpeed(
        Mode.stitches,
        aggregate({ timedEntryCount: '1', timedMinutes: '30' }),
      ).rate.value,
    ).toBe('0.000000000000');
  });
  it('uses calendar days from the first diary date, not report count or unknown time before tracking', () => {
    const p = project({ startedAt: '2020-01-01', initialCrosses: 10000 });
    const totals = aggregate({
      crosses: '30',
      entryCount: '20',
      firstReportDate: '2026-11-26',
      lastReportDate: '2026-11-28',
    });
    const tempo = calculator.projectTempo(
      p,
      totals,
      [event(0, null, Status.inProgress, '2020-01-01')],
      '2026-11-28',
    );
    expect(tempo).toMatchObject({
      period: { from: '2026-11-26', to: '2026-11-28' },
      dayCount: 3,
      volume: '30',
      ratePerDay: { value: '10.000000000000' },
    });
  });
  it('excludes full pauses/abandonment, counts boundary days, and counts multiple same-day transitions once', () => {
    const events = [
      start,
      event(1, Status.inProgress, Status.paused, '2026-11-04'),
      event(2, Status.paused, Status.inProgress, '2026-11-07'),
      event(3, Status.inProgress, Status.abandoned, '2026-11-09'),
      event(4, Status.abandoned, Status.inProgress, '2026-11-12'),
      event(5, Status.inProgress, Status.paused, '2026-11-13'),
      event(6, Status.paused, Status.inProgress, '2026-11-13'),
    ];
    const totals = aggregate({
      crosses: '90',
      entryCount: '4',
      firstReportDate: '2026-11-02',
      lastReportDate: '2026-11-14',
    });
    expect(
      activeCalendarDays(project(), events, {
        from: '2026-11-02',
        to: '2026-11-14',
      }),
    ).toBe(9);
    expect(
      calculator.projectTempo(project(), totals, events, '2026-11-14')
        .ratePerDay.value,
    ).toBe('10.000000000000');
    const corrected = events.map((e) =>
      e.sequence === 2 ? { ...e, effectiveDate: '2026-11-08' } : e,
    );
    expect(
      activeCalendarDays(project(), corrected, {
        from: '2026-11-02',
        to: '2026-11-14',
      }),
    ).toBe(8);
  });
  it('ends completed-project tempo at its exact completion date and reports insufficiency for missing dates/history', () => {
    const totals = aggregate({
      crosses: '10',
      entryCount: '1',
      firstReportDate: '2026-11-10',
      lastReportDate: '2026-11-10',
    });
    expect(
      calculator.projectTempo(
        project({ status: Status.completed, completedAt: '2026-11-10' }),
        totals,
        [start, event(1, Status.inProgress, Status.completed, '2026-11-10')],
        '2026-11-28',
      ),
    ).toMatchObject({ dayCount: 1, volume: '10' });
    expect(
      calculator.projectTempo(
        project({ status: Status.completed }),
        totals,
        [start],
        '2026-11-28',
      ).detail,
    ).toBe('unknown_completion_date');
    expect(
      calculator.projectTempo(project(), aggregate(), [start], '2026-11-28')
        .reason,
    ).toBe('insufficient_data');
    expect(
      calculator.projectTempo(
        project({ startedAt: null }),
        totals,
        [],
        '2026-11-28',
      ).detail,
    ).toBe('unknown_start_date');
  });
  it('normalizes raw counts across all projects once for the fixed last-30-day denominator', () => {
    const totals = {
      ...sumAggregates([
        aggregate({ halfCrosses: '1' }),
        aggregate({ halfCrosses: '1' }),
      ]),
      hasHistory: true,
    };
    const tempo = calculator.userTempo(totals, recent30Days('2026-11-28'));
    expect(tempo).toMatchObject({
      volume: '1',
      dayCount: 30,
      period: { from: '2026-10-30', to: '2026-11-28' },
      ratePerDay: { numerator: '1', denominator: '30' },
    });
    expect(
      calculator.userTempo(
        { ...totals, hasHistory: false },
        recent30Days('2026-11-28'),
      ).volume,
    ).toBeNull();
    expect(
      calculator.userTempo(
        { ...emptyAggregate(), hasHistory: true },
        recent30Days('2026-11-28'),
      ).ratePerDay.numerator,
    ).toBe('0');
  });
  it('keeps percentage activity separate from cross statistics, including period totals', () => {
    const a = aggregate({ percentageDelta: '0.1000', entryCount: '1' }),
      b = aggregate({ percentageDelta: '0.2000', entryCount: '1' });
    expect(
      calculator.summary(sumAggregates([a, b]), Mode.percentage),
    ).toMatchObject({
      percentageDelta: '0.3000',
      stitches: null,
      normalizedStitches: null,
    });
    expect(calculator.summary(sumAggregates([a, b]), 'mixed')).toMatchObject({
      percentageDelta: null,
      normalizedStitches: '0',
    });
    expect(calculator.summary(emptyAggregate(), Mode.stitches).hasEntries).toBe(
      false,
    );
  });
  it('uses exact tempo fractions for forecasts before display rounding and supports percentage forecasts', () => {
    const period = { from: '2026-11-26', to: '2026-11-28' };
    const base = {
      unit: 'normalizedStitches' as const,
      period,
      dayCount: 3,
      dayBasis: 'active' as const,
      volume: '1',
      ratePerDay: exactRate(1n, 3n),
      reason: null,
      detail: null,
    };
    expect(estimate('2026-11-28', '1', base)).toMatchObject({
      date: '2026-12-01',
      days: '3',
      approximate: true,
    });
    const percentage = {
      ...base,
      unit: 'percentagePoints' as const,
      volume: '10.0000',
      ratePerDay: exactRate(100000n, 30000n),
    };
    expect(estimate('2026-11-28', '40.0000', percentage)).toMatchObject({
      date: '2026-12-10',
      days: '12',
    });
    expect(estimate('2026-11-28', null, base)).toMatchObject({
      date: null,
      reason: 'insufficient_data',
      detail: 'unknown_plan',
    });
    expect(
      estimate('2026-11-28', '1', {
        ...base,
        ratePerDay: null,
        detail: 'no_diary_entries',
      }),
    ).toMatchObject({ date: null, reason: 'insufficient_data' });
    expect(
      estimate('2026-11-28', '1', { ...base, ratePerDay: exactRate(0n, 3n) }),
    ).toMatchObject({ date: null, reason: 'zero_rate' });
    expect(estimate('2026-11-28', '9007199254740993', base)).toMatchObject({
      date: null,
      reason: 'out_of_range',
    });
  });
  it('resolves calendar day, Monday week, month and arbitrary ranges in the requested user timezone', () => {
    expect(
      resolvePeriod({ period: 'day', timeZone: 'Asia/Omsk' }),
    ).toMatchObject({
      from: '2026-11-29',
      to: '2026-11-29',
      asOf: '2026-11-29',
    });
    expect(resolvePeriod({ period: 'week', date: '2026-01-01' })).toMatchObject(
      { from: '2025-12-29', to: '2026-01-04', groupBy: 'week' },
    );
    expect(
      resolvePeriod({ period: 'month', date: '2024-02-10' }),
    ).toMatchObject({ from: '2024-02-01', to: '2024-02-29', groupBy: 'month' });
    expect(
      resolvePeriod({
        period: 'range',
        from: '2026-01-15',
        to: '2026-03-03',
        groupBy: 'month',
      }),
    ).toMatchObject({ from: '2026-01-15', to: '2026-03-03', groupBy: 'month' });
    for (const input of [
      { period: 'range' },
      { period: 'range', from: '2026-02-01', to: '2026-01-01' },
      { period: 'day', from: '2026-01-01' },
      { period: 'month', date: '2026-02-30' },
    ])
      expect(() => resolvePeriod(input as any)).toThrow();
  });
});
