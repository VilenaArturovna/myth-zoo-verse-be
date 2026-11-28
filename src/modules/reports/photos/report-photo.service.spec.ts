jest.mock('sharp', () =>
  jest.fn(() => {
    const pipeline: any = {
      metadata: jest.fn(async () => ({ format: 'png' })),
      toBuffer: jest.fn(async () => Buffer.from('optimized-webp')),
    };
    for (const method of ['rotate', 'resize', 'webp', 'raw'])
      pipeline[method] = jest.fn(() => pipeline);
    return pipeline;
  }),
);
import { Logger } from '@nestjs/common';
import { Result } from '@libs/utils';
import { UuidVO, S3VO, DateVO } from '@libs/value-objects';
import { ReportEntity, CodeWordEntity, StitchesVO } from '../domain';
import { ReportStatus } from '../types';
import { ReportsUnitOfWork } from '../database/unit-of-work';
import { ReportPhotoService } from './report-photo.service';
import {
  PHOTO_FIELDS,
  thumbnailKeyFor,
  ReportPhotoType as Type,
} from './report-photo.type';
const ID = '00000000-0000-4000-8000-000000000001',
  OWNER = '00000000-0000-4000-8000-000000000002';
const REVIEWER = '00000000-0000-4000-8000-000000000003';
const oldKey = (type: Type) =>
  `reports/${ID}/${type}/00000000-0000-4000-8000-000000000004.png`;
const buffer = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
const file = {
  buffer,
  size: buffer.length,
  mimetype: 'image/png',
  originalname: 'secret-owner-name.png',
};
function fixture(status = ReportStatus.draft) {
  const report = new ReportEntity({
    id: new UuidVO(ID),
    props: {
      userId: new UuidVO(OWNER),
      codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
      status,
      stitchesNormalized: 100,
      stitchesRaw: new StitchesVO({ crosses: 100 }),
      startPhotoKey: new S3VO(oldKey(Type.start)),
      finishPhotoKey: new S3VO(oldKey(Type.finish)),
    },
  });
  const repo = {
    getOneById: jest.fn(async () => Result.ok(report)),
    stagePhotoKeys: jest.fn(async (..._args: any[]) => Result.ok()),
    forgetUnusedPhotoKey: jest.fn(async (..._args: any[]) => Result.ok()),
    savePhotoKey: jest.fn(
      async (_id: any, _owner: any, _type: any, _key: any) => Result.ok(),
    ),
    isPhotoReferenced: jest.fn(async () => Result.ok(false)),
    photoReadSeconds: jest.fn(async (_report: any, _id: any, _seconds: any) =>
      Result.ok(900),
    ),
  };
  const storage = {
    upload: jest.fn(async (..._args: any[]) => undefined),
    delete: jest.fn(async (_key: string) => undefined),
    signedGetUrl: jest.fn(
      async (..._args: any[]) => 'https://temporary.test/url',
    ),
  };
  const uow = new ReportsUnitOfWork(),
    transactions: any[] = [];
  jest.spyOn(uow, 'start').mockImplementation(async () => {
    const id = `tx${transactions.length}`;
    const trx = {
      commit: jest.fn(async () => undefined),
      rollback: jest.fn(async () => undefined),
    };
    (uow as any).transactions.set(id, trx);
    transactions.push(trx);
    return id;
  });
  jest.spyOn(uow, 'getReportRepository').mockReturnValue(repo as any);
  const config = { get: () => ({ maxFileBytes: 1024, signedUrlSeconds: 900 }) };
  const thumbnails = {
    create: jest.fn(async (_original: Buffer) => Buffer.from('thumbnail')),
  };
  const service = new ReportPhotoService(
    uow,
    storage as any,
    config as any,
    thumbnails as any,
  );
  return { service, report, repo, storage, uow, transactions, thumbnails };
}
describe('Report photo orchestration (storage and repositories mocked)', () => {
  beforeEach(() =>
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());
  it.each(Object.values(Type))(
    'uploads original and optional thumbnail with tracked server keys before committing %s',
    async (type) => {
      const f = fixture();
      const result = await f.service.upload(ID, OWNER, type, file);
      expect(result).toEqual({ reportId: ID, type });
      const [key, body, mime] = f.storage.upload.mock.calls[0];
      expect(key).toMatch(
        new RegExp(`^reports/${ID}/${type}/[a-f0-9-]+\\.png$`),
      );
      expect(key).not.toContain('secret-owner-name');
      expect(body).toBe(buffer);
      expect(mime).toBe('image/png');
      expect(f.repo.savePhotoKey).toHaveBeenCalledWith(
        new UuidVO(ID),
        new UuidVO(OWNER),
        type,
        key,
        type === Type.screenshot ? undefined : thumbnailKeyFor(key),
      );
      expect(f.repo.getOneById).toHaveBeenCalledTimes(2);
      expect(f.transactions[2].commit).toHaveBeenCalled();
      expect(f.storage.upload.mock.invocationCallOrder[0]).toBeLessThan(
        f.repo.savePhotoKey.mock.invocationCallOrder[0],
      );
      expect(f.repo.stagePhotoKeys).toHaveBeenCalled();
      expect(f.storage.delete).not.toHaveBeenCalledWith(oldKey(type));
      if (type === Type.screenshot) {
        expect(f.thumbnails.create).not.toHaveBeenCalled();
        expect(f.storage.upload).toHaveBeenCalledTimes(1);
      } else {
        expect(f.thumbnails.create).toHaveBeenCalledWith(buffer);
        expect(f.storage.upload).toHaveBeenNthCalledWith(
          2,
          thumbnailKeyFor(key),
          Buffer.from('thumbnail'),
          'image/webp',
        );
      }
    },
  );
  it('allows replacement in a rejected report without changing its identity or word', async () => {
    const f = fixture(ReportStatus.rejected),
      wordId = f.report.codeWordId.value;
    await f.service.upload(ID, OWNER, Type.start, file);
    expect(f.report.id.value).toBe(ID);
    expect(f.report.codeWordId.value).toBe(wordId);
    expect(f.report.getCopiedProps().status).toBe(ReportStatus.rejected);
  });
  it('denies uploads by another owner before contacting S3', async () => {
    const f = fixture();
    await expect(
      f.service.upload(ID, REVIEWER, Type.start, file),
    ).rejects.toThrow();
    expect(f.storage.upload).not.toHaveBeenCalled();
    expect(f.transactions[0].rollback).toHaveBeenCalled();
  });
  it.each([ReportStatus.pending, ReportStatus.inReview, ReportStatus.approved])(
    'refuses upload in %s',
    async (status) => {
      const f = fixture(status);
      await expect(
        f.service.upload(ID, OWNER, Type.start, file),
      ).rejects.toThrow();
      expect(f.storage.upload).not.toHaveBeenCalled();
      expect(f.repo.savePhotoKey).not.toHaveBeenCalled();
    },
  );
  it('rechecks status after S3 PUT so a late upload cannot overwrite a submitted report', async () => {
    const f = fixture();
    f.storage.upload.mockImplementationOnce(async () => {
      f.report.sendToReview();
    });
    await expect(
      f.service.upload(ID, OWNER, Type.start, file),
    ).rejects.toThrow();
    expect(f.repo.savePhotoKey).not.toHaveBeenCalled();
    expect(f.report.getCopiedProps().status).toBe(ReportStatus.pending);
    expect(f.transactions[2].rollback).toHaveBeenCalled();
    expect(f.storage.delete).toHaveBeenCalledWith(
      f.storage.upload.mock.calls[0][0],
    );
  });
  it('never binds an unsuccessful PUT and attempts deletion of its unique unbound object', async () => {
    const f = fixture();
    f.storage.upload.mockRejectedValue(new Error('S3 failed'));
    await expect(f.service.upload(ID, OWNER, Type.start, file)).rejects.toThrow(
      'S3 failed',
    );
    expect(f.repo.savePhotoKey).not.toHaveBeenCalled();
    expect(f.storage.delete).toHaveBeenCalledWith(
      f.storage.upload.mock.calls[0][0],
    );
    expect(f.storage.delete).not.toHaveBeenCalledWith(oldKey(Type.start));
  });
  it('rolls back a failed binding, verifies it is unreferenced, and cleans only the new object', async () => {
    const f = fixture();
    f.repo.savePhotoKey.mockResolvedValue(
      Result.fail(new Error('DB failed')) as any,
    );
    await expect(
      f.service.upload(ID, OWNER, Type.finish, file),
    ).rejects.toThrow('DB failed');
    expect(f.transactions[2].rollback).toHaveBeenCalled();
    expect(f.repo.isPhotoReferenced).toHaveBeenCalled();
    expect(f.storage.delete).toHaveBeenCalledWith(
      f.storage.upload.mock.calls[0][0],
    );
    expect(f.storage.delete).not.toHaveBeenCalledWith(oldKey(Type.finish));
  });
  it.each([true, 'unavailable'])(
    'keeps the new object when commit may have succeeded or DB verification is unavailable (%s)',
    async (reference) => {
      const f = fixture();
      f.repo.savePhotoKey.mockResolvedValue(
        Result.fail(new Error('commit response lost')) as any,
      );
      f.repo.isPhotoReferenced.mockResolvedValue(
        reference === true
          ? Result.ok(true)
          : (Result.fail(new Error('DB unavailable')) as any),
      );
      await expect(
        f.service.upload(ID, OWNER, Type.start, file),
      ).rejects.toThrow();
      expect(f.storage.delete).not.toHaveBeenCalled();
    },
  );
  it('keeps the original when Sharp fails and never binds an absent thumbnail', async () => {
    const f = fixture();
    f.thumbnails.create.mockRejectedValue(new Error('Sharp failed'));
    await expect(
      f.service.upload(ID, OWNER, Type.start, file),
    ).resolves.toEqual({ reportId: ID, type: Type.start });
    const original = f.storage.upload.mock.calls[0][0];
    expect(f.repo.savePhotoKey).toHaveBeenCalledWith(
      new UuidVO(ID),
      new UuidVO(OWNER),
      Type.start,
      original,
      undefined,
    );
    expect(f.storage.delete).not.toHaveBeenCalledWith(original);
    expect(f.storage.upload).toHaveBeenCalledTimes(1);
  });
  it('keeps the original and its binding when the thumbnail S3 PUT fails', async () => {
    const f = fixture();
    f.storage.upload.mockImplementation(async (key) => {
      if (key.endsWith('.thumb.webp')) throw new Error('S3 failed');
    });
    await expect(
      f.service.upload(ID, OWNER, Type.finish, file),
    ).resolves.toMatchObject({ reportId: ID });
    const original = f.storage.upload.mock.calls[0][0];
    expect(f.repo.savePhotoKey).toHaveBeenCalledWith(
      new UuidVO(ID),
      new UuidVO(OWNER),
      Type.finish,
      original,
      undefined,
    );
    expect(f.storage.delete).toHaveBeenCalledWith(thumbnailKeyFor(original));
    expect(f.storage.delete).not.toHaveBeenCalledWith(original);
  });
  it('leaves a failed temporary deletion tracked for the existing daily job', async () => {
    const f = fixture();
    f.thumbnails.create.mockRejectedValue(new Error('Sharp failed'));
    f.storage.delete.mockRejectedValue(new Error('S3 failed'));
    await f.service.upload(ID, OWNER, Type.start, file);
    expect(f.repo.stagePhotoKeys).toHaveBeenCalled();
    expect(f.repo.forgetUnusedPhotoKey).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'report_photo_cleanup_deferred' }),
    );
  });
  it('gets a signed URL only for the stored key and returns no owner or credentials', async () => {
    const f = fixture();
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const result = await f.service.signedPhoto(ID, REVIEWER, Type.start);
    expect(f.repo.photoReadSeconds).toHaveBeenCalledWith(
      f.report,
      new UuidVO(REVIEWER),
      900,
    );
    expect(f.storage.signedGetUrl).toHaveBeenCalledWith(
      oldKey(Type.start),
      900,
    );
    expect(result).toEqual({
      reportId: ID,
      type: Type.start,
      url: 'https://temporary.test/url',
      expiresIn: 900,
    });
    for (const field of [
      'userId',
      'username',
      'email',
      'reviewerId',
      'key',
      'bucket',
      'credentials',
    ])
      expect(result).not.toHaveProperty(field);
  });
  it('refuses read access without a current owner/reviewer authorization', async () => {
    const f = fixture();
    f.repo.photoReadSeconds.mockResolvedValue(Result.ok(0));
    await expect(
      f.service.signedPhoto(ID, REVIEWER, Type.start),
    ).rejects.toThrow();
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('never signs an arbitrary or foreign report key from legacy data', async () => {
    const f = fixture();
    f.report.update({ startPhotoKey: new S3VO('other-user/private-file') });
    await expect(
      f.service.signedPhoto(ID, OWNER, Type.start),
    ).rejects.toThrow();
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('does not issue a URL if the assignment expires while the access transaction commits', async () => {
    const f = fixture();
    f.repo.photoReadSeconds.mockResolvedValue(Result.ok(300));
    jest
      .spyOn(Date, 'now')
      .mockReturnValueOnce(1000)
      .mockReturnValueOnce(301001);
    await expect(
      f.service.signedPhoto(ID, REVIEWER, Type.start),
    ).rejects.toThrow('Срок доступа истек');
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('returns no URL for an optional screenshot that has not been uploaded', async () => {
    const f = fixture();
    await expect(
      f.service.signedPhoto(ID, OWNER, Type.screenshot),
    ).rejects.toThrow('Фотография не найдена');
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('caps owner URLs to the approved-photo retention deadline even before daily cleanup', async () => {
    const f = fixture(ReportStatus.approved);
    const now = new Date('2026-11-16T10:00:00Z');
    jest.spyOn(Date, 'now').mockReturnValue(+now);
    const report = new ReportEntity({
      id: new UuidVO(ID),
      props: {
        ...f.report.getCopiedProps(),
        approvedAt: new DateVO(new Date(+now - 7 * 86400000 + 42000)),
      },
    });
    f.repo.getOneById.mockResolvedValue(Result.ok(report));
    const response = await f.service.signedPhoto(ID, OWNER, Type.start);
    expect(response.expiresIn).toBe(42);
    expect(f.storage.signedGetUrl).toHaveBeenCalledWith(
      oldKey(Type.start),
      42,
      now,
    );
  });
  it('refuses unknown photo types or missing files', async () => {
    const f = fixture();
    await expect(
      f.service.upload(ID, OWNER, 'unknown' as any, file),
    ).rejects.toThrow();
    await expect(
      f.service.upload(ID, OWNER, Type.start, undefined),
    ).rejects.toThrow();
    expect(f.storage.upload).not.toHaveBeenCalled();
  });
});
