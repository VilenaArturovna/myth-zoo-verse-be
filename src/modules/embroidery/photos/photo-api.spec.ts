import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Reflector } from '@nestjs/core';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@src/common';
import { JwtAccessGuard } from '@modules/auth/guards/jwt-access.guard';
import { Result } from '@libs/utils';
import { EmbroideryModule } from '../embroidery.module';
import {
  PublicEmbroideryProjectDto,
  OwnEmbroideryProjectDto,
} from '../project-view';
import { EmbroideryPhotoController } from './photo.controller';
import { EmbroideryPhotoReadGuard } from './photo-read.guard';
import { CoverUploadDto, CoverTypeDto, EmbroideryCoverType } from './photo.dto';
import {
  coverUploadOptions,
  processUploadOptions,
} from './photo-upload.interceptor';
import { EMBROIDERY_IMAGE_MAX_BYTES } from './photo-image.service';
import {
  embroideryPhotoHandlers,
  UploadEmbroideryCoverHandler,
  GetEmbroideryCoverHandler,
} from './photo.cqrs';

describe('Photo API, multipart limits and optional existing JWT authentication', () => {
  afterEach(() => jest.restoreAllMocks());
  it('makes only photo GETs public and requires the optional existing-strategy guard on them', () => {
    const reflector = new Reflector();
    for (const name of ['cover', 'photos']) {
      expect(
        reflector.get(IS_PUBLIC_KEY, EmbroideryPhotoController.prototype[name]),
      ).toBe(true);
      expect(
        Reflect.getMetadata(
          GUARDS_METADATA,
          EmbroideryPhotoController.prototype[name],
        ),
      ).toContain(EmbroideryPhotoReadGuard);
    }
    for (const name of [
      'uploadCover',
      'changeCover',
      'removeCover',
      'uploadPhoto',
      'removePhoto',
    ])
      expect(
        reflector.get(IS_PUBLIC_KEY, EmbroideryPhotoController.prototype[name]),
      ).toBeUndefined();
    expect(
      reflector.get(IS_PUBLIC_KEY, EmbroideryPhotoController),
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, EmbroideryModule),
    ).toContain(EmbroideryPhotoController);
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, EmbroideryModule),
    ).toEqual(expect.arrayContaining(embroideryPhotoHandlers));
    expect(embroideryPhotoHandlers).toHaveLength(7);
  });
  it('allows tokenless guests but delegates supplied tokens to the existing JWT guard rather than accepting client identity', async () => {
    const guard = new EmbroideryPhotoReadGuard();
    const context = (authorization?: string) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ headers: { authorization } }),
        }),
      }) as any;
    const inherited = jest
      .spyOn(JwtAccessGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    expect(guard.canActivate(context())).toBe(true);
    expect(inherited).not.toHaveBeenCalled();
    await expect(guard.canActivate(context('Bearer valid'))).resolves.toBe(
      true,
    );
    expect(inherited).toHaveBeenCalledTimes(1);
    inherited.mockRejectedValue(new UnauthorizedException());
    await expect(
      guard.canActivate(context('Bearer invalid')),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('allows only manufacturer/personal cover types and requires an explicit type on PATCH', () => {
    expect(validateSync(plainToInstance(CoverUploadDto, {}))).toEqual([]);
    for (const value of ['manufacturer', 'personal'])
      expect(
        validateSync(plainToInstance(CoverTypeDto, { type: value })),
      ).toEqual([]);
    for (const value of ['process', 'bad', null, [], 1]) {
      expect(
        validateSync(plainToInstance(CoverUploadDto, { type: value })).length,
      ).toBeGreaterThan(0);
      expect(
        validateSync(plainToInstance(CoverTypeDto, { type: value })).length,
      ).toBeGreaterThan(0);
    }
    expect(
      validateSync(plainToInstance(CoverTypeDto, {})).length,
    ).toBeGreaterThan(0);
  });
  it('bounds multipart files at 5 MB, permits only the cover type field and never accepts diary/owner metadata', async () => {
    expect(processUploadOptions.limits).toMatchObject({
      fileSize: EMBROIDERY_IMAGE_MAX_BYTES + 1,
      files: 1,
      fields: 0,
      parts: 2,
    });
    expect(coverUploadOptions.limits).toMatchObject({
      fileSize: EMBROIDERY_IMAGE_MAX_BYTES + 1,
      files: 1,
      fields: 1,
      fieldSize: 64,
      parts: 3,
    });
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const input = await pipe.transform(
      {
        type: 'personal',
        ownerId: 'forged',
        entryId: 'forged',
        imageKey: 'reports/secret',
        slot: 4,
      },
      { type: 'body', metatype: CoverUploadDto },
    );
    expect(input).toEqual({ type: 'personal' });
  });
  it('uses session and URL IDs for writes; public GETs use only verified request identity, never query ownership claims', async () => {
    const commands = {
        execute: jest.fn(async (_message: any) => Result.ok('ok')),
      },
      queries = { execute: jest.fn(async (_message: any) => Result.ok(null)) };
    const controller = new EmbroideryPhotoController(
      commands as any,
      queries as any,
    );
    const file = {
      buffer: Buffer.from('image'),
      size: 5,
      mimetype: 'image/png',
    };
    await controller.uploadCover('session-owner', 'project', file, {
      type: EmbroideryCoverType.personal,
    });
    await controller.uploadPhoto('session-owner', 'project', file);
    await controller.changeCover('session-owner', 'project', {
      type: EmbroideryCoverType.manufacturer,
    });
    expect(
      await controller.removeCover('session-owner', 'project'),
    ).toBeUndefined();
    expect(
      await controller.removePhoto('session-owner', 'project', 'photo'),
    ).toBeUndefined();
    expect(
      commands.execute.mock.calls.every(
        ([m]) => m.userId === 'session-owner' && m.projectId === 'project',
      ),
    ).toBe(true);
    await controller.cover('project', { query: { userId: 'forged' } } as any);
    await controller.photos('project', {
      user: { id: 'session-owner' },
    } as any);
    expect(queries.execute.mock.calls[0][0]).toMatchObject({
      projectId: 'project',
      userId: undefined,
    });
    expect(queries.execute.mock.calls[1][0]).toMatchObject({
      projectId: 'project',
      userId: 'session-owner',
    });
  });
  it('does not expose internal object keys even in the legacy owner project card representation', () => {
    const raw = {
      id: 'project',
      title: 'Проект',
      coverId: 'photo',
      coverImageKey: 'private/main.webp',
      coverThumbnailKey: 'private/thumb.webp',
    };
    for (const dto of [
      new PublicEmbroideryProjectDto(raw),
      new OwnEmbroideryProjectDto(raw),
    ]) {
      expect(dto.cover).not.toHaveProperty('imageKey');
      expect(dto.cover).not.toHaveProperty('thumbnailKey');
      expect(dto).not.toHaveProperty('coverImageKey');
      expect(dto).not.toHaveProperty('coverThumbnailKey');
    }
  });
  it('keeps the existing CQRS Result semantics and preserves storage/database errors', async () => {
    const get = new GetEmbroideryCoverHandler({
      cover: async () => null,
    } as any);
    expect((await get.execute({ projectId: 'project' })).unwrap()).toBeNull();
    const error = new Error('S3 unavailable');
    const upload = new UploadEmbroideryCoverHandler({
      upload: async () => {
        throw error;
      },
    } as any);
    const result = await upload.execute({
      userId: 'owner',
      projectId: 'project',
      file: { buffer: Buffer.alloc(1), size: 1 },
      input: {},
    });
    expect(() => result.unwrap()).toThrow(error);
  });
});
