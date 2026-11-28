import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MODULE_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '@src/common';
import { Result } from '@libs/utils';
import { EmbroideryModule } from '../embroidery.module';
import { PublicEmbroideryProjectDto } from '../project-view';
import { EmbroideryAnalyticsController } from './analytics.controller';
import {
  AnalyticsTimeZoneDto,
  StatisticsRequestDto,
  StatisticsPeriod,
} from './analytics.dto';
import {
  embroideryAnalyticsHandlers,
  GetEmbroideryProgressHandler,
  GetEmbroideryForecastHandler,
} from './analytics.cqrs';

describe('Owner-only analytics API and CQRS', () => {
  it('registers four query handlers and only protected GET routes, with no reviewer/admin bypass', () => {
    const reflector = new Reflector();
    expect(
      reflector.get(IS_PUBLIC_KEY, EmbroideryAnalyticsController),
    ).toBeUndefined();
    for (const method of ['progress', 'project', 'forecast', 'my']) {
      expect(
        reflector.get(
          IS_PUBLIC_KEY,
          EmbroideryAnalyticsController.prototype[method],
        ),
      ).toBeUndefined();
      expect(
        Reflect.getMetadata(
          METHOD_METADATA,
          EmbroideryAnalyticsController.prototype[method],
        ),
      ).toBe(RequestMethod.GET);
    }
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, EmbroideryModule),
    ).toContain(EmbroideryAnalyticsController);
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, EmbroideryModule),
    ).toEqual(expect.arrayContaining(embroideryAnalyticsHandlers));
    expect(embroideryAnalyticsHandlers).toHaveLength(4);
  });
  it.each([
    { period: 'year' },
    { period: null },
    { groupBy: 'year' },
    { groupBy: null },
    { date: '2026-02-30' },
    { date: '2026-11-28T12:00:00Z' },
    { from: '2026-11' },
    { from: null },
    { to: 'bad' },
    { timeZone: 'invalid-zone' },
    { timeZone: null },
  ])('rejects invalid statistics query fields %j', (input) => {
    expect(
      validateSync(plainToInstance(StatisticsRequestDto, input)).length,
    ).toBeGreaterThan(0);
  });
  it('accepts day/week/month/range selectors and defaults to the current month in the requested timezone', () => {
    expect(validateSync(plainToInstance(StatisticsRequestDto, {}))).toEqual([]);
    expect(plainToInstance(StatisticsRequestDto, {}).period).toBe(
      StatisticsPeriod.month,
    );
    expect(
      validateSync(
        plainToInstance(StatisticsRequestDto, {
          period: 'range',
          from: '2024-02-29',
          to: '2026-11-28',
          groupBy: 'week',
          timeZone: 'Asia/Omsk',
        }),
      ),
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(AnalyticsTimeZoneDto, { timeZone: 'America/New_York' }),
      ),
    ).toEqual([]);
  });
  it('strips forged user identifiers and credentials using the existing validation conventions', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const input = await pipe.transform(
      {
        userId: 'forged',
        ownerId: 'forged',
        role: 'admin',
        passwordHash: 'secret',
        timeZone: 'Asia/Omsk',
      },
      { type: 'query', metatype: AnalyticsTimeZoneDto },
    );
    expect(input).toEqual({ timeZone: 'Asia/Omsk' });
  });
  it('dispatches queries with the session owner and URL project ID, never client ownership claims', async () => {
    const bus = {
      execute: jest.fn(async (_message: any) => Result.ok({ ok: true })),
    };
    const controller = new EmbroideryAnalyticsController(bus as any);
    await controller.progress('session-owner', 'project', {
      userId: 'forged',
    } as any);
    await controller.project('session-owner', 'project', {
      period: StatisticsPeriod.day,
    });
    await controller.forecast('session-owner', 'project', {});
    await controller.my('session-owner', { period: StatisticsPeriod.month });
    expect(
      bus.execute.mock.calls.every(([m]) => m.userId === 'session-owner'),
    ).toBe(true);
    expect(
      bus.execute.mock.calls
        .slice(0, 3)
        .every(([m]) => m.projectId === 'project'),
    ).toBe(true);
    expect(bus.execute.mock.calls[3][0]).not.toHaveProperty('projectId');
  });
  it('never exposes owner-only time, diary data, tempo or forecast dates in the public project representation', () => {
    const dto = new PublicEmbroideryProjectDto({
      id: 'project',
      title: 'Публичный',
      entries: [{ private: true }],
      time: { recordedMinutes: '30' },
      forecast: { date: '2027-01-01' },
      tempo30: { value: '20' },
      hourlySpeed: 100,
      initialMinutes: 100,
      initialPercentage: '50',
    });
    for (const key of [
      'entries',
      'time',
      'forecast',
      'tempo30',
      'hourlySpeed',
      'initialMinutes',
      'initialPercentage',
    ])
      expect(dto).not.toHaveProperty(key);
  });
  it('uses the established Result contract for values and preserves private-access/database failures', async () => {
    const handler = new GetEmbroideryProgressHandler({
      progress: async () => ({
        progress: { normalizedCompleted: '9007199254740993' },
      }),
    } as any);
    expect(
      (
        await handler.execute({
          userId: 'owner',
          projectId: 'project',
          input: {},
        })
      ).unwrap(),
    ).toEqual({ progress: { normalizedCompleted: '9007199254740993' } });
    const error = Object.assign(new Error('database unavailable'), {
      code: '08006',
    });
    const failed = new GetEmbroideryForecastHandler({
      project: async () => {
        throw error;
      },
    } as any);
    const result = await failed.execute({
      userId: 'owner',
      projectId: 'project',
      input: {},
    });
    expect(() => result.unwrap()).toThrow(error);
  });
});
