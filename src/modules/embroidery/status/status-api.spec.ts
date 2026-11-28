import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Reflector } from '@nestjs/core';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@src/common';
import { Result } from '@libs/utils';
import { EmbroideryStatusController } from './status.controller';
import { EmbroideryModule } from '../embroidery.module';
import {
  CompleteProjectDto,
  CorrectStatusEventDto,
  TransitionStatusDto,
} from './status.dto';
import {
  embroideryStatusHandlers,
  TransitionEmbroideryStatusHandler,
  CorrectEmbroideryStatusEventHandler,
} from './status.cqrs';
import { EmbroideryProjectStatus as Status } from '../types';

describe('Status DTO, authorization metadata and CQRS', () => {
  it('requires a target status but permits omitted dates and a valid IANA user timezone', () => {
    expect(
      validateSync(plainToInstance(TransitionStatusDto, { status: 'paused' })),
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(CompleteProjectDto, { timeZone: 'Asia/Omsk' }),
      ),
    ).toEqual([]);
    expect(
      validateSync(plainToInstance(TransitionStatusDto, {})).length,
    ).toBeGreaterThan(0);
  });
  it.each([
    { status: 'bad' },
    { status: null },
    { effectiveDate: null },
    { effectiveDate: '2026-02-30' },
    { effectiveDate: '2026-11' },
    { effectiveDate: '2026-11-25T01:00:00Z' },
    { timeZone: 'invalid-zone' },
    { timeZone: null },
    { eventId: 'forged' },
    { sequence: 4 },
  ])('rejects invalid transition input %j', (patch) => {
    expect(
      validateSync(
        plainToInstance(TransitionStatusDto, { status: 'paused', ...patch }),
      ).length,
    ).toBeGreaterThan(0);
  });
  it('requires an actual date for corrections and forbids changing the event identity or state', () => {
    expect(
      validateSync(plainToInstance(CorrectStatusEventDto, {})).length,
    ).toBeGreaterThan(0);
    expect(
      validateSync(
        plainToInstance(CorrectStatusEventDto, { effectiveDate: '2026-11-25' }),
      ),
    ).toEqual([]);
    for (const patch of [
      { status: 'completed' },
      { newStatus: 'completed' },
      { previousStatus: 'planned' },
      { sequence: 3 },
      { projectId: 'forged' },
      { effectiveAt: '2026-11-25T00:00:00Z' },
    ])
      expect(
        validateSync(
          plainToInstance(CorrectStatusEventDto, {
            effectiveDate: '2026-11-25',
            ...patch,
          }),
        ).length,
      ).toBeGreaterThan(0);
  });
  it('keeps every new endpoint protected by the existing global auth guard without role exemptions', () => {
    const reflector = new Reflector();
    expect(
      reflector.get(IS_PUBLIC_KEY, EmbroideryStatusController),
    ).toBeUndefined();
    for (const method of ['transition', 'complete', 'correct', 'history'])
      expect(
        reflector.get(
          IS_PUBLIC_KEY,
          EmbroideryStatusController.prototype[method],
        ),
      ).toBeUndefined();
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, EmbroideryModule),
    ).toContain(EmbroideryStatusController);
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, EmbroideryModule),
    ).toEqual(expect.arrayContaining(embroideryStatusHandlers));
  });
  it('dispatches each operation with session owner and URL IDs and unwraps the established Result type', async () => {
    const commands = {
        execute: jest.fn(async (_command: any) => Result.ok('ok')),
      },
      queries = { execute: jest.fn(async (_query: any) => Result.ok([])) };
    const c = new EmbroideryStatusController(commands as any, queries as any);
    await c.transition('session-owner', 'project', {
      status: Status.paused,
      userId: 'forged',
    } as any);
    await c.complete('session-owner', 'project', {});
    await c.correct('session-owner', 'project', 'event', {
      effectiveDate: '2026-11-25',
    });
    await c.history('session-owner', 'project');
    expect(
      commands.execute.mock.calls.every(
        ([m]) => m.userId === 'session-owner' && m.projectId === 'project',
      ),
    ).toBe(true);
    expect(commands.execute.mock.calls[2][0].eventId).toBe('event');
    expect(queries.execute.mock.calls[0][0]).toEqual({
      userId: 'session-owner',
      projectId: 'project',
    });
  });
  it('propagates CQRS failures as Result errors and preserves service returns', async () => {
    const handler = new TransitionEmbroideryStatusHandler({
      transition: jest.fn(async () => ({ status: 'paused' })),
    } as any);
    expect(
      (
        await handler.execute({
          userId: 'owner',
          projectId: 'project',
          input: { status: Status.paused },
        })
      ).unwrap(),
    ).toEqual({ status: 'paused' });
    const error = new Error('forbidden period');
    const correct = new CorrectEmbroideryStatusEventHandler({
      correctEvent: jest.fn(async () => {
        throw error;
      }),
    } as any);
    const result = await correct.execute({
      userId: 'owner',
      projectId: 'project',
      eventId: 'event',
      input: { effectiveDate: '2026-11-25' },
    });
    expect(() => result.unwrap()).toThrow(error);
  });
});
