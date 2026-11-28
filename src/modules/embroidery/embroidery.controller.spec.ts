import { Reflector } from '@nestjs/core';
import { Result } from '@libs/utils';
import { IS_PUBLIC_KEY } from '@src/common';
import { EmbroideryController } from './embroidery.controller';
import { EmbroideryModule } from './embroidery.module';
import {
  embroideryHandlers,
  CreateEmbroideryProjectHandler,
  GetPublicEmbroideryProjectHandler,
} from './embroidery.cqrs';
import { MODULE_METADATA } from '@nestjs/common/constants';

describe('Embroidery controller and CQRS wiring', () => {
  it('exposes only catalogue and designer reads to guests; all writes/owner routes require the existing global guard', () => {
    const reflector = new Reflector();
    for (const method of ['catalog', 'publicOne', 'designers'])
      expect(
        reflector.get(IS_PUBLIC_KEY, EmbroideryController.prototype[method]),
      ).toBe(true);
    for (const method of [
      'create',
      'patch',
      'my',
      'mySummary',
      'own',
      'createDesigner',
    ])
      expect(
        reflector.get(IS_PUBLIC_KEY, EmbroideryController.prototype[method]),
      ).toBeUndefined();
    expect(reflector.get(IS_PUBLIC_KEY, EmbroideryController)).toBeUndefined();
  });
  it('registers the controller and every command/query handler in the Nest module', () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, EmbroideryModule),
    ).toContain(EmbroideryController);
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, EmbroideryModule),
    ).toEqual(expect.arrayContaining(embroideryHandlers));
    expect(embroideryHandlers).toHaveLength(9);
  });
  it('routes owner operations using the session identity and public reads without a role/owner override', async () => {
    const commands = {
      execute: jest.fn(async (_message: any) => Result.ok('ok')),
    };
    const queries = {
      execute: jest.fn(async (_message: any) => Result.ok('ok')),
    };
    const controller = new EmbroideryController(
      commands as any,
      queries as any,
    );
    await controller.create('session-owner', {
      title: 'Проект',
      ownerId: 'attacker',
    } as any);
    await controller.patch('session-owner', 'project', { title: 'Проект' });
    await controller.own('session-owner', 'project');
    await controller.publicOne('project');
    expect(commands.execute.mock.calls[0][0].userId).toBe('session-owner');
    expect(commands.execute.mock.calls[1][0]).toMatchObject({
      userId: 'session-owner',
      id: 'project',
    });
    expect(queries.execute.mock.calls[0][0]).toEqual({
      userId: 'session-owner',
      id: 'project',
    });
    expect(queries.execute.mock.calls[1][0]).toEqual({ id: 'project' });
  });
  it('uses the established Result contract for success and errors without swallowing access failures', async () => {
    const create = new CreateEmbroideryProjectHandler({
      create: jest.fn(async () => ({ id: 'created' })),
    } as any);
    expect(
      (
        await create.execute({
          userId: 'owner',
          input: { title: 'Проект', trackingMode: 'stitches' as any },
        })
      ).unwrap(),
    ).toEqual({ id: 'created' });
    const error = new Error('private');
    const get = new GetPublicEmbroideryProjectHandler({
      publicOne: jest.fn(async () => {
        throw error;
      }),
    } as any);
    const result = await get.execute({ id: 'private' });
    expect(() => result.unwrap()).toThrow(error);
  });
});
