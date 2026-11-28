import { Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { SCHEDULE_CRON_OPTIONS } from '@nestjs/schedule/dist/schedule.constants';
import { ReportPhotoCleanupService } from './report-photo-cleanup.service';
import { PhotoCleanupClaim } from './report-photo-cleanup.repository';
import {
  PHOTO_FIELDS,
  thumbnailKeyFor,
  ReportPhotoType as Type,
} from './report-photo.type';
const ID = '00000000-0000-4000-8000-000000000001';
const key = (type: Type) =>
  `reports/${ID}/${type}/00000000-0000-4000-8000-000000000002.png`;
function fixture(enabled = true) {
  const state: any = {
    id: ID,
    photoCleanupToken: 'lease',
    startPhotoKey: key(Type.start),
    finishPhotoKey: key(Type.finish),
    sagaScreenshotKey: key(Type.screenshot),
    status: 'approved',
    stitchesNormalized: 137,
    history: ['approved'],
    grants: [137],
    totalStitches: 1000,
  };
  const repo = {
    findBatch: jest.fn(async (after?: string, _limit?: number) =>
      after ? [] : [{ id: ID }],
    ),
    claim: jest.fn(
      async (_id: string): Promise<PhotoCleanupClaim | undefined> => ({
        ...state,
      }),
    ),
    refreshFile: jest.fn(
      async (_claim: any, _type: Type, _key: string) => true,
    ),
    clearKey: jest.fn(async (_claim: any, field: any, _key: string) => {
      state[PHOTO_FIELDS[field] ?? field] = null;
      return true;
    }),
    refreshUnused: jest.fn(async (..._args: any[]) => true),
    clearUnused: jest.fn(async (_claim: any, key: string) => {
      delete state.photoCleanupKeys[key];
      return true;
    }),
    release: jest.fn(async (_claim: any) => undefined),
  };
  const storage = { delete: jest.fn(async (_key: string) => undefined) };
  const service = new ReportPhotoCleanupService(
    repo as any,
    storage as any,
    { get: () => ({ enabled }) } as any,
  );
  return { service, repo, storage, state };
}
describe('Daily report photo cleanup (no database or S3)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  it('runs once per day in UTC without overlapping local jobs', () => {
    expect(
      Reflect.getMetadata(
        SCHEDULE_CRON_OPTIONS,
        ReportPhotoCleanupService.prototype.cleanExpiredPhotos,
      ),
    ).toMatchObject({
      cronTime: CronExpression.EVERY_DAY_AT_3AM,
      timeZone: 'UTC',
      waitForCompletion: true,
    });
  });
  it('deletes all three objects before clearing each exact key, preserving reports, history and grants', async () => {
    const f = fixture();
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete.mock.calls.map(([k]) => k)).toEqual(
      Object.values(Type).map(key),
    );
    expect(f.repo.clearKey).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 3; i++) {
      expect(f.repo.refreshFile.mock.invocationCallOrder[i]).toBeLessThan(
        f.storage.delete.mock.invocationCallOrder[i],
      );
      expect(f.storage.delete.mock.invocationCallOrder[i]).toBeLessThan(
        f.repo.clearKey.mock.invocationCallOrder[i],
      );
    }
    expect(f.state).toMatchObject({
      status: 'approved',
      stitchesNormalized: 137,
      history: ['approved'],
      grants: [137],
      totalStitches: 1000,
      startPhotoKey: null,
      finishPhotoKey: null,
      sagaScreenshotKey: null,
    });
    expect(f.repo.release).toHaveBeenCalledTimes(1);
    expect(f.repo.findBatch).toHaveBeenNthCalledWith(2, ID, 25);
  });
  it('retains only the failed file and retries it on the next run', async () => {
    const f = fixture();
    f.storage.delete.mockImplementation(async (k) => {
      if (k === key(Type.finish)) throw new Error('S3 failed');
    });
    await f.service.cleanExpiredPhotos();
    expect(f.state.startPhotoKey).toBeNull();
    expect(f.state.sagaScreenshotKey).toBeNull();
    expect(f.state.finishPhotoKey).toBe(key(Type.finish));
    f.storage.delete.mockResolvedValue(undefined);
    f.storage.delete.mockClear();
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).toHaveBeenCalledTimes(1);
    expect(f.storage.delete).toHaveBeenCalledWith(key(Type.finish));
    expect(f.state.finishPhotoKey).toBeNull();
  });
  it('keeps a key after a DB failure even if S3 deletion succeeded; a later retry is safe', async () => {
    const f = fixture();
    f.repo.clearKey.mockRejectedValueOnce(new Error('DB failed'));
    await f.service.cleanExpiredPhotos();
    expect(f.state.startPhotoKey).toBe(key(Type.start));
    f.storage.delete.mockClear();
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).toHaveBeenCalledWith(key(Type.start));
    expect(f.state.startPhotoKey).toBeNull();
  });
  it('does not delete an object when its saved key/lease is no longer current', async () => {
    const f = fixture();
    f.repo.refreshFile.mockResolvedValue(false);
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).not.toHaveBeenCalled();
    expect(f.repo.clearKey).not.toHaveBeenCalled();
  });
  it('does not let a stale worker clear keys after losing the lease', async () => {
    const f = fixture();
    f.repo.clearKey.mockResolvedValue(false);
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).toHaveBeenCalledTimes(1);
    expect(f.state.startPhotoKey).toBe(key(Type.start));
  });
  it('skips a candidate claimed concurrently by another instance', async () => {
    const f = fixture();
    f.repo.claim.mockResolvedValue(undefined);
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).not.toHaveBeenCalled();
    expect(f.repo.release).not.toHaveBeenCalled();
  });
  it('never deletes a key belonging to another report', async () => {
    const f = fixture();
    const foreign = 'reports/foreign/start/file.png';
    f.state.startPhotoKey = foreign;
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).not.toHaveBeenCalledWith(foreign);
    expect(f.state.startPhotoKey).toBe(foreign);
  });
  it('handles reports with no screenshot and an already completed retry', async () => {
    const f = fixture();
    f.state.sagaScreenshotKey = null;
    await f.service.cleanExpiredPhotos();
    f.storage.delete.mockClear();
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete).not.toHaveBeenCalled();
  });
  it('cleans thumbnail objects independently and retries only the failed object', async () => {
    const f = fixture();
    f.state.startThumbnailKey = thumbnailKeyFor(key(Type.start));
    f.state.finishThumbnailKey = thumbnailKeyFor(key(Type.finish));
    f.storage.delete.mockImplementation(async (k) => {
      if (k === f.state.finishThumbnailKey) throw new Error('S3 failed');
    });
    await f.service.cleanExpiredPhotos();
    expect(f.state.startPhotoKey).toBeNull();
    expect(f.state.startThumbnailKey).toBeNull();
    expect(f.state.finishPhotoKey).toBeNull();
    const failed = f.state.finishThumbnailKey;
    expect(failed).toBeTruthy();
    f.storage.delete.mockReset().mockResolvedValue(undefined);
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete.mock.calls).toEqual([[failed]]);
    expect(f.state.finishThumbnailKey).toBeNull();
  });
  it('uses the same daily lease for abandoned uploads and replacements, including editable reports', async () => {
    const f = fixture();
    f.state.status = 'draft';
    const unused = thumbnailKeyFor(key(Type.finish));
    f.state.photoCleanupKeys = { [unused]: '2026-11-15T00:00:00Z' };
    f.repo.refreshFile.mockResolvedValue(false);
    await f.service.cleanExpiredPhotos();
    expect(f.storage.delete.mock.calls).toEqual([[unused]]);
    expect(f.repo.clearUnused).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID }),
      unused,
    );
    expect(f.state.photoCleanupKeys).toEqual({});
    expect(f.state.startPhotoKey).toBe(key(Type.start));
  });
  it('does nothing with disabled S3 and never marks photos deleted', async () => {
    const f = fixture(false);
    await f.service.cleanExpiredPhotos();
    expect(f.repo.findBatch).not.toHaveBeenCalled();
    expect(f.storage.delete).not.toHaveBeenCalled();
    expect(f.repo.clearKey).not.toHaveBeenCalled();
  });
  it('handles DB failures without logging credentials, signed URLs or raw provider errors', async () => {
    const f = fixture();
    f.repo.findBatch.mockRejectedValue(new Error('secret presigned-url'));
    await expect(f.service.cleanExpiredPhotos()).resolves.toBeUndefined();
    expect(Logger.prototype.error).toHaveBeenCalledWith({
      event: 'report_photo_cleanup_batch_failed',
    });
  });
  it('leaves a failed release recoverable through the expiring lease', async () => {
    const f = fixture();
    f.repo.release.mockRejectedValue(new Error('DB failed'));
    await f.service.cleanExpiredPhotos();
    expect(Logger.prototype.warn).toHaveBeenCalledWith({
      event: 'report_photo_cleanup_release_failed',
      reportId: ID,
    });
  });
});
