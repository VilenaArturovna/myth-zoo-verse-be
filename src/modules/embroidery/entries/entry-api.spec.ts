import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@src/common';
import { Result } from '@libs/utils';
import { EmbroideryModule } from '../embroidery.module';
import { EmbroideryEntryController } from './entry.controller';
import {
  CreateEmbroideryEntryDto,
  PatchEmbroideryEntryDto,
  EntryListDto,
  EmbroideryEntryDto,
} from './entry.dto';
import {
  CreateEmbroideryEntryHandler,
  GetEmbroideryEntryHandler,
  embroideryEntryHandlers,
} from './entry.cqrs';
import { EmbroideryTrackingMethod as Mode } from '../types';
import { PublicEmbroideryProjectDto } from '../project-view';
import { percentageUnits } from './percentage-guard';

describe('Diary DTO, response privacy and CQRS endpoints', () => {
  it.each([
    { reportDate: null },
    { reportDate: '2026-11-10T00:00:00Z' },
    { reportDate: '2026-02-29' },
    { deltaCrosses: -1 },
    { deltaHalfCrosses: 1.5 },
    { deltaPetits: '1' },
    { deltaBeads: null },
    { deltaBackstitch: 2147483648 },
    { deltaPercentage: 0.1 },
    { deltaPercentage: '-0.1' },
    { deltaPercentage: '1e-4' },
    { deltaPercentage: '0.00001' },
    { deltaPercentage: null },
    { deltaPercentage: '100000' },
    { minutes: -1 },
    { minutes: 1.5 },
    { minutes: '30' },
    { minutes: 2147483648 },
    { timeZone: 'invalid-zone' },
    { timeZone: null },
  ])('rejects invalid field types/precision %j', (input) => {
    expect(
      validateSync(plainToInstance(CreateEmbroideryEntryDto, input)).length,
    ).toBeGreaterThan(0);
    expect(
      validateSync(plainToInstance(PatchEmbroideryEntryDto, input)).length,
    ).toBeGreaterThan(0);
  });
  it.each([
    {},
    { minutes: null },
    { minutes: 0 },
    { deltaCrosses: 0 },
    { deltaPercentage: '0.0001' },
    { deltaPercentage: '100.0000' },
    { reportDate: '2024-02-29', timeZone: 'Asia/Omsk' },
  ])(
    'accepts optional exact fields without silently injecting PATCH defaults %j',
    (input) => {
      const dto = plainToInstance(PatchEmbroideryEntryDto, input);
      expect(validateSync(dto)).toEqual([]);
      expect(dto).toEqual(input);
    },
  );
  it('uses existing whitelist conventions and strips forged ownership, aggregates and timestamps', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const input = await pipe.transform(
      {
        deltaCrosses: 5,
        userId: 'forged',
        projectId: 'forged',
        id: 'forged',
        role: 'admin',
        createdAt: '2020-01-01',
        updatedAt: '2020-01-01',
        initialCrosses: 10,
        period: 'week',
        totalStitches: 500,
      },
      { type: 'body', metatype: CreateEmbroideryEntryDto },
    );
    expect(input).toEqual({ deltaCrosses: 5 });
  });
  it('validates bounded pagination and converts only query pagination fields', () => {
    const input = plainToInstance(EntryListDto, { page: '2', limit: '24' });
    expect(validateSync(input)).toEqual([]);
    expect(input).toEqual({ page: 2, limit: 24 });
    for (const patch of [
      { page: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { page: 100001 },
    ])
      expect(
        validateSync(plainToInstance(EntryListDto, patch)).length,
      ).toBeGreaterThan(0);
  });
  it('never exposes entries through the catalogue DTO and exposes only relevant deltas in the owner entry DTO', () => {
    const row = {
      id: 'entry',
      reportDate: '2026-11-10',
      deltaCrosses: 5,
      deltaHalfCrosses: 0,
      deltaPetits: 0,
      deltaBeads: 0,
      deltaBackstitch: 0,
      deltaPercentage: '0.1250',
      minutes: null,
      createdAt: new Date('2026-11-10T12:00:00Z'),
      updatedAt: '2026-11-10T12:00:00Z',
      projectId: 'private',
      initialPercentage: '10',
      passwordHash: 'secret',
      arbitraryPrivateField: 'secret',
    };
    const percentage = new EmbroideryEntryDto(row, Mode.percentage),
      counted = new EmbroideryEntryDto(row, Mode.stitches);
    expect(percentage.deltaPercentage).toBe('0.1250');
    expect(percentage).not.toHaveProperty('deltaCrosses');
    expect(counted.deltaCrosses).toBe(5);
    expect(counted).not.toHaveProperty('deltaPercentage');
    expect(percentage.createdAt).toBe('2026-11-10T12:00:00.000Z');
    for (const key of [
      'projectId',
      'initialPercentage',
      'passwordHash',
      'arbitraryPrivateField',
    ])
      expect(percentage).not.toHaveProperty(key);
    const publicCard = new PublicEmbroideryProjectDto({
      id: 'project',
      title: 'Публичный',
      entries: [row],
      minutes: 123,
      initialPercentage: '20',
    });
    expect(publicCard).not.toHaveProperty('entries');
    expect(publicCard).not.toHaveProperty('minutes');
    expect(publicCard).not.toHaveProperty('initialPercentage');
  });
  it('keeps every route protected and registers all five handlers, without role bypasses', () => {
    const reflector = new Reflector();
    expect(
      reflector.get(IS_PUBLIC_KEY, EmbroideryEntryController),
    ).toBeUndefined();
    for (const name of ['create', 'list', 'one', 'update', 'remove'])
      expect(
        reflector.get(IS_PUBLIC_KEY, EmbroideryEntryController.prototype[name]),
      ).toBeUndefined();
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, EmbroideryModule),
    ).toContain(EmbroideryEntryController);
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, EmbroideryModule),
    ).toEqual(expect.arrayContaining(embroideryEntryHandlers));
    expect(embroideryEntryHandlers).toHaveLength(5);
  });
  it('dispatches all operations using session ownership and URL IDs and returns no body for delete', async () => {
    const commands = {
        execute: jest.fn(async (_message: any) => Result.ok('ok')),
      },
      queries = { execute: jest.fn(async (_message: any) => Result.ok('ok')) };
    const controller = new EmbroideryEntryController(
      commands as any,
      queries as any,
    );
    await controller.create('session-owner', 'project', {
      minutes: 0,
      projectId: 'forged',
      userId: 'forged',
    } as any);
    await controller.update('session-owner', 'project', 'entry', {
      minutes: null,
    });
    expect(
      await controller.remove('session-owner', 'project', 'entry', {}),
    ).toBeUndefined();
    await controller.list('session-owner', 'project', { page: 1, limit: 24 });
    await controller.one('session-owner', 'project', 'entry');
    for (const [message] of [
      ...commands.execute.mock.calls,
      ...queries.execute.mock.calls,
    ])
      expect(message).toMatchObject({
        userId: 'session-owner',
        projectId: 'project',
      });
    expect(commands.execute.mock.calls[1][0].entryId).toBe('entry');
    expect(queries.execute.mock.calls[1][0].entryId).toBe('entry');
  });
  it('preserves established Result success and original database errors through CQRS', async () => {
    const query = new GetEmbroideryEntryHandler({
      one: async () => ({ id: 'entry' }),
    } as any);
    expect(
      (
        await query.execute({
          userId: 'owner',
          projectId: 'project',
          entryId: 'entry',
        })
      ).unwrap(),
    ).toEqual({ id: 'entry' });
    const error = Object.assign(new Error('db unavailable'), { code: '08006' });
    const command = new CreateEmbroideryEntryHandler({
      create: async () => {
        throw error;
      },
    } as any);
    const result = await command.execute({
      userId: 'owner',
      projectId: 'project',
      input: {},
    });
    try {
      result.unwrap();
      throw new Error('expected error');
    } catch (caught) {
      expect(caught).toBe(error);
    }
  });
  it('represents decimal percentage units exactly even for sums beyond safe JS integers', () => {
    expect(percentageUnits('0.1') + percentageUnits('0.2')).toBe(
      percentageUnits('0.3'),
    );
    expect(percentageUnits('99.9999') + percentageUnits('0.0001')).toBe(
      1000000n,
    );
    expect(percentageUnits('9007199254740993.0001')).toBe(
      90071992547409930001n,
    );
  });
});
