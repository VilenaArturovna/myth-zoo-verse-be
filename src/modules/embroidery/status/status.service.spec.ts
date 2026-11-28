import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EmbroideryStatusService } from './status.service';
import { EmbroideryProjectStatus as Status } from '../types';
import { StatusEvent } from './status-rules';

const owner = 'owner',
  projectId = 'project';
const event = (
  sequence: number,
  previousStatus: Status | null,
  newStatus: Status,
  effectiveDate: string | null,
): StatusEvent => ({
  id: `e${sequence}`,
  projectId,
  sequence,
  previousStatus,
  newStatus,
  effectiveDate,
});
describe('Embroidery status operations', () => {
  let projects: any,
    history: any,
    limits: any,
    service: EmbroideryStatusService,
    current: any,
    events: StatusEvent[],
    reportDates: string[];
  const trx = {};
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T20:00:00Z'));
    current = {
      id: projectId,
      userId: owner,
      title: 'Проект',
      status: Status.inProgress,
      startedAt: '2026-11-01',
      completedAt: null,
      initialCrosses: 200,
      initialMinutes: 90,
      trackingMethod: 'stitches',
    };
    events = [event(0, null, Status.inProgress, '2026-11-01')];
    reportDates = [];
    projects = {
      transaction: jest.fn(async (work) => work(trx)),
      lockOwn: jest.fn(async () => ({ ...current })),
      patch: jest.fn(async (_trx, _id, _owner, patch) =>
        Object.assign(current, patch),
      ),
      one: jest.fn(async () => current),
    };
    history = {
      events: jest.fn(async () => events.map((e) => ({ ...e }))),
      reportDates: jest.fn(async () => reportDates),
      append: jest.fn(async (_trx, entry) => {
        events.push({ id: `e${entry.sequence}`, ...entry });
      }),
      correct: jest.fn(async (_trx, _projectId, eventId, effectiveDate) => {
        events = events.map((e) =>
          e.id === eventId ? { ...e, effectiveDate } : e,
        );
      }),
      ownHistory: jest.fn(async () => events),
    };
    limits = {
      lockOwner: jest.fn(async () => undefined),
      assertCanEnterStatus: jest.fn(async () => undefined),
    };
    service = new EmbroideryStatusService(projects, history, limits);
  });
  afterEach(() => jest.useRealTimers());
  it('starts a planned project on a backdated date with exactly one transition and one original initial event', async () => {
    current.status = Status.planned;
    current.startedAt = null;
    events = [event(0, null, Status.planned, null)];
    await service.transition(owner, projectId, {
      status: Status.inProgress,
      effectiveDate: '2026-11-02',
    });
    expect(projects.patch).toHaveBeenCalledWith(trx, projectId, owner, {
      status: Status.inProgress,
      startedAt: '2026-11-02',
    });
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual(event(0, null, Status.planned, null));
    expect(events[1]).toMatchObject({
      previousStatus: Status.planned,
      newStatus: Status.inProgress,
      effectiveDate: '2026-11-02',
      sequence: 1,
    });
    expect(limits.assertCanEnterStatus).toHaveBeenCalledWith(
      owner,
      Status.inProgress,
      trx,
      projectId,
    );
    expect(limits.lockOwner.mock.invocationCallOrder[0]).toBeLessThan(
      projects.lockOwn.mock.invocationCallOrder[0],
    );
  });
  it('cannot move the first start after an existing first report', async () => {
    current.status = Status.planned;
    current.startedAt = null;
    events = [event(0, null, Status.planned, null)];
    reportDates = ['2026-11-01'];
    await expect(
      service.transition(owner, projectId, {
        status: Status.inProgress,
        effectiveDate: '2026-11-02',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(projects.patch).not.toHaveBeenCalled();
  });
  it.each([Status.paused, Status.abandoned])(
    'resumes from %s without overwriting the original start',
    async (status) => {
      current.status = status;
      events.push(event(1, Status.inProgress, status, '2026-11-05'));
      await service.transition(owner, projectId, {
        status: Status.inProgress,
        effectiveDate: '2026-11-06',
      });
      expect(projects.patch).toHaveBeenCalledWith(trx, projectId, owner, {
        status: Status.inProgress,
      });
      expect(current.startedAt).toBe('2026-11-01');
    },
  );
  it('supports multiple same-day transitions without synthesizing timestamp values', async () => {
    await service.transition(owner, projectId, {
      status: Status.paused,
      effectiveDate: '2026-11-10',
    });
    await service.transition(owner, projectId, {
      status: Status.inProgress,
      effectiveDate: '2026-11-10',
    });
    expect(events.slice(1).map((e) => [e.sequence, e.effectiveDate])).toEqual([
      [1, '2026-11-10'],
      [2, '2026-11-10'],
    ]);
    expect(
      history.append.mock.calls.every(([, e]) => !('effectiveAt' in e)),
    ).toBe(true);
  });
  it('uses the current user calendar day, not server UTC, when no date is supplied', async () => {
    await service.transition(owner, projectId, {
      status: Status.paused,
      timeZone: 'Asia/Omsk',
    });
    expect(events[1].effectiveDate).toBe('2026-11-29');
  });
  it('rejects future and backwards dates before any write', async () => {
    await expect(
      service.transition(owner, projectId, {
        status: Status.paused,
        effectiveDate: '2026-11-29',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.transition(owner, projectId, {
        status: Status.paused,
        effectiveDate: '2026-10-31',
      }),
    ).rejects.toThrow('хронологию');
    expect(history.append).not.toHaveBeenCalled();
    expect(projects.patch).not.toHaveBeenCalled();
  });
  it('uses only the completion endpoint and never permits a planned or repeated transition', async () => {
    await expect(
      service.transition(owner, projectId, { status: Status.completed }),
    ).rejects.toThrow('отдельную');
    await expect(
      service.transition(owner, projectId, { status: Status.inProgress }),
    ).rejects.toThrow(BadRequestException);
    current.status = Status.planned;
    await expect(service.complete(owner, projectId, {})).rejects.toThrow(
      BadRequestException,
    );
    current.status = Status.completed;
    await expect(
      service.transition(owner, projectId, { status: Status.paused }),
    ).rejects.toThrow(BadRequestException);
    await expect(service.complete(owner, projectId, {})).rejects.toThrow(
      BadRequestException,
    );
    expect(projects.patch).not.toHaveBeenCalled();
  });
  it('rejects an incoming transition at the target quota before changing either project or history', async () => {
    limits.assertCanEnterStatus.mockRejectedValue(
      new ConflictException('quota'),
    );
    await expect(
      service.transition(owner, projectId, { status: Status.paused }),
    ).rejects.toThrow('quota');
    expect(projects.patch).not.toHaveBeenCalled();
    expect(history.append).not.toHaveBeenCalled();
  });
  it.each([Status.inProgress, Status.paused, Status.abandoned])(
    'completes from %s regardless of quotas, preserves actual counts, and inserts no diary record',
    async (status) => {
      if (status !== Status.inProgress) {
        current.status = status;
        events.push(event(1, Status.inProgress, status, '2026-11-15'));
      }
      limits.assertCanEnterStatus.mockRejectedValue(
        new Error('quota must not run'),
      );
      reportDates = ['2026-11-02'];
      const result = await service.complete(owner, projectId, {
        effectiveDate: '2026-11-20',
      });
      expect(limits.assertCanEnterStatus).not.toHaveBeenCalled();
      expect(projects.patch).toHaveBeenCalledWith(trx, projectId, owner, {
        status: Status.completed,
        completedAt: '2026-11-20',
        completedYear: null,
        completedMonth: null,
      });
      expect(current.initialCrosses).toBe(200);
      expect(current.initialMinutes).toBe(90);
      expect(result.progressPercentage).toBe(100);
      expect(events.at(-1).newStatus).toBe(Status.completed);
      expect(history.append).toHaveBeenCalledTimes(1);
      expect(projects.patch.mock.calls[0][3]).not.toHaveProperty('entries');
    },
  );
  it('defaults the completion date to the user day and rejects completion before the latest report', async () => {
    reportDates = ['2026-11-25'];
    await expect(
      service.complete(owner, projectId, { effectiveDate: '2026-11-24' }),
    ).rejects.toThrow(BadRequestException);
    await service.complete(owner, projectId, { timeZone: 'Asia/Omsk' });
    expect(current.completedAt).toBe('2026-11-29');
  });
  it('checks event ownership through the project owner and refuses unknown or foreign event IDs', async () => {
    await expect(
      service.correctEvent(owner, projectId, 'foreign-event', {
        effectiveDate: '2026-11-02',
      }),
    ).rejects.toThrow(NotFoundException);
    projects.lockOwn.mockRejectedValue(new NotFoundException());
    await expect(
      service.transition('another', projectId, { status: Status.paused }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.correctEvent('another', projectId, 'e0', {
        effectiveDate: '2026-11-02',
      }),
    ).rejects.toThrow(NotFoundException);
    history.ownHistory.mockRejectedValue(new NotFoundException());
    await expect(service.list('another', projectId)).rejects.toThrow(
      NotFoundException,
    );
    expect(projects.patch).not.toHaveBeenCalled();
    expect(history.correct).not.toHaveBeenCalled();
  });
  it('corrects an initial active event together with the project start, but rejects moving it past a report', async () => {
    await service.correctEvent(owner, projectId, 'e0', {
      effectiveDate: '2026-10-30',
    });
    expect(current.startedAt).toBe('2026-10-30');
    expect(events[0].effectiveDate).toBe('2026-10-30');
    reportDates = ['2026-11-01'];
    await expect(
      service.correctEvent(owner, projectId, 'e0', {
        effectiveDate: '2026-11-02',
      }),
    ).rejects.toThrow(BadRequestException);
  });
  it('corrects dates without changing status/sequence and refuses to move reports into a paused interval', async () => {
    events.push(
      event(1, Status.inProgress, Status.paused, '2026-11-05'),
      event(2, Status.paused, Status.inProgress, '2026-11-10'),
    );
    reportDates = ['2026-11-10'];
    const before = events.map(({ effectiveDate, ...rest }) => rest);
    await service.correctEvent(owner, projectId, 'e1', {
      effectiveDate: '2026-11-06',
    });
    expect(events.map(({ effectiveDate, ...rest }) => rest)).toEqual(before);
    await expect(
      service.correctEvent(owner, projectId, 'e2', {
        effectiveDate: '2026-11-11',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.correctEvent(owner, projectId, 'e1', {
        effectiveDate: '2026-11-12',
      }),
    ).rejects.toThrow('хронологию');
    await expect(
      service.correctEvent(owner, projectId, 'e1', {
        effectiveDate: '2026-11-30',
      }),
    ).rejects.toThrow(BadRequestException);
  });
  it('does not reopen a completed project when correcting an earlier event and directs finish edits to the card API', async () => {
    events.push(
      event(1, Status.inProgress, Status.paused, '2026-11-05'),
      event(2, Status.paused, Status.completed, '2026-11-20'),
    );
    current.status = Status.completed;
    current.completedAt = '2026-11-20';
    await service.correctEvent(owner, projectId, 'e1', {
      effectiveDate: '2026-11-06',
    });
    expect(current.status).toBe(Status.completed);
    expect(projects.patch.mock.calls[0][3]).not.toHaveProperty('status');
    await expect(
      service.correctEvent(owner, projectId, 'e2', {
        effectiveDate: '2026-11-21',
      }),
    ).rejects.toThrow('карточке');
  });
  it('keeps completion card edits consistent with the terminal event and all reports', async () => {
    events.push(event(1, Status.inProgress, Status.completed, '2026-11-20'));
    current.status = Status.completed;
    current.completedAt = '2026-11-20';
    reportDates = ['2026-11-19'];
    await service.correctCompletionDate(trx as any, current, {
      completedAt: '2026-11-21',
      completedYear: null,
      completedMonth: null,
    });
    expect(events.at(-1).effectiveDate).toBe('2026-11-21');
    await expect(
      service.correctCompletionDate(trx as any, current, {
        completedAt: '2026-11-18',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.correctCompletionDate(trx as any, current, {
        completedAt: null,
        completedYear: 2026,
      }),
    ).rejects.toThrow('точная дата');
  });
  it('keeps historical completion dates partial without manufacturing a day or changing status', async () => {
    current.status = Status.completed;
    current.startedAt = null;
    current.completedYear = 2020;
    events = [event(0, null, Status.completed, null)];
    await service.correctCompletionDate(trx as any, current, {
      completedAt: null,
      completedYear: 2020,
      completedMonth: 2,
    });
    expect(history.correct).toHaveBeenCalledWith(trx, projectId, 'e0', null);
    expect(current.status).toBe(Status.completed);
  });
  it('propagates a failed history insert out of the same transaction so PostgreSQL rolls back the status update', async () => {
    history.append.mockRejectedValue(new Error('write failed'));
    await expect(
      service.transition(owner, projectId, { status: Status.paused }),
    ).rejects.toThrow('write failed');
    expect(projects.patch.mock.calls[0][0]).toBe(trx);
    expect(history.append.mock.calls[0][0]).toBe(trx);
  });
  it('serializes concurrent changes before reading current status and never permits a transition out of completed', async () => {
    let tail = Promise.resolve();
    limits.lockOwner.mockImplementation(async (_owner, transaction) => {
      const previous = tail;
      tail = new Promise<void>((resolve) => {
        transaction.release = resolve;
      });
      await previous;
    });
    projects.transaction.mockImplementation(async (work) => {
      const transaction: any = {};
      try {
        return await work(transaction);
      } finally {
        transaction.release?.();
      }
    });
    const result = await Promise.allSettled([
      service.complete(owner, projectId, { effectiveDate: '2026-11-20' }),
      service.transition(owner, projectId, {
        status: Status.paused,
        effectiveDate: '2026-11-20',
      }),
    ]);
    expect(result.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(current.status).toBe(Status.completed);
    expect(events).toHaveLength(2);
    expect(events.at(-1).newStatus).toBe(current.status);
  });
});
