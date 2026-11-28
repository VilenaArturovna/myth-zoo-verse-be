import { NotFoundException } from '@nestjs/common';
import { EmbroideryForecastService } from './forecast.service';
import { EmbroideryStatisticsService } from './statistics.service';
import {
  EmbroideryProgressCalculator,
  emptyAggregate,
} from './progress.calculator';
import { AnalyticsProject } from './analytics.types';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from '../types';
import { StatisticsPeriod, StatisticsGrouping } from './analytics.dto';

const owner = 'owner',
  id = 'project';
describe('Owner progress/statistics/forecast queries', () => {
  let project: AnalyticsProject,
    repository: any,
    history: any,
    forecasts: EmbroideryForecastService,
    statistics: EmbroideryStatisticsService;
  const trx = {};
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T20:00:00Z'));
    project = {
      id,
      status: Status.inProgress,
      trackingMethod: Mode.stitches,
      startedAt: '2026-11-01',
      completedAt: null,
      initialCrosses: 10,
      initialHalfCrosses: 0,
      initialPetits: 0,
      initialBeads: 0,
      initialBackstitch: 0,
      totalCrosses: 100,
      totalHalfCrosses: 0,
      totalPetits: 0,
      totalBeads: 0,
      totalBackstitch: 0,
      initialPercentage: '0.0000',
      initialMinutes: 30,
    };
    repository = {
      readSnapshot: jest.fn(async (work) => work(trx)),
      ownProject: jest.fn(async (_trx, userId, projectId) => {
        if (userId !== owner || projectId !== id) throw new NotFoundException();
        return project;
      }),
      projectTotals: jest.fn(async () => ({
        ...emptyAggregate(),
        crosses: '30',
        entryCount: '2',
        firstReportDate: '2026-11-26',
        lastReportDate: '2026-11-28',
      })),
      userWindow: jest.fn(async () => ({
        ...emptyAggregate(),
        crosses: '60',
        entryCount: '3',
        hasHistory: true,
      })),
      periodTotals: jest.fn(async () => [
        {
          ...emptyAggregate(),
          halfCrosses: '1',
          entryCount: '1',
          recordedMinutes: '10',
          periodStart: '2026-11-26',
        },
        {
          ...emptyAggregate(),
          halfCrosses: '1',
          entryCount: '1',
          missingTimeEntries: '1',
          periodStart: '2026-11-28',
        },
      ]),
    };
    history = {
      events: jest.fn(async () => [
        {
          projectId: id,
          sequence: 0,
          previousStatus: null,
          newStatus: Status.inProgress,
          effectiveDate: '2026-11-01',
        },
      ]),
    };
    const calculator = new EmbroideryProgressCalculator();
    forecasts = new EmbroideryForecastService(repository, calculator, history);
    statistics = new EmbroideryStatisticsService(repository, calculator);
  });
  afterEach(() => jest.useRealTimers());
  it('returns owner progress from one aggregate without returning private source rows or querying history unnecessarily', async () => {
    const result = await statistics.progress(owner, id, {});
    expect(result.progress).toMatchObject({
      normalizedCompleted: '40',
      percentage: '40.0000',
      time: { recordedMinutes: '30' },
    });
    expect(repository.ownProject).toHaveBeenCalledWith(trx, owner, id);
    expect(repository.projectTotals).toHaveBeenCalledTimes(1);
    expect(history.events).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('entries');
    expect(result).not.toHaveProperty('userId');
    expect(result).not.toHaveProperty('notes');
  });
  it('computes two independent completion dates using project and overall daily paces, not hourly speeds', async () => {
    const result = await forecasts.project(owner, id, {});
    expect(result.project).toMatchObject({
      date: '2026-12-04',
      days: '6',
      remaining: '60',
      approximate: true,
      tempo: {
        period: { from: '2026-11-26', to: '2026-11-28' },
        dayCount: 3,
        dayBasis: 'active',
      },
    });
    expect(result.user).toMatchObject({
      date: '2026-12-28',
      days: '30',
      tempo: {
        period: { from: '2026-10-30', to: '2026-11-28' },
        dayCount: 30,
        dayBasis: 'calendar',
      },
    });
    expect(repository.readSnapshot).toHaveBeenCalledTimes(1);
    expect(repository.projectTotals).toHaveBeenCalledTimes(1);
    expect(repository.userWindow).toHaveBeenCalledTimes(1);
    expect(history.events).toHaveBeenCalledTimes(1);
  });
  it('returns an unknown-plan reason for both forecasts without inferring an area-based total', async () => {
    project.totalHalfCrosses = null;
    const result = await forecasts.project(owner, id, {});
    expect(result.project).toMatchObject({
      date: null,
      reason: 'insufficient_data',
      detail: 'unknown_plan',
    });
    expect(result.user).toMatchObject({
      date: null,
      reason: 'insufficient_data',
      detail: 'unknown_plan',
    });
  });
  it('distinguishes missing project/user history from known zero tempo', async () => {
    repository.projectTotals.mockResolvedValue(emptyAggregate());
    repository.userWindow.mockResolvedValue({
      ...emptyAggregate(),
      hasHistory: false,
    });
    const missing = await forecasts.project(owner, id, {});
    expect(missing.project).toMatchObject({
      date: null,
      reason: 'insufficient_data',
      detail: 'no_diary_entries',
    });
    expect(missing.user).toMatchObject({
      date: null,
      reason: 'insufficient_data',
      detail: 'no_quantitative_diary_history',
    });
    repository.projectTotals.mockResolvedValue({
      ...emptyAggregate(),
      entryCount: '1',
      firstReportDate: '2026-11-28',
      lastReportDate: '2026-11-28',
    });
    repository.userWindow.mockResolvedValue({
      ...emptyAggregate(),
      hasHistory: true,
    });
    const zero = await forecasts.project(owner, id, {});
    expect(zero.project).toMatchObject({ date: null, reason: 'zero_rate' });
    expect(zero.user).toMatchObject({ date: null, reason: 'zero_rate' });
  });
  it.each([Status.planned, Status.paused, Status.abandoned, Status.completed])(
    'omits forecasts for %s without expensive or redundant aggregate reads',
    async (status) => {
      project.status = status;
      const result = await forecasts.project(owner, id, {});
      expect(result.project.date).toBeNull();
      expect(result.user.date).toBeNull();
      expect(result.project.reason).toBe(
        status === Status.completed ? 'completed' : 'not_in_progress',
      );
      expect(repository.projectTotals).not.toHaveBeenCalled();
      expect(repository.userWindow).not.toHaveBeenCalled();
      expect(history.events).not.toHaveBeenCalled();
    },
  );
  it('builds a percentage forecast from its own points only and never queries the global stitch tempo', async () => {
    project.trackingMethod = Mode.percentage;
    project.initialPercentage = '50.0000';
    repository.projectTotals.mockResolvedValue({
      ...emptyAggregate(),
      entryCount: '2',
      percentageDelta: '10.0000',
      firstReportDate: '2026-11-26',
      lastReportDate: '2026-11-28',
    });
    const result = await forecasts.project(owner, id, {});
    expect(result.project).toMatchObject({
      date: '2026-12-10',
      days: '12',
      remaining: '40.0000',
      tempo: { unit: 'percentagePoints', volume: '10.0000' },
    });
    expect(result.user).toMatchObject({ date: null, reason: 'not_applicable' });
    expect(repository.userWindow).not.toHaveBeenCalled();
  });
  it('does not create a percentage forecast from initial progress alone', async () => {
    project.trackingMethod = Mode.percentage;
    project.initialPercentage = '90.0000';
    repository.projectTotals.mockResolvedValue(emptyAggregate());
    expect((await forecasts.project(owner, id, {})).project).toMatchObject({
      date: null,
      reason: 'insufficient_data',
    });
  });
  it.each(['another', 'reviewer', 'admin'])(
    'denies %s the project progress, period statistics and forecast before querying aggregates',
    async (userId) => {
      await expect(statistics.progress(userId, id, {})).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        statistics.project(userId, id, { period: StatisticsPeriod.month }),
      ).rejects.toThrow(NotFoundException);
      await expect(forecasts.project(userId, id, {})).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.projectTotals).not.toHaveBeenCalled();
      expect(repository.periodTotals).not.toHaveBeenCalled();
      expect(repository.userWindow).not.toHaveBeenCalled();
    },
  );
  it('normalizes a range summary from raw bucket sums, rather than summing rounded daily buckets', async () => {
    const result = await statistics.project(owner, id, {
      period: StatisticsPeriod.range,
      from: '2026-11-26',
      to: '2026-11-28',
    });
    expect(result.buckets.map((b) => b.normalizedStitches)).toEqual(['1', '1']);
    expect(result.summary).toMatchObject({
      normalizedStitches: '1',
      entryCount: '2',
      time: {
        recordedMinutes: '10',
        initialMinutes: '0',
        allEntriesHaveTime: false,
      },
    });
    expect(repository.periodTotals).toHaveBeenCalledWith(
      trx,
      owner,
      expect.objectContaining({ from: '2026-11-26', to: '2026-11-28' }),
      'day',
      id,
    );
    expect(repository.projectTotals).not.toHaveBeenCalled();
  });
  it.each([
    [StatisticsPeriod.day, '2026-11-28', '2026-11-28', StatisticsGrouping.day],
    [
      StatisticsPeriod.week,
      '2026-11-23',
      '2026-11-29',
      StatisticsGrouping.week,
    ],
    [
      StatisticsPeriod.month,
      '2026-11-01',
      '2026-11-30',
      StatisticsGrouping.month,
    ],
  ])(
    'requests %s calendar aggregation and respects actual report dates',
    async (period, from, to, grouping) => {
      await statistics.project(owner, id, { period, date: '2026-11-28' });
      expect(repository.periodTotals).toHaveBeenCalledWith(
        trx,
        owner,
        expect.objectContaining({ from, to }),
        grouping,
        id,
      );
    },
  );
  it('returns user statistics across all owned projects and the last-30-day tempo without any initial progress', async () => {
    const result = await statistics.my(owner, {
      period: StatisticsPeriod.month,
      timeZone: 'Asia/Omsk',
    });
    expect(repository.ownProject).not.toHaveBeenCalled();
    expect(repository.periodTotals).toHaveBeenCalledWith(
      trx,
      owner,
      expect.objectContaining({ asOf: '2026-11-29' }),
      'month',
    );
    expect(repository.userWindow).toHaveBeenCalledWith(trx, owner, {
      from: '2026-10-31',
      to: '2026-11-29',
    });
    expect(result.summary.normalizedStitches).toBe('1');
    expect(result.summary.time.initialMinutes).toBe('0');
    expect(result.tempo30).toMatchObject({
      volume: '60',
      ratePerDay: { numerator: '60', denominator: '30' },
    });
    expect(repository.periodTotals).toHaveBeenCalledTimes(1);
    expect(repository.userWindow).toHaveBeenCalledTimes(1);
  });
  it('returns empty buckets and an explicit absence flag instead of inventing dated initial progress', async () => {
    repository.periodTotals.mockResolvedValue([]);
    const result = await statistics.project(owner, id, {
      period: StatisticsPeriod.month,
    });
    expect(result.buckets).toEqual([]);
    expect(result.summary.hasEntries).toBe(false);
    expect(result.summary.normalizedStitches).toBe('0');
  });
});
