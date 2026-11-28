import { BadRequestException, ConflictException } from '@nestjs/common';
import { EmbroideryProjectStatus as Status } from '../types';
import {
  ALLOWED_TRANSITIONS,
  assertTransition,
  assertDiaryActionAllowed,
  assertHistory,
  isActiveCalendarDay,
  StatusEvent,
  StatusProject,
} from './status-rules';
import { calendarToday } from './calendar';
import { checkDate } from '../project-rules';

const projectId = 'project';
const event = (
  sequence: number,
  previousStatus: Status | null,
  newStatus: Status,
  effectiveDate: string | null,
): StatusEvent => ({
  id: `event-${sequence}`,
  projectId,
  sequence,
  previousStatus,
  newStatus,
  effectiveDate,
});
const history = [
  event(0, null, Status.planned, null),
  event(1, Status.planned, Status.inProgress, '2026-11-01'),
  event(2, Status.inProgress, Status.paused, '2026-11-05'),
  event(3, Status.paused, Status.inProgress, '2026-11-10'),
  event(4, Status.inProgress, Status.abandoned, '2026-11-12'),
  event(5, Status.abandoned, Status.inProgress, '2026-11-15'),
];
const active: StatusProject = {
  id: projectId,
  status: Status.inProgress,
  startedAt: '2026-11-01',
};
const allowed: Record<Status, Status[]> = {
  planned: [Status.inProgress],
  inProgress: [Status.paused, Status.abandoned, Status.completed],
  paused: [Status.inProgress, Status.abandoned, Status.completed],
  abandoned: [Status.inProgress, Status.paused, Status.completed],
  completed: [],
};
describe('Embroidery transition and calendar rules', () => {
  beforeEach(() =>
    jest.useFakeTimers().setSystemTime(new Date('2026-11-28T20:00:00Z')),
  );
  afterEach(() => jest.useRealTimers());
  it.each(
    Object.values(Status).flatMap((from) =>
      Object.values(Status).map((to) => [from, to]),
    ),
  )('%s → %s matches the agreed transition matrix', (from, to) => {
    if (allowed[from].includes(to))
      expect(() => assertTransition(from, to)).not.toThrow();
    else expect(() => assertTransition(from, to)).toThrow(BadRequestException);
  });
  it('includes all five statuses and has no path out of completion', () => {
    expect(Object.keys(ALLOWED_TRANSITIONS)).toHaveLength(5);
    expect(ALLOWED_TRANSITIONS.completed).toEqual([]);
  });
  it.each([
    ['2026-10-31', false],
    ['2026-11-01', true],
    ['2026-11-04', true],
    ['2026-11-05', true],
    ['2026-11-06', false],
    ['2026-11-09', false],
    ['2026-11-10', true],
    ['2026-11-12', true],
    ['2026-11-13', false],
    ['2026-11-15', true],
  ] as const)('interprets calendar day %s as active=%s', (day, expected) => {
    expect(isActiveCalendarDay(active, history, day)).toBe(expected);
    if (expected)
      expect(() =>
        assertDiaryActionAllowed(active, history, day),
      ).not.toThrow();
    else
      expect(() => assertDiaryActionAllowed(active, history, day)).toThrow(
        BadRequestException,
      );
  });
  it('uses every same-day transition in sequence and the final state for the following day', () => {
    const events = [
      event(0, null, Status.inProgress, '2026-11-01'),
      event(1, Status.inProgress, Status.paused, '2026-11-05'),
      event(2, Status.paused, Status.inProgress, '2026-11-05'),
      event(3, Status.inProgress, Status.abandoned, '2026-11-05'),
    ];
    const stopped = { ...active, status: Status.abandoned };
    expect(isActiveCalendarDay(stopped, events, '2026-11-05')).toBe(true);
    expect(isActiveCalendarDay(stopped, events, '2026-11-06')).toBe(false);
    expect(() => assertHistory(stopped, events, ['2026-11-05'])).not.toThrow();
  });
  it.each([Status.planned, Status.paused, Status.abandoned, Status.completed])(
    'blocks every diary action in the current state %s even on a historically active day',
    (status) => {
      expect(() =>
        assertDiaryActionAllowed({ ...active, status }, history, '2026-11-02'),
      ).toThrow(ConflictException);
    },
  );
  it('blocks trash and future report dates', () => {
    expect(() =>
      assertDiaryActionAllowed(
        { ...active, deletedAt: '2026-11-20' },
        history,
        '2026-11-02',
      ),
    ).toThrow(ConflictException);
    expect(() =>
      assertDiaryActionAllowed(active, history, '2026-11-30'),
    ).toThrow(BadRequestException);
  });
  it('validates complete chronology without invalidating historical reports merely because the current state is paused', () => {
    const events = history.slice(0, 3);
    expect(() =>
      assertHistory({ ...active, status: Status.paused }, events, [
        '2026-11-02',
        '2026-11-05',
      ]),
    ).not.toThrow();
    expect(() =>
      assertHistory({ ...active, status: Status.paused }, events, [
        '2026-11-06',
      ]),
    ).toThrow(BadRequestException);
  });
  it('rejects a correction that moves a pause/resume over an existing diary day', () => {
    const revised = history.map((e) =>
      e.sequence === 3 ? { ...e, effectiveDate: '2026-11-11' } : e,
    );
    expect(() => assertHistory(active, history, ['2026-11-10'])).not.toThrow();
    expect(() => assertHistory(active, revised, ['2026-11-10'])).toThrow(
      BadRequestException,
    );
  });
  it('rejects reordered dates, invalid chains, current status mismatches and date/start mismatches', () => {
    const backwards = history.map((e) =>
      e.sequence === 3 ? { ...e, effectiveDate: '2026-11-04' } : e,
    );
    expect(() => assertHistory(active, backwards, [])).toThrow('хронологию');
    expect(() =>
      assertHistory(
        active,
        history.map((e) => (e.sequence === 2 ? { ...e, sequence: 10 } : e)),
        [],
      ),
    ).toThrow(ConflictException);
    expect(() =>
      assertHistory(
        active,
        history.map((e) =>
          e.sequence === 2 ? { ...e, previousStatus: Status.abandoned } : e,
        ),
        [],
      ),
    ).toThrow(ConflictException);
    expect(() =>
      assertHistory({ ...active, status: Status.completed }, history, []),
    ).toThrow(ConflictException);
    expect(() =>
      assertHistory({ ...active, startedAt: '2026-11-02' }, history, []),
    ).toThrow(ConflictException);
    expect(() => assertHistory(active, [], [])).toThrow(ConflictException);
  });
  it('permits a past first start for an undated planned project created today', () => {
    expect(() => assertHistory(active, history.slice(0, 2), [])).not.toThrow();
  });
  it('checks completion against the start, the last report and the prior event without changing measured progress', () => {
    const events = [
      ...history,
      event(6, Status.inProgress, Status.completed, '2026-11-20'),
    ];
    const done = {
      ...active,
      status: Status.completed,
      completedAt: '2026-11-20',
    };
    expect(() => assertHistory(done, events, ['2026-11-20'])).not.toThrow();
    expect(() => assertHistory(done, events, ['2026-11-21'])).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertHistory({ ...done, completedAt: '2026-11-19' }, events, []),
    ).toThrow(ConflictException);
    expect(() => assertDiaryActionAllowed(done, events, '2026-11-02')).toThrow(
      ConflictException,
    );
  });
  it('supports undated historical completed projects and does not pretend their partial date has a day', () => {
    const events = [event(0, null, Status.completed, null)];
    expect(() =>
      assertHistory(
        {
          id: projectId,
          status: Status.completed,
          completedYear: 2020,
          completedMonth: 2,
        },
        events,
        [],
      ),
    ).not.toThrow();
    expect(() =>
      assertHistory({ id: projectId, status: Status.completed }, events, [
        '2020-02-01',
      ]),
    ).toThrow(BadRequestException);
  });
  it('keeps dates independent from host timezone and respects the supplied user timezone at midnight boundaries', () => {
    const now = new Date('2026-11-28T20:00:00Z');
    expect(calendarToday('Asia/Omsk', now)).toBe('2026-11-29');
    expect(calendarToday('UTC', now)).toBe('2026-11-28');
    expect(calendarToday('America/Los_Angeles', now)).toBe('2026-11-28');
    expect(() =>
      checkDate('2026-11-29', false, now, 'Asia/Omsk'),
    ).not.toThrow();
    expect(() => checkDate('2026-11-29', false, now, 'UTC')).toThrow(
      BadRequestException,
    );
    expect(() => calendarToday('invalid-zone')).toThrow(BadRequestException);
    expect(() => checkDate('2026-02-29')).toThrow(BadRequestException);
    expect(() => checkDate('2026-11-28T00:00:00Z')).toThrow(
      BadRequestException,
    );
  });
});
