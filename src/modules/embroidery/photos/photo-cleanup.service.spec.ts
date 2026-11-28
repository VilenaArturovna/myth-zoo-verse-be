import { Logger } from '@nestjs/common';
import { EmbroideryPhotoCleanupService } from './photo-cleanup.service';
import { photoKeys } from './photo-keys';
const projectId = '00000000-0000-4000-8000-000000000001';
const key = photoKeys(
  projectId,
  '00000000-0000-4000-8000-000000000002',
).imageKey;
describe('Durable embroidery file cleanup', () => {
  let repository: any, storage: any, service: EmbroideryPhotoCleanupService;
  beforeEach(() => {
    repository = {
      candidates: jest.fn(async () => [{ key, projectId }]),
      claim: jest.fn(async () => ({ key, projectId, leaseToken: 'lease' })),
      refreshUnused: jest.fn(async () => true),
      finish: jest.fn(async () => undefined),
      release: jest.fn(async () => undefined),
    };
    storage = { delete: jest.fn(async () => undefined) };
    service = new EmbroideryPhotoCleanupService(repository, storage, {
      get: () => ({ enabled: true }),
    } as any);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  it('claims a lease, rechecks references, deletes S3 and only then acknowledges the pending item', async () => {
    await service.clean(projectId);
    expect(repository.refreshUnused.mock.invocationCallOrder[0]).toBeLessThan(
      storage.delete.mock.invocationCallOrder[0],
    );
    expect(storage.delete.mock.invocationCallOrder[0]).toBeLessThan(
      repository.finish.mock.invocationCallOrder[0],
    );
    expect(storage.delete).toHaveBeenCalledWith(key);
  });
  it('does not delete a referenced key and keeps a retryable journal item rather than racing retirement enqueue', async () => {
    repository.refreshUnused.mockResolvedValue(false);
    await service.clean(projectId);
    expect(storage.delete).not.toHaveBeenCalled();
    expect(repository.finish).not.toHaveBeenCalled();
    expect(repository.release).toHaveBeenCalled();
  });
  it('retains failures for safe retry without turning a successful metadata operation into an error', async () => {
    storage.delete.mockRejectedValueOnce(new Error('S3 unavailable'));
    await expect(service.clean(projectId)).resolves.toBeUndefined();
    expect(repository.finish).not.toHaveBeenCalled();
    expect(repository.release).toHaveBeenCalled();
    await service.retryPending();
    expect(repository.finish).toHaveBeenCalledTimes(1);
  });
  it('skips leases claimed by another worker', async () => {
    repository.claim.mockResolvedValue(undefined);
    await service.clean();
    expect(storage.delete).not.toHaveBeenCalled();
  });
  it.each([
    'reports/private/start.jpg',
    'avatars/private/file.webp',
    `embroidery/projects/${projectId}/../../outside`,
    'embroidery/projects/other/file.webp',
  ])('never deletes an unrelated or malformed key %s', async (invalid) => {
    repository.candidates.mockResolvedValue([{ key: invalid, projectId }]);
    await service.clean();
    expect(repository.claim).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });
  it('defers unavailable databases and disables itself when the existing S3 switch is off', async () => {
    repository.candidates.mockRejectedValue(new Error('DB unavailable'));
    await expect(service.clean()).resolves.toBeUndefined();
    repository.candidates.mockClear();
    await new EmbroideryPhotoCleanupService(repository, storage, {
      get: () => ({ enabled: false }),
    } as any).clean();
    expect(repository.candidates).not.toHaveBeenCalled();
  });
});
