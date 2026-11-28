import { Model } from 'objection';
import knex from 'knex';
import { Reflector } from '@nestjs/core';
import {
  HEADERS_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@src/common';
import { Result } from '@libs/utils';
import { EmbroideryProjectService } from './embroidery-project.service';
import {
  EmbroideryProgressCalculator,
  emptyAggregate,
} from './analytics/progress.calculator';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from './types';
import { EmbroideryLimitsService } from './embroidery-limits.service';
import { EmbroideryController } from './embroidery.controller';
import { EmbroideryModule } from './embroidery.module';
import { GetOwnEmbroideryProjectsSummaryHandler } from './embroidery.cqrs';
import { EmbroideryPhotoService } from './photos/photo.service';
import { photoKeys } from './photos/photo-keys';

const owner = '00000000-0000-4000-8000-000000000001';
const project = (id: string, patch: object = {}) => ({
  id,
  userId: owner,
  title: 'Работа',
  status: Status.inProgress,
  trackingMethod: Mode.stitches,
  initialCrosses: 0,
  initialHalfCrosses: 0,
  initialPetits: 0,
  initialBeads: 0,
  initialBackstitch: 0,
  initialPercentage: '0.0000',
  initialMinutes: 0,
  totalCrosses: 100,
  totalHalfCrosses: 0,
  totalPetits: 0,
  totalBeads: 0,
  totalBackstitch: 0,
  startedAt: '2026-11-01',
  completedAt: null,
  ...patch,
});
describe('Private project list metrics', () => {
  let repository: any,
    storage: any,
    photoRepository: any,
    calculator: EmbroideryProgressCalculator,
    service: EmbroideryProjectService;
  beforeEach(() => {
    repository = { list: jest.fn() };
    calculator = new EmbroideryProgressCalculator();
    photoRepository = { read: jest.fn() };
    storage = { signedGetUrl: jest.fn() };
    storage.signedGetUrl.mockImplementation(
      async () =>
        `https://signed.example/thumb?signature=${storage.signedGetUrl.mock.calls.length}`,
    );
    service = new EmbroideryProjectService(
      repository,
      {} as any,
      {} as any,
      {} as any,
      calculator,
      new EmbroideryPhotoService(
        photoRepository,
        {} as any,
        storage,
        {} as any,
        {} as any,
        { get: () => ({ signedUrlSeconds: 900 }) } as any,
      ),
    );
  });
  it('reuses the calculator for counted and percentage cards and preserves repository order/pagination', async () => {
    repository.list.mockResolvedValue({
      rows: [
        project('counted', { initialCrosses: 10 }),
        project('percentage', {
          trackingMethod: Mode.percentage,
          initialPercentage: '20.1000',
        }),
      ],
      entryTotals: {
        counted: {
          ...emptyAggregate(),
          crosses: '30',
          lastReportDate: '2026-11-25',
        },
        percentage: {
          ...emptyAggregate(),
          percentageDelta: '0.2000',
          lastReportDate: '2026-11-28',
        },
      },
      total: 70,
      page: 2,
      limit: 24,
    });
    const calculate = jest.spyOn(calculator, 'progress');
    const result = await service.list({ page: 2, limit: 24 }, owner);
    expect(result).toMatchObject({ total: 70, page: 2, limit: 24 });
    expect(result.data).toMatchObject([
      {
        id: 'counted',
        progressPercent: 40,
        completedNormalizedStitches: '40',
        lastEntryDate: '2026-11-25',
        coverThumbnailUrl: null,
      },
      {
        id: 'percentage',
        progressPercent: 20.3,
        completedNormalizedStitches: null,
        lastEntryDate: '2026-11-28',
      },
    ]);
    expect(calculate).toHaveBeenCalledTimes(2);
    expect(repository.list).toHaveBeenCalledTimes(1);
    expect(result).not.toHaveProperty('entryTotals');
  });
  it('signs only page cover thumbnails without photo lookups and preserves all card fields, order and pagination', async () => {
    const rows = [
      project('second', {
        coverId: 'cover-b',
        coverThumbnailKey: photoKeys('second', 'cover-b').thumbnailKey,
        imageKey: 'private/full-size',
      }),
      project('first'),
      project('third', {
        coverId: 'cover-c',
        coverThumbnailKey: photoKeys('third', 'cover-c').thumbnailKey,
      }),
    ];
    repository.list.mockResolvedValue({
      rows,
      entryTotals: {},
      total: 80,
      page: 3,
      limit: 24,
    });
    const result = await service.list({ page: 3, limit: 24 }, owner);
    expect(result).toMatchObject({ total: 80, page: 3, limit: 24 });
    expect(result.data).toMatchObject([
      {
        id: 'second',
        coverThumbnailUrl: 'https://signed.example/thumb?signature=1',
        progressPercent: 0,
        completedNormalizedStitches: '0',
        lastEntryDate: null,
      },
      { id: 'first', coverThumbnailUrl: null },
      {
        id: 'third',
        coverThumbnailUrl: 'https://signed.example/thumb?signature=2',
      },
    ]);
    expect(repository.list).toHaveBeenCalledTimes(1);
    expect(photoRepository.read).not.toHaveBeenCalled();
    expect(storage.signedGetUrl.mock.calls).toEqual([
      [photoKeys('second', 'cover-b').thumbnailKey, 300],
      [photoKeys('third', 'cover-c').thumbnailKey, 300],
    ]);
    for (const dto of result.data) {
      for (const field of [
        'imageKey',
        'thumbnailKey',
        'coverImageKey',
        'coverThumbnailKey',
      ])
        expect(dto).not.toHaveProperty(field);
      expect(dto.cover ?? {}).not.toHaveProperty('thumbnailKey');
    }
  });
  it('requests a valid URL again on every list read and reflects cover upload, replacement and deletion without changing projects', async () => {
    const card = project('one');
    repository.list.mockResolvedValue({
      rows: [card],
      entryTotals: {},
      total: 1,
      page: 1,
      limit: 24,
    });
    const read = async () =>
      (await service.list({ page: 1, limit: 24 }, owner)).data[0];
    expect(await read()).toHaveProperty('coverThumbnailUrl', null);
    Object.assign(card, {
      coverId: 'old',
      coverThumbnailKey: photoKeys('one', 'old').thumbnailKey,
    });
    expect(await read()).toHaveProperty(
      'coverThumbnailUrl',
      'https://signed.example/thumb?signature=1',
    );
    expect(await read()).toHaveProperty(
      'coverThumbnailUrl',
      'https://signed.example/thumb?signature=2',
    );
    Object.assign(card, {
      coverId: 'new',
      coverThumbnailKey: photoKeys('one', 'new').thumbnailKey,
    });
    expect(await read()).toHaveProperty(
      'coverThumbnailUrl',
      'https://signed.example/thumb?signature=3',
    );
    expect(storage.signedGetUrl).toHaveBeenLastCalledWith(
      photoKeys('one', 'new').thumbnailKey,
      300,
    );
    Object.assign(card, { coverId: null, coverThumbnailKey: null });
    expect(await read()).toHaveProperty('coverThumbnailUrl', null);
    expect(storage.signedGetUrl).toHaveBeenCalledTimes(3);
    expect(
      Reflect.getMetadata(HEADERS_METADATA, EmbroideryController.prototype.my),
    ).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
  });
  it('handles unknown plans, completed work and initial progress without fabricating diary dates', async () => {
    repository.list.mockResolvedValue({
      rows: [
        project('unknown', { totalBeads: null, initialCrosses: 25 }),
        project('done', {
          status: Status.completed,
          totalCrosses: null,
          initialCrosses: 10,
        }),
        project('initial', { initialCrosses: 15 }),
      ],
      entryTotals: {},
      total: 3,
      page: 1,
      limit: 24,
    });
    const result = await service.list({ page: 1, limit: 24 }, owner);
    expect(result.data).toMatchObject([
      {
        progressPercent: null,
        completedNormalizedStitches: '25',
        lastEntryDate: null,
      },
      {
        progressPercent: 100,
        completedNormalizedStitches: '10',
        lastEntryDate: null,
      },
      {
        progressPercent: 15,
        completedNormalizedStitches: '15',
        lastEntryDate: null,
      },
    ]);
  });
  it('normalizes raw diary sums with initial counts once and clamps only the display percentage', async () => {
    repository.list.mockResolvedValue({
      rows: [project('halves', { initialHalfCrosses: 1 }), project('overrun')],
      entryTotals: {
        halves: {
          ...emptyAggregate(),
          halfCrosses: '3',
          entryCount: '2',
          lastReportDate: '2026-11-27',
        },
        overrun: { ...emptyAggregate(), crosses: '150' },
      },
      total: 2,
      page: 1,
      limit: 24,
    });
    const result = await service.list({ page: 1, limit: 24 }, owner);
    expect(result.data).toMatchObject([
      {
        completedNormalizedStitches: '2',
        progressPercent: 2,
        lastEntryDate: '2026-11-27',
      },
      { completedNormalizedStitches: '150', progressPercent: 100 },
    ]);
  });
  it('keeps large normalized integers exact on the wire and leaves public DTOs unchanged', async () => {
    repository.list.mockResolvedValue({
      rows: [project('large')],
      entryTotals: {
        large: { ...emptyAggregate(), crosses: '9007199254740993' },
      },
      total: 1,
      page: 1,
      limit: 24,
    });
    expect(
      (await service.list({ page: 1, limit: 24 }, owner)).data[0],
    ).toMatchObject({
      completedNormalizedStitches: '9007199254740993',
      progressPercent: 100,
    });
    const calculate = jest.spyOn(calculator, 'progress');
    repository.list.mockResolvedValue({
      rows: [
        project('public', {
          progressPercent: 50,
          completedNormalizedStitches: '50',
          lastEntryDate: '2026-11-28',
          coverId: 'photo',
          coverThumbnailKey: 'private/thumbnail',
          coverThumbnailUrl: 'private/url',
        }),
      ],
      total: 1,
      page: 1,
      limit: 24,
    });
    const dto = (await service.list({ page: 1, limit: 24 })).data[0];
    expect(calculate).not.toHaveBeenCalled();
    for (const key of [
      'progressPercent',
      'completedNormalizedStitches',
      'lastEntryDate',
      'coverThumbnailUrl',
      'coverThumbnailKey',
    ])
      expect(dto).not.toHaveProperty(key);
    expect(storage.signedGetUrl).not.toHaveBeenCalled();
  });
});

describe('Owner status summary and existing tariff mechanism', () => {
  const db = knex({ client: 'pg' });
  let statements: any[],
    counts: any[],
    premium: any,
    limits: EmbroideryLimitsService;
  beforeEach(() => {
    statements = [];
    counts = [
      { status: Status.planned, count: '2' },
      { status: Status.inProgress, count: '5' },
      { status: Status.completed, count: '24' },
    ];
    premium = { hasPremium: jest.fn(async () => false) };
    limits = new EmbroideryLimitsService(premium);
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest
      .spyOn((db as any).context, 'transaction')
      .mockImplementation(async (work: any) => work(db));
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            statements.push(builder.toSQL());
            return counts;
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  it('fetches all five counters in one owner-scoped query, includes zero statuses and uses the configured free limits', async () => {
    const result = await limits.summary(owner);
    expect(result).toEqual({
      counts: {
        planned: 2,
        inProgress: 5,
        paused: 0,
        abandoned: 0,
        completed: 24,
      },
      freeLimits: {
        planned: 5,
        inProgress: 5,
        paused: 5,
        abandoned: 5,
        completed: null,
      },
      hasPremium: false,
    });
    expect(statements).toHaveLength(1);
    expect(statements[0].sql).toContain('"userId" = ?');
    expect(statements[0].bindings).toEqual([owner]);
    expect(statements[0].sql).toContain('"deletedAt" is null');
    expect(statements[0].sql).toContain('group by "status"');
    expect(statements[0].sql).not.toMatch(
      /"status" =|limit |offset |for update|embroideryEntries|reports|totalStitches/,
    );
    expect(premium.hasPremium).toHaveBeenCalledWith(owner, db);
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  });
  it('preserves free limits for display while reporting the existing shared premium entitlement', async () => {
    premium.hasPremium.mockResolvedValue(true);
    counts = [];
    const result = await limits.summary(owner);
    expect(Object.values(result.counts)).toEqual([0, 0, 0, 0, 0]);
    expect(result.hasPremium).toBe(true);
    expect(result.freeLimits.inProgress).toBe(5);
    expect(result.freeLimits.completed).toBeNull();
  });
  it('registers the protected static summary route before /:id and dispatches session ownership through CQRS', async () => {
    const reflector = new Reflector();
    expect(
      reflector.get(IS_PUBLIC_KEY, EmbroideryController.prototype.mySummary),
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        EmbroideryController.prototype.mySummary,
      ),
    ).toBe('projects/my/summary');
    const order = Object.getOwnPropertyNames(EmbroideryController.prototype);
    expect(order.indexOf('mySummary')).toBeLessThan(order.indexOf('own'));
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, EmbroideryModule),
    ).toContain(GetOwnEmbroideryProjectsSummaryHandler);
    const bus = {
      execute: jest.fn(async (_message: any) =>
        Result.ok({ hasPremium: false }),
      ),
    };
    await new EmbroideryController({} as any, bus as any).mySummary(owner);
    expect(bus.execute.mock.calls[0][0]).toEqual({ userId: owner });
    expect(
      (
        await new GetOwnEmbroideryProjectsSummaryHandler(limits).execute({
          userId: owner,
        })
      ).unwrap(),
    ).toHaveProperty('counts');
  });
});
