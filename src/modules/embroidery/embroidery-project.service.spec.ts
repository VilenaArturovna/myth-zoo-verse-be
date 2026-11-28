import { EmbroideryProgressCalculator } from './analytics/progress.calculator';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EmbroideryProjectService } from './embroidery-project.service';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from './types';
import { completionColumns, completionValue, checkDate } from './project-rules';
import { PublicEmbroideryProjectDto } from './project-view';

const owner = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
describe('Embroidery project operations', () => {
  const trx = {};
  let repository: any,
    limits: any,
    service: EmbroideryProjectService,
    row: any,
    statuses: any;
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T10:20:30Z'));
    row = {
      id,
      userId: owner,
      title: 'Работа',
      status: Status.planned,
      trackingMethod: Mode.stitches,
      startedAt: null,
      completedAt: null,
      totalCrosses: null,
      notes: 'private',
      initialMinutes: 0,
    };
    repository = {
      transaction: jest.fn(async (cb) => cb(trx)),
      insert: jest.fn(async (_trx, input) => {
        row = { id, ...input };
        return row;
      }),
      one: jest.fn(async () => row),
      lockOwn: jest.fn(async () => row),
      patch: jest.fn(async (_trx, _id, _owner, patch) =>
        Object.assign(row, patch),
      ),
      hasEntries: jest.fn(async () => false),
      designerExists: jest.fn(async () => true),
      list: jest.fn(async () => ({
        rows: [row],
        total: 1,
        page: 1,
        limit: 24,
      })),
    };
    limits = { assertCanEnterStatus: jest.fn(async () => undefined) };
    statuses = {
      correctCompletionDate: jest.fn(async () => undefined),
    };
    service = new EmbroideryProjectService(
      repository,
      limits,
      statuses,
      {
        assertWithinLimit: jest.fn(async () => undefined),
      } as any,
      new EmbroideryProgressCalculator(),
      {} as any,
    );
  });
  afterEach(() => jest.useRealTimers());
  it.each([undefined, Mode.stitches, Mode.percentage])(
    'defaults omitted tracking mode to stitches and preserves explicit mode %s',
    async (trackingMode) => {
      const result = await service.create(owner, {
        title: 'Проект',
        trackingMode,
      });
      expect(repository.insert.mock.calls[0][1].trackingMethod).toBe(
        trackingMode ?? Mode.stitches,
      );
      expect(result.trackingMode).toBe(trackingMode ?? Mode.stitches);
    },
  );
  it('creates a public planned project with explicit counted tracking, only session ownership and no fabricated stitch plan', async () => {
    const result = await service.create(owner, {
      trackingMode: Mode.stitches,
      title: '  Работа ',
      userId: 'attacker',
      ownerId: 'attacker',
      totalStitches: 900,
    } as any);
    expect(limits.assertCanEnterStatus).toHaveBeenCalledWith(
      owner,
      Status.planned,
      trx,
    );
    expect(repository.insert).toHaveBeenCalledWith(
      trx,
      expect.objectContaining({
        userId: owner,
        title: 'Работа',
        visibility: 'public',
        status: 'planned',
        trackingMethod: 'stitches',
        startedAt: null,
      }),
      null,
    );
    const values = repository.insert.mock.calls[0][1];
    expect(values).not.toHaveProperty('ownerId');
    expect(values).not.toHaveProperty('totalStitches');
    expect(values).not.toHaveProperty('totalCrosses');
    expect(result.progressPercentage).toBeNull();
    expect(repository.one).toHaveBeenCalledWith(id, owner, trx);
  });
  it.each([Status.inProgress, Status.paused, Status.abandoned])(
    'creates %s with one factual initial state and unknown plans',
    async (status) => {
      await service.create(owner, {
        trackingMode: Mode.stitches,
        title: 'Проект',
        status,
        startedAt: '2025-04-03',
        totalCrosses: null,
        initialCrosses: 10,
        initialMinutes: 20,
      });
      expect(repository.insert).toHaveBeenCalledWith(
        trx,
        expect.objectContaining({
          status,
          totalCrosses: null,
          initialCrosses: 10,
        }),
        '2025-04-03',
      );
      expect(repository.insert).toHaveBeenCalledTimes(1);
    },
  );
  it('defaults an already started project to the selected calendar day without fictitious transitions', async () => {
    await service.create(owner, {
      trackingMode: Mode.stitches,
      title: 'Проект',
      status: Status.paused,
    });
    expect(repository.insert.mock.calls[0][1].startedAt).toBe('2026-11-28');
    expect(repository.insert.mock.calls[0][2]).toBe('2026-11-28');
  });
  it.each([undefined, '2020', '2020-02', '2020-02-29'])(
    'creates a historical completed project with date %s and display 100%% without a diary',
    async (completedAt) => {
      const result = await service.create(owner, {
        trackingMode: Mode.stitches,
        title: 'Старая работа',
        status: Status.completed,
        completedAt,
      });
      expect(result.progressPercentage).toBe(100);
      expect(result.completedAt).toBe(completedAt ?? null);
      expect(repository.insert).toHaveBeenCalledTimes(1);
      expect(repository.insert.mock.calls[0][1]).not.toHaveProperty('entries');
    },
  );
  it.each([
    { startedAt: '2020-01-01' },
    { initialCrosses: 1 },
    { initialMinutes: 10 },
    { trackingMode: Mode.percentage, initialPercentage: '20' },
    {
      status: Status.inProgress,
      trackingMode: Mode.stitches,
      initialPercentage: '20',
    },
    {
      status: Status.inProgress,
      trackingMode: Mode.percentage,
      initialCrosses: 1,
    },
    {
      status: Status.inProgress,
      trackingMode: Mode.percentage,
      initialPercentage: '101',
    },
    { status: Status.completed, completedAt: '2020-02-30' },
    { status: Status.completed, completedAt: '2030' },
    { status: Status.completed, startedAt: '2025-03-01', completedAt: '2024' },
    { completedAt: '2020' },
  ])(
    'rejects an inconsistent initial state %j before writing',
    async (patch) => {
      await expect(
        service.create(owner, {
          trackingMode: Mode.stitches,
          title: 'Проект',
          ...patch,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.insert).not.toHaveBeenCalled();
    },
  );
  it('enforces a limit before insertion and propagates failure for rollback', async () => {
    limits.assertCanEnterStatus.mockRejectedValue(
      new BadRequestException('limit'),
    );
    await expect(
      service.create(owner, { trackingMode: Mode.stitches, title: 'Проект' }),
    ).rejects.toThrow('limit');
    expect(repository.insert).not.toHaveBeenCalled();
  });
  it('allows repeated designer/article projects and zero plans distinct from unknown', async () => {
    await service.create(owner, {
      trackingMode: Mode.stitches,
      title: 'Первый',
      designerId: id,
      article: 'A1',
      totalCrosses: 0,
    });
    await service.create(owner, {
      trackingMode: Mode.stitches,
      title: 'Второй',
      designerId: id,
      article: 'A1',
      totalCrosses: null,
    });
    expect(repository.insert).toHaveBeenCalledTimes(2);
    expect(repository.insert.mock.calls[0][1].totalCrosses).toBe(0);
    expect(repository.insert.mock.calls[1][1].totalCrosses).toBeNull();
  });
  it('gets the owner card only through an owner-scoped repository query', async () => {
    await service.own(owner, id);
    expect(repository.one).toHaveBeenCalledWith(id, owner);
    repository.one.mockRejectedValue(new NotFoundException());
    await expect(service.own('another', id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it('patches privacy, characteristics and pinning only after locking the owner project', async () => {
    await service.update(owner, id, {
      visibility: 'private',
      isPinned: true,
      pinnedPosition: 2,
      title: 'Новое',
      userId: 'attacker',
      totalStitches: 900,
    } as any);
    expect(repository.lockOwn).toHaveBeenCalledWith(trx, owner, id);
    expect(repository.patch).toHaveBeenCalledWith(trx, id, owner, {
      visibility: 'private',
      isPinned: true,
      pinnedPosition: 2,
      title: 'Новое',
    });
    expect(repository.hasEntries).not.toHaveBeenCalled();
    repository.lockOwn.mockRejectedValue(new NotFoundException());
    repository.patch.mockClear();
    await expect(
      service.update('another', id, { title: 'Чужое' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.patch).not.toHaveBeenCalled();
  });
  it.each([{ status: Status.completed }, { startedAt: '2020-01-01' }])(
    'forbids editing status history through a general patch %j',
    async (input) => {
      await expect(
        service.update(owner, id, input as any),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.patch).not.toHaveBeenCalled();
    },
  );
  it('freezes initial progress and tracking mode on completed work but allows characteristics and completion-date precision', async () => {
    row.status = Status.completed;
    await expect(
      service.update(owner, id, { initialCrosses: 0 }),
    ).rejects.toThrow('Начальный прогресс');
    await expect(
      service.update(owner, id, { trackingMode: Mode.percentage }),
    ).rejects.toThrow('способ учёта');
    await service.update(owner, id, {
      completedAt: '2020-02',
      description: 'Описание',
    });
    expect(repository.patch).toHaveBeenCalledWith(trx, id, owner, {
      completedAt: null,
      completedYear: 2020,
      completedMonth: 2,
      description: 'Описание',
    });
    expect(statuses.correctCompletionDate).toHaveBeenCalledWith(
      trx,
      row,
      expect.objectContaining({
        completedAt: null,
        completedYear: 2020,
        completedMonth: 2,
      }),
      undefined,
    );
  });
  it('aborts completion-card edits when their date conflicts with status history', async () => {
    row.status = Status.completed;
    statuses.correctCompletionDate.mockRejectedValue(
      new BadRequestException('history conflict'),
    );
    await expect(
      service.update(owner, id, { completedAt: '2020-02-01' }),
    ).rejects.toThrow('history conflict');
    expect(repository.patch).not.toHaveBeenCalled();
  });
  it('permits initial corrections before completion, but never changes tracking mode with existing entries', async () => {
    row.status = Status.inProgress;
    await service.update(owner, id, { initialCrosses: 500 });
    repository.hasEntries.mockResolvedValue(true);
    await expect(
      service.update(owner, id, { trackingMode: Mode.percentage }),
    ).rejects.toThrow('способ учёта');
  });
  it('uses an explicit public DTO and never publishes private or future unknown fields', async () => {
    Object.assign(row, {
      email: 'secret',
      tgId: '42',
      passwordHash: 'hash',
      initialCrosses: 99,
      initialMinutes: 100,
      entries: ['private'],
      newPrivateColumn: 'hidden',
      coverId: id,
      coverImageKey: 'private/key',
      coverThumbnailKey: 'private/thumb',
      authorId: owner,
      authorUsername: 'Ник',
      designerId: id,
      designerName: 'Дизайнер',
    });
    const card = await service.publicOne(id);
    expect(card).toBeInstanceOf(PublicEmbroideryProjectDto);
    expect(card.designer).toEqual({ id, name: 'Дизайнер' });
    for (const key of [
      'notes',
      'userId',
      'initialCrosses',
      'initialMinutes',
      'email',
      'tgId',
      'passwordHash',
      'entries',
      'newPrivateColumn',
      'coverImageKey',
    ])
      expect(card).not.toHaveProperty(key);
    expect(card.cover).not.toHaveProperty('imageKey');
    expect(card.author).not.toHaveProperty('email');
    expect(repository.one).toHaveBeenCalledWith(id);
  });
  it('represents partial dates without manufacturing days and validates real calendar dates', () => {
    expect(completionColumns('2020')).toEqual({
      completedAt: null,
      completedYear: 2020,
      completedMonth: null,
    });
    expect(completionValue({ completedYear: 2020, completedMonth: 2 })).toBe(
      '2020-02',
    );
    expect(checkDate('2020-02-29')).toBe('2020-02-29');
    for (const date of ['2021-02-29', '2020-13', '0000', '2020-00'])
      expect(() => checkDate(date, true)).toThrow(BadRequestException);
  });
});
