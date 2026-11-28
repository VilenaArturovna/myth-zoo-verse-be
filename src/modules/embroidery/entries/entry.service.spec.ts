import { EmbroideryProgressCalculator } from '../analytics/progress.calculator';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EmbroideryEntryService } from './entry.service';
import { EmbroideryPercentageGuard, percentageUnits } from './percentage-guard';
import { EmbroideryProjectService } from '../embroidery-project.service';
import { EmbroideryStatusService } from '../status/status.service';
import {
  EmbroideryProjectStatus as Status,
  EmbroideryTrackingMethod as Mode,
} from '../types';
import { EntryRow } from './entry.dto';

const owner = 'owner',
  projectId = 'project';
const instant = '2026-11-28T20:00:00.000Z';
const entry = (id: string, patch: Partial<EntryRow> = {}): EntryRow => ({
  id,
  reportDate: '2026-11-10',
  deltaCrosses: 0,
  deltaHalfCrosses: 0,
  deltaPetits: 0,
  deltaBeads: 0,
  deltaBackstitch: 0,
  deltaPercentage: '0.0000',
  minutes: null,
  createdAt: instant,
  updatedAt: instant,
  ...patch,
});
function decimal(units: bigint) {
  return `${units / 10000n}.${String(units % 10000n).padStart(4, '0')}`;
}
describe('Embroidery diary operations', () => {
  let current: any,
    rows: EntryRow[],
    events: any[],
    projects: any,
    entries: any,
    statuses: any;
  let percentages: EmbroideryPercentageGuard,
    service: EmbroideryEntryService,
    saved: number;
  const trx = {};
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(instant));
    saved = 0;
    current = {
      id: projectId,
      userId: owner,
      title: 'Проект',
      status: Status.inProgress,
      startedAt: '2026-11-01',
      completedAt: null,
      trackingMethod: Mode.stitches,
      initialCrosses: 200,
      initialPercentage: '0.0000',
    };
    rows = [];
    events = [
      {
        id: 'e0',
        projectId,
        sequence: 0,
        previousStatus: null,
        newStatus: Status.inProgress,
        effectiveDate: '2026-11-01',
      },
    ];
    projects = {
      transaction: jest.fn(async (work) => work(trx)),
      lockOwn: jest.fn(async (_trx, userId, id) => {
        if (userId !== owner || id !== projectId || current.deletedAt)
          throw new NotFoundException();
        return { ...current };
      }),
      patch: jest.fn(async (_trx, _id, _owner, patch) =>
        Object.assign(current, patch),
      ),
      one: jest.fn(async () => current),
      hasEntries: jest.fn(async () => !!rows.length),
    };
    entries = {
      readSnapshot: jest.fn(async (work) => work(trx)),
      ownProject: jest.fn(async (_trx, userId, id) => {
        if (userId !== owner || id !== projectId || current.deletedAt)
          throw new NotFoundException();
        return current;
      }),
      one: jest.fn(async (_trx, id, entryId) => {
        const row =
          id === projectId ? rows.find((r) => r.id === entryId) : undefined;
        if (!row) throw new NotFoundException();
        return { ...row };
      }),
      list: jest.fn(async (_trx, _id, page, limit) => {
        const sorted = [...rows].sort(
          (a, b) =>
            b.reportDate.localeCompare(a.reportDate) ||
            String(b.createdAt).localeCompare(String(a.createdAt)) ||
            b.id.localeCompare(a.id),
        );
        return {
          rows: sorted.slice((page - 1) * limit, page * limit),
          total: rows.length,
          page,
          limit,
        };
      }),
      insert: jest.fn(async (_trx, values) => {
        const row = entry(`entry-${++saved}`, values);
        rows.push(row);
        return row;
      }),
      patch: jest.fn(async (_trx, _id, entryId, values) => {
        const row = rows.find((r) => r.id === entryId);
        Object.assign(row, values, { updatedAt: instant });
        return row;
      }),
      remove: jest.fn(async (_trx, _id, entryId) => {
        rows = rows.filter((r) => r.id !== entryId);
      }),
      sumPercentages: jest.fn(async (_trx, id, exclude) =>
        decimal(
          rows
            .filter((r) => id === projectId && r.id !== exclude)
            .reduce((sum, r) => sum + percentageUnits(r.deltaPercentage), 0n),
        ),
      ),
    };
    statuses = {
      events: jest.fn(async () => events.map((e) => ({ ...e }))),
      reportDates: jest.fn(async () => rows.map((r) => r.reportDate)),
      append: jest.fn(async (_trx, value) =>
        events.push({ id: `e${events.length}`, ...value }),
      ),
    };
    percentages = new EmbroideryPercentageGuard(entries);
    service = new EmbroideryEntryService(
      projects,
      entries,
      statuses,
      percentages,
    );
  });
  afterEach(() => jest.useRealTimers());
  it('creates counted deltas, defaults missing quantities to zero and keeps unknown time and the initial project state unchanged', async () => {
    const before = { ...current };
    const result = await service.create(owner, projectId, {
      deltaCrosses: 300,
      deltaBeads: 2,
      reportDate: '2026-11-10',
    });
    expect(result).toMatchObject({
      deltaCrosses: 300,
      deltaHalfCrosses: 0,
      deltaPetits: 0,
      deltaBeads: 2,
      deltaBackstitch: 0,
      minutes: null,
      reportDate: '2026-11-10',
    });
    expect(result).not.toHaveProperty('deltaPercentage');
    expect(current).toEqual(before);
    expect(projects.patch).not.toHaveBeenCalled();
    expect(statuses.append).not.toHaveBeenCalled();
    expect(entries.sumPercentages).not.toHaveBeenCalled();
  });
  it.each([undefined, null, 0, 45])(
    'creates time value %s with the intended null/zero distinction',
    async (minutes) => {
      const result = await service.create(owner, projectId, { minutes });
      expect(result.minutes).toBe(minutes ?? null);
    },
  );
  it('accepts counted work above the plan without normalization or clipping', async () => {
    current.totalCrosses = 1;
    const result = await service.create(owner, projectId, {
      deltaCrosses: 1000,
    });
    expect(result.deltaCrosses).toBe(1000);
    expect(current.totalCrosses).toBe(1);
    expect(result).not.toHaveProperty('stitchesNormalized');
  });
  it('stores repeated dates as distinct entries and provides stable paginated access to every entry', async () => {
    for (let n = 0; n < 3; n++)
      await service.create(owner, projectId, { reportDate: '2026-11-10' });
    const first = await service.list(owner, projectId, { page: 1, limit: 2 });
    const second = await service.list(owner, projectId, { page: 2, limit: 2 });
    expect(first.total).toBe(3);
    expect(second.total).toBe(3);
    expect([...first.data, ...second.data].map((r) => r.id)).toEqual([
      'entry-3',
      'entry-2',
      'entry-1',
    ]);
    expect(new Set([...first.data, ...second.data].map((r) => r.id)).size).toBe(
      3,
    );
  });
  it('uses the existing user calendar default and accepts an explicit past date', async () => {
    expect(
      (await service.create(owner, projectId, { timeZone: 'Asia/Omsk' }))
        .reportDate,
    ).toBe('2026-11-29');
    expect(
      (await service.create(owner, projectId, { reportDate: '2026-11-02' }))
        .reportDate,
    ).toBe('2026-11-02');
  });
  it.each(['2026-11-29', '2026-10-31', '2026-02-30'])(
    'rejects future, pre-start or invalid date %s',
    async (reportDate) => {
      await expect(
        service.create(owner, projectId, { reportDate }),
      ).rejects.toThrow(BadRequestException);
      expect(entries.insert).not.toHaveBeenCalled();
    },
  );
  it('rejects paused/abandoned historical periods but accepts active boundary days and multiple transitions on a day', async () => {
    events.push(
      {
        id: 'e1',
        projectId,
        sequence: 1,
        previousStatus: Status.inProgress,
        newStatus: Status.paused,
        effectiveDate: '2026-11-05',
      },
      {
        id: 'e2',
        projectId,
        sequence: 2,
        previousStatus: Status.paused,
        newStatus: Status.inProgress,
        effectiveDate: '2026-11-10',
      },
      {
        id: 'e3',
        projectId,
        sequence: 3,
        previousStatus: Status.inProgress,
        newStatus: Status.abandoned,
        effectiveDate: '2026-11-10',
      },
      {
        id: 'e4',
        projectId,
        sequence: 4,
        previousStatus: Status.abandoned,
        newStatus: Status.inProgress,
        effectiveDate: '2026-11-15',
      },
    );
    for (const day of ['2026-11-06', '2026-11-11'])
      await expect(
        service.create(owner, projectId, { reportDate: day }),
      ).rejects.toThrow(BadRequestException);
    for (const day of ['2026-11-05', '2026-11-10', '2026-11-15'])
      await expect(
        service.create(owner, projectId, { reportDate: day }),
      ).resolves.toMatchObject({ reportDate: day });
  });
  it.each([Status.planned, Status.paused, Status.abandoned, Status.completed])(
    'blocks create, edit and delete in the actual current state %s while permitting private reads',
    async (status) => {
      rows = [entry('existing')];
      current.status = status;
      await expect(service.create(owner, projectId, {})).rejects.toThrow(
        ConflictException,
      );
      await expect(
        service.update(owner, projectId, 'existing', { minutes: 10 }),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.remove(owner, projectId, 'existing', {}),
      ).rejects.toThrow(ConflictException);
      expect(entries.patch).not.toHaveBeenCalled();
      expect(entries.remove).not.toHaveBeenCalled();
      expect((await service.one(owner, projectId, 'existing')).id).toBe(
        'existing',
      );
      expect(
        (await service.list(owner, projectId, { page: 1, limit: 24 })).total,
      ).toBe(1);
    },
  );
  it('returns an empty planned diary without turning initial progress into a fabricated entry', async () => {
    current.status = Status.planned;
    current.startedAt = null;
    expect(
      await service.list(owner, projectId, { page: 1, limit: 24 }),
    ).toEqual({ data: [], total: 0, page: 1, limit: 24 });
    expect(entries.insert).not.toHaveBeenCalled();
  });
  it('scopes every read and write to the owner/project and denies foreign entry IDs even for public projects', async () => {
    current.visibility = 'public';
    rows = [entry('owned')];
    for (const user of ['another', 'reviewer', 'admin']) {
      await expect(
        service.list(user, projectId, { page: 1, limit: 24 }),
      ).rejects.toThrow(NotFoundException);
      await expect(service.one(user, projectId, 'owned')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.create(user, projectId, {})).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        service.update(user, projectId, 'owned', { minutes: 1 }),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.remove(user, projectId, 'owned', {}),
      ).rejects.toThrow(NotFoundException);
    }
    await expect(
      service.one(owner, projectId, 'foreign-entry'),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.update(owner, projectId, 'foreign-entry', { minutes: 1 }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.remove(owner, projectId, 'foreign-entry', {}),
    ).rejects.toThrow(NotFoundException);
    expect(entries.insert).not.toHaveBeenCalled();
    expect(entries.patch).not.toHaveBeenCalled();
    expect(entries.remove).not.toHaveBeenCalled();
  });
  it('rejects every diary operation for a trashed project', async () => {
    current.deletedAt = instant;
    rows = [entry('existing')];
    await expect(
      service.list(owner, projectId, { page: 1, limit: 24 }),
    ).rejects.toThrow(NotFoundException);
    await expect(service.one(owner, projectId, 'existing')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.create(owner, projectId, {})).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.update(owner, projectId, 'existing', { minutes: 2 }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.remove(owner, projectId, 'existing', {}),
    ).rejects.toThrow(NotFoundException);
  });
  it('patches only supplied fields, including date and deltas, without creating a replacement record or changing its neighbours', async () => {
    rows = [
      entry('existing', { deltaCrosses: 20, deltaPetits: 5, minutes: 30 }),
      entry('neighbour', { deltaCrosses: 9 }),
    ];
    const neighbour = { ...rows[1] };
    const result = await service.update(owner, projectId, 'existing', {
      reportDate: '2026-11-11',
      deltaCrosses: 0,
    });
    expect(result).toMatchObject({
      id: 'existing',
      reportDate: '2026-11-11',
      deltaCrosses: 0,
      deltaPetits: 5,
      minutes: 30,
    });
    expect(entries.patch).toHaveBeenCalledWith(trx, projectId, 'existing', {
      reportDate: '2026-11-11',
      deltaCrosses: 0,
    });
    expect(rows[1]).toEqual(neighbour);
    expect(entries.insert).not.toHaveBeenCalled();
  });
  it('distinguishes absent time, null time and zero on patch', async () => {
    rows = [entry('existing', { minutes: 30 })];
    expect(
      (await service.update(owner, projectId, 'existing', { deltaCrosses: 2 }))
        .minutes,
    ).toBe(30);
    expect(
      (await service.update(owner, projectId, 'existing', { minutes: 0 }))
        .minutes,
    ).toBe(0);
    expect(
      (await service.update(owner, projectId, 'existing', { minutes: null }))
        .minutes,
    ).toBeNull();
    await expect(
      service.update(owner, projectId, 'existing', {}),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update(owner, projectId, 'existing', {
        reportDate: '2026-10-31',
      }),
    ).rejects.toThrow(BadRequestException);
  });
  it('deletes exactly one record and preserves the project, other records and separately stored photos', async () => {
    rows = [entry('remove'), entry('retain')];
    current.photos = ['cover', 'process'];
    const before = { ...current };
    await service.remove(owner, projectId, 'remove', {});
    expect(rows.map((r) => r.id)).toEqual(['retain']);
    expect(current).toEqual(before);
    expect(entries.remove).toHaveBeenCalledWith(trx, projectId, 'remove');
    expect(projects.patch).not.toHaveBeenCalled();
    expect(statuses.append).not.toHaveBeenCalled();
  });
  it('rejects fields from the opposite tracking mode even when their values are zero', async () => {
    rows = [entry('existing')];
    await expect(
      service.create(owner, projectId, { deltaPercentage: '0' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update(owner, projectId, 'existing', { deltaPercentage: '0' }),
    ).rejects.toThrow(BadRequestException);
    current.trackingMethod = Mode.percentage;
    for (const field of [
      'deltaCrosses',
      'deltaHalfCrosses',
      'deltaPetits',
      'deltaBeads',
      'deltaBackstitch',
    ]) {
      await expect(
        service.create(owner, projectId, { [field]: 0 }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(owner, projectId, 'existing', { [field]: 0 }),
      ).rejects.toThrow(BadRequestException);
    }
  });
  it('stores exact percentage deltas, includes the initial value and accepts precisely 100% without binary arithmetic', async () => {
    current.trackingMethod = Mode.percentage;
    current.initialPercentage = '99.7000';
    rows = [entry('existing', { deltaPercentage: '0.1000' })];
    const result = await service.create(owner, projectId, {
      deltaPercentage: '0.2000',
      minutes: 0,
    });
    expect(result.deltaPercentage).toBe('0.2000');
    expect(result.minutes).toBe(0);
    expect(result).not.toHaveProperty('deltaCrosses');
    expect(entries.sumPercentages).toHaveBeenCalledWith(
      trx,
      projectId,
      undefined,
    );
    await expect(
      service.create(owner, projectId, { deltaPercentage: '0.0001' }),
    ).rejects.toMatchObject({
      response: { code: 'EMBROIDERY_PERCENTAGE_LIMIT_EXCEEDED' },
    });
    expect(rows).toHaveLength(2);
  });
  it('excludes the edited record, validates its replacement delta, and preserves an omitted percentage', async () => {
    current.trackingMethod = Mode.percentage;
    current.initialPercentage = '20.0000';
    rows = [
      entry('a', { deltaPercentage: '30.0000' }),
      entry('b', { deltaPercentage: '40.0000' }),
    ];
    expect(
      (await service.update(owner, projectId, 'a', { minutes: 10 }))
        .deltaPercentage,
    ).toBe('30.0000');
    await service.update(owner, projectId, 'a', { deltaPercentage: '40.0000' });
    expect(entries.sumPercentages).toHaveBeenLastCalledWith(
      trx,
      projectId,
      'a',
    );
    await expect(
      service.update(owner, projectId, 'b', { deltaPercentage: '40.0001' }),
    ).rejects.toThrow(BadRequestException);
    expect(rows[1].deltaPercentage).toBe('40.0000');
    await service.remove(owner, projectId, 'a', {});
    await expect(
      service.create(owner, projectId, { deltaPercentage: '40.0000' }),
    ).resolves.toMatchObject({ deltaPercentage: '40.0000' });
  });
  it('does not allow editing the project initial percentage to bypass the diary total cap', async () => {
    current.trackingMethod = Mode.percentage;
    current.initialPercentage = '20.0000';
    current.initialCrosses = 0;
    rows = [
      entry('a', { deltaPercentage: '30.0000' }),
      entry('b', { deltaPercentage: '40.0000' }),
    ];
    const cards = new EmbroideryProjectService(
      projects,
      {} as any,
      {} as any,
      percentages,
      new EmbroideryProgressCalculator(),
      {} as any,
    );
    await expect(
      cards.update(owner, projectId, { initialPercentage: '30.0001' }),
    ).rejects.toThrow(BadRequestException);
    expect(projects.patch).not.toHaveBeenCalled();
    await cards.update(owner, projectId, { initialPercentage: '30.0000' });
    expect(current.initialPercentage).toBe('30.0000');
  });
  it('propagates database failures unchanged instead of treating them as invalid input', async () => {
    const error = Object.assign(new Error('connection lost'), {
      code: '08006',
    });
    entries.insert.mockRejectedValue(error);
    await expect(service.create(owner, projectId, {})).rejects.toBe(error);
  });

  // These mocks prove lock/validation/save ordering; they are NOT a PostgreSQL concurrency emulator.
  function serializeProject() {
    let tail = Promise.resolve();
    let acquired: () => void;
    const firstLock = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    projects.transaction.mockImplementation(async (work) => {
      const transaction: any = {};
      try {
        return await work(transaction);
      } finally {
        transaction.release?.();
      }
    });
    projects.lockOwn.mockImplementation(async (transaction) => {
      const previous = tail;
      tail = new Promise<void>((resolve) => {
        transaction.release = resolve;
      });
      await previous;
      acquired();
      return { ...current };
    });
    return firstLock;
  }
  it('orders concurrent percentage validation/save pairs under the project lock so the second sees the first addition', async () => {
    current.trackingMethod = Mode.percentage;
    current.initialPercentage = '99.0000';
    serializeProject();
    const result = await Promise.allSettled([
      service.create(owner, projectId, { deltaPercentage: '0.6000' }),
      service.create(owner, projectId, { deltaPercentage: '0.6000' }),
    ]);
    expect(result.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(rows).toHaveLength(1);
    expect(
      percentageUnits(current.initialPercentage) +
        percentageUnits(rows[0].deltaPercentage),
    ).toBe(996000n);
  });
  it('rechecks the current project status after waiting for a concurrent completion', async () => {
    const firstLock = serializeProject();
    const statusService = new EmbroideryStatusService(projects, statuses, {
      lockOwner: async () => undefined,
    } as any);
    const completion = statusService.complete(owner, projectId, {
      effectiveDate: '2026-11-20',
    });
    await firstLock;
    const creation = service.create(owner, projectId, {
      reportDate: '2026-11-10',
    });
    const result = await Promise.allSettled([completion, creation]);
    expect(result.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(current.status).toBe(Status.completed);
    expect(rows).toHaveLength(0);
  });
  it('makes a backdated pause validate the diary entry committed by an earlier concurrent write', async () => {
    const firstLock = serializeProject();
    const creation = service.create(owner, projectId, {
      reportDate: '2026-11-10',
      deltaCrosses: 5,
    });
    await firstLock;
    const statusService = new EmbroideryStatusService(projects, statuses, {
      lockOwner: async () => undefined,
      assertCanEnterStatus: async () => undefined,
    } as any);
    const pause = statusService.transition(owner, projectId, {
      status: Status.paused,
      effectiveDate: '2026-11-05',
    });
    const result = await Promise.allSettled([creation, pause]);
    expect(result.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(current.status).toBe(Status.inProgress);
    expect(rows).toHaveLength(1);
  });
});
