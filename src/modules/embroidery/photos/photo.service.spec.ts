import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { EmbroideryPhotoService } from './photo.service';
import { EmbroideryPhotoCleanupService } from './photo-cleanup.service';
import { EmbroideryCoverType, PhotoRecord } from './photo.dto';
import { EmbroideryPhotoType as Type } from '../types';
import { photoKeys } from './photo-keys';

const owner = 'owner',
  projectId = '00000000-0000-4000-8000-000000000001',
  photoId = '00000000-0000-4000-8000-000000000002';
const now = '2026-11-28T12:00:00Z';
const row = (patch: Partial<PhotoRecord> = {}): PhotoRecord => ({
  id: photoId,
  projectId,
  slot: 0,
  type: Type.manufacturer,
  ...photoKeys(projectId, photoId),
  mimeType: 'image/webp',
  width: 2000,
  height: 1000,
  sizeBytes: 5000,
  uploadedAt: now,
  createdAt: now,
  updatedAt: now,
  ...patch,
});
const file = {
  buffer: Buffer.from('encoded input'),
  size: 13,
  mimetype: 'image/png',
  originalname: 'email@example.com.png',
};
describe('Embroidery photo S3 publication lifecycle', () => {
  let repository: any,
    images: any,
    storage: any,
    garbage: any,
    cleanup: any,
    config: any,
    service: EmbroideryPhotoService;
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    config = { get: () => ({ enabled: true, signedUrlSeconds: 900 }) };
    repository = {
      ownerProject: jest.fn(async () => undefined),
      stage: jest.fn(async () => undefined),
      publish: jest.fn(async (_user, _project, values, cover) =>
        row({
          ...values,
          slot: cover ? 0 : 1,
          type: cover ? Type.manufacturer : Type.process,
        }),
      ),
      read: jest.fn(async () => [
        row(),
        row({
          id: '00000000-0000-4000-8000-000000000003',
          ...photoKeys(projectId, '00000000-0000-4000-8000-000000000003'),
          slot: 1,
          type: Type.process,
        }),
      ]),
      changeCover: jest.fn(async (_user, _project, type) => row({ type })),
      remove: jest.fn(async () => undefined),
      detachForPurge: jest.fn(async () => undefined),
    };
    images = {
      prepare: jest.fn(async () => ({
        main: Buffer.from('main'),
        thumbnail: Buffer.from('thumb'),
        width: 2000,
        height: 1000,
        thumbnailWidth: 640,
        thumbnailHeight: 320,
        sourceSizeBytes: 13,
      })),
    };
    storage = {
      upload: jest.fn(async () => undefined),
      signedGetUrl: jest.fn(
        async (key, seconds) =>
          `https://private.example/${key}?expires=${seconds}`,
      ),
      delete: jest.fn(async () => undefined),
    };
    garbage = { abandon: jest.fn(async () => undefined) };
    cleanup = { clean: jest.fn(async () => undefined) };
    service = new EmbroideryPhotoService(
      repository,
      images,
      storage,
      garbage,
      cleanup,
      config,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  it.each([120, 900])(
    'signs a thumbnail from preloaded metadata with a lifetime capped at five minutes (%s)',
    async (seconds) => {
      config.get = () => ({ enabled: true, signedUrlSeconds: seconds });
      const signer = new EmbroideryPhotoService(
        repository,
        images,
        storage,
        garbage,
        cleanup,
        config,
      );
      await signer.thumbnailUrl(row());
      expect(storage.signedGetUrl).toHaveBeenCalledTimes(1);
      expect(storage.signedGetUrl).toHaveBeenCalledWith(
        photoKeys(projectId, photoId).thumbnailKey,
        Math.min(seconds, 300),
      );
      expect(repository.read).not.toHaveBeenCalled();
      expect(images.prepare).not.toHaveBeenCalled();
    },
  );
  it('rejects a full-size or unrelated key instead of signing it as a thumbnail', async () => {
    await expect(
      service.thumbnailUrl(row({ thumbnailKey: row().imageKey })),
    ).rejects.toThrow('Некорректные метаданные фотографии');
    await expect(
      service.thumbnailUrl(
        row({
          thumbnailKey: photoKeys('another-project', photoId).thumbnailKey,
        }),
      ),
    ).rejects.toThrow('Некорректные метаданные фотографии');
    expect(storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('uploads both unique private derivatives before publishing metadata and only then cleans old files', async () => {
    const result = await service.upload(owner, projectId, file, true, {
      type: EmbroideryCoverType.personal,
    });
    expect(images.prepare).toHaveBeenCalledWith(file);
    const [key, main, mime] = storage.upload.mock.calls[0];
    expect(key).toMatch(
      new RegExp(`^embroidery/projects/${projectId}/[a-f0-9-]+\\.webp$`),
    );
    expect(key).not.toMatch(/email|example.com|png/);
    expect(main.toString()).toBe('main');
    expect(mime).toBe('image/webp');
    expect(storage.upload.mock.calls[1][0]).toBe(
      key.replace('.webp', '.thumb.webp'),
    );
    expect(repository.stage.mock.invocationCallOrder[0]).toBeLessThan(
      storage.upload.mock.invocationCallOrder[0],
    );
    expect(storage.upload.mock.invocationCallOrder[1]).toBeLessThan(
      repository.publish.mock.invocationCallOrder[0],
    );
    expect(repository.publish.mock.invocationCallOrder[0]).toBeLessThan(
      cleanup.clean.mock.invocationCallOrder[0],
    );
    expect(repository.publish).toHaveBeenCalledWith(
      owner,
      projectId,
      expect.objectContaining({
        sourceSizeBytes: 13,
        sizeBytes: 4,
        width: 2000,
        height: 1000,
      }),
      true,
      { type: 'personal' },
    );
    expect(result).toMatchObject({ width: 2000, height: 1000, expiresIn: 300 });
    expect(result.url).not.toBe(result.thumbnailUrl);
    for (const key of [
      'imageKey',
      'thumbnailKey',
      'projectId',
      'slot',
      'sourceSizeBytes',
    ])
      expect(result).not.toHaveProperty(key);
  });
  it('never binds an incompletely uploaded replacement or retires its predecessor', async () => {
    let finish: () => void, waiting: () => void;
    const secondPut = new Promise<void>((resolve) => {
      waiting = resolve;
    });
    storage.upload
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => {
        waiting();
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      });
    const pending = service.upload(owner, projectId, file, true);
    await secondPut;
    expect(repository.publish).not.toHaveBeenCalled();
    expect(cleanup.clean).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(repository.publish).toHaveBeenCalledTimes(1);
  });
  it.each([1, 2])(
    'preserves old metadata when S3 PUT number %s fails and schedules both possibly written keys',
    async (put) => {
      const failure = new ServiceUnavailableException('S3 unavailable');
      if (put === 2) storage.upload.mockResolvedValueOnce(undefined);
      storage.upload.mockRejectedValueOnce(failure);
      await expect(service.upload(owner, projectId, file, true)).rejects.toBe(
        failure,
      );
      expect(repository.publish).not.toHaveBeenCalled();
      const [, , token, keys] = repository.stage.mock.calls[0];
      expect(garbage.abandon).toHaveBeenCalledWith(projectId, token, keys);
      expect(cleanup.clean).toHaveBeenCalledWith(projectId);
      expect(storage.delete).not.toHaveBeenCalled();
    },
  );
  it('marks newly uploaded objects for reference-checked cleanup if metadata publication fails', async () => {
    const failure = Object.assign(new Error('database unavailable'), {
      code: '08006',
    });
    repository.publish.mockRejectedValue(failure);
    await expect(service.upload(owner, projectId, file, false)).rejects.toBe(
      failure,
    );
    expect(storage.upload).toHaveBeenCalledTimes(2);
    expect(garbage.abandon).toHaveBeenCalledTimes(1);
    expect(cleanup.clean).toHaveBeenCalledWith(projectId);
  });
  it('does not delete objects after an ambiguous COMMIT when they are referenced by the committed photo', async () => {
    const failure = new Error('commit response lost');
    repository.publish.mockRejectedValue(failure);
    Object.assign(garbage, {
      candidates: jest.fn(async () =>
        repository.stage.mock.calls[0][3].map((key) => ({ key, projectId })),
      ),
      claim: jest.fn(async (key) => ({ key, projectId, leaseToken: 'lease' })),
      refreshUnused: jest.fn(async () => false),
      release: jest.fn(async () => undefined),
    });
    const safeCleanup = new EmbroideryPhotoCleanupService(
      garbage,
      storage,
      config,
    );
    service = new EmbroideryPhotoService(
      repository,
      images,
      storage,
      garbage,
      safeCleanup,
      config,
    );
    await expect(service.upload(owner, projectId, file, true)).rejects.toBe(
      failure,
    );
    expect(storage.delete).not.toHaveBeenCalled();
    expect(garbage.release).toHaveBeenCalledTimes(2);
  });
  it('keeps successfully published photos usable when deleting an older file fails', async () => {
    Object.assign(garbage, {
      candidates: jest.fn(async () => [{ key: row().imageKey, projectId }]),
      claim: jest.fn(async (key) => ({ key, projectId, leaseToken: 'lease' })),
      refreshUnused: jest.fn(async () => true),
      finish: jest.fn(async () => undefined),
      release: jest.fn(async () => undefined),
    });
    storage.delete.mockRejectedValue(
      new ServiceUnavailableException('retry later'),
    );
    const safeCleanup = new EmbroideryPhotoCleanupService(
      garbage,
      storage,
      config,
    );
    service = new EmbroideryPhotoService(
      repository,
      images,
      storage,
      garbage,
      safeCleanup,
      config,
    );
    await expect(
      service.upload(owner, projectId, file, true),
    ).resolves.toHaveProperty('url');
    expect(garbage.finish).not.toHaveBeenCalled();
    expect(garbage.release).toHaveBeenCalledTimes(1);
  });
  it('performs no storage/processing work for another owner or a trashed project and rechecks access at publication', async () => {
    repository.ownerProject.mockRejectedValue(new NotFoundException());
    await expect(
      service.upload('another', projectId, file, true),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(images.prepare).not.toHaveBeenCalled();
    expect(storage.upload).not.toHaveBeenCalled();
    repository.ownerProject.mockResolvedValue(undefined);
    repository.publish.mockRejectedValue(
      new NotFoundException('Moved to trash'),
    );
    await expect(
      service.upload(owner, projectId, file, false),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(garbage.abandon).toHaveBeenCalled();
  });
  it('returns absent cover/empty gallery and refreshes URLs without any encoding or upload', async () => {
    repository.read.mockResolvedValue([]);
    expect(await service.cover(projectId)).toBeNull();
    expect(await service.photos(projectId)).toEqual({ data: [] });
    repository.read.mockResolvedValue([row()]);
    await service.cover(projectId);
    await service.cover(projectId, owner);
    expect(repository.read).toHaveBeenLastCalledWith(projectId, owner);
    expect(storage.signedGetUrl).toHaveBeenCalledWith(row().imageKey, 300);
    expect(images.prepare).not.toHaveBeenCalled();
    expect(storage.upload).not.toHaveBeenCalled();
  });
  it('checks public/private eligibility on every read, serves a distinct main URL and does not expose object keys', async () => {
    const result = await service.photos(projectId);
    expect(repository.read).toHaveBeenCalledWith(projectId, undefined);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].type).toBe(Type.process);
    expect(result.data[0].url).not.toBe(result.data[0].thumbnailUrl);
    expect(result.data[0]).not.toHaveProperty('imageKey');
    repository.read.mockRejectedValue(new NotFoundException());
    storage.signedGetUrl.mockClear();
    await expect(service.cover(projectId, 'another')).rejects.toThrow(
      NotFoundException,
    );
    expect(storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('never signs corrupted bindings pointing at report/avatar files or another project', async () => {
    repository.read.mockResolvedValue([
      row({ imageKey: 'reports/secret/main.jpg' }),
    ]);
    await expect(service.cover(projectId)).rejects.toMatchObject({
      status: 500,
    });
    expect(storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('changes cover type without re-encoding, and performs explicit removal/purge only through repository ownership checks', async () => {
    expect(
      (
        await service.changeCover(
          owner,
          projectId,
          EmbroideryCoverType.personal,
        )
      ).type,
    ).toBe(Type.personal);
    expect(images.prepare).not.toHaveBeenCalled();
    expect(storage.upload).not.toHaveBeenCalled();
    await service.removeCover(owner, projectId);
    await service.removePhoto(owner, projectId, photoId);
    await service.purgeProjectPhotos(owner, projectId);
    expect(repository.remove).toHaveBeenCalledWith(owner, projectId);
    expect(repository.remove).toHaveBeenCalledWith(owner, projectId, photoId);
    expect(repository.detachForPurge).toHaveBeenCalledWith(owner, projectId);
    expect(cleanup.clean).toHaveBeenCalledTimes(3);
  });
  it('keeps existing storage configuration/provider and refuses uploads if storage is disabled', async () => {
    const disabled = new EmbroideryPhotoService(
      repository,
      images,
      storage,
      garbage,
      cleanup,
      { get: () => ({ enabled: false }) } as any,
    );
    await expect(
      disabled.upload(owner, projectId, file, true),
    ).rejects.toMatchObject({ status: 503 });
    expect(storage.upload).not.toHaveBeenCalled();
  });
});
