import { performance } from 'perf_hooks';
import { ReportGalleryService } from './report-gallery.service';
import { ReportGalleryItemDto } from './report-gallery.dto';
import {
  thumbnailKeyFor,
  ReportPhotoType as Type,
} from '../photos/report-photo.type';
const NOW = new Date('2026-11-16T10:00:00Z'),
  DAY = 86400000;
const ID = '00000000-0000-4000-8000-000000000001';
const key = (type: Type) =>
  `reports/${ID}/${type}/00000000-0000-4000-8000-000000000002.png`;
function fixture(enabled = true, overrides: any = {}) {
  const row = {
    id: ID,
    authorId: '00000000-0000-4000-8000-000000000003',
    authorUsername: 'Автор',
    reviewerUsername: 'Проверяющий',
    codeWord: 'Роза',
    createdAt: new Date(+NOW - 2 * DAY),
    submittedAt: new Date(+NOW - DAY),
    approvedAt: new Date(+NOW - DAY),
    stitchesRaw: {
      crosses: 100,
      halfCrosses: 1,
      backstitch: 2,
      petits: 3,
      beads: 4,
    },
    stitchesNormalized: 107,
    startPhotoKey: key(Type.start),
    finishPhotoKey: key(Type.finish),
    sagaScreenshotKey: key(Type.screenshot),
    ...overrides,
  };
  const snapshot = { now: NOW, rows: [row], total: 1 };
  const dao = {
    page: jest.fn(async (..._args: any[]) => snapshot),
    one: jest.fn(async (_id: string) => snapshot),
  };
  const storage = {
    signedGetUrl: jest.fn(
      async (key: string, _ttl: number, _date?: Date) =>
        `https://signed.test/${key}`,
    ),
  };
  const service = new ReportGalleryService(
    dao as any,
    storage as any,
    { get: () => ({ enabled, signedUrlSeconds: 900 }) } as any,
  );
  return { row, snapshot, dao, storage, service };
}
describe('Public anonymous gallery', () => {
  beforeEach(() => jest.spyOn(performance, 'now').mockReturnValue(0));
  afterEach(() => jest.restoreAllMocks());
  it('signs the three stored images after the read DAO completes, using the DB time as signing date', async () => {
    const f = fixture(),
      response = await f.service.page(2, 10);
    expect(f.dao.page).toHaveBeenCalledWith(2, 10, undefined);
    expect(response).toMatchObject({ page: 2, limit: 10, total: 1 });
    expect(f.storage.signedGetUrl).toHaveBeenCalledTimes(3);
    expect(f.storage.signedGetUrl).toHaveBeenCalledWith(
      key(Type.start),
      900,
      NOW,
    );
    expect(response.data[0]).toBeInstanceOf(ReportGalleryItemDto);
  });
  it('constructs an exact public allowlist even if an internal row contains sensitive fields', async () => {
    const f = fixture(true, {
      userId: 'private',
      reviewerId: 'private',
      reviewAssignmentId: 'private',
      username: 'private',
      email: 'private',
      firstName: 'private',
      role: 'private',
      tgId: 'private',
      telegramId: 'private',
      userComment: 'private',
      reviewerComment: 'private',
      history: ['private'],
      codeWordId: 'private',
      photoCleanupToken: 'private',
    });
    const item = await f.service.one(ID);
    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'authorId',
        'authorUsername',
        'reviewerUsername',
        'codeWord',
        'createdAt',
        'submittedAt',
        'approvedAt',
        'crosses',
        'halfCrosses',
        'backstitch',
        'petits',
        'beads',
        'stitchesNormalized',
        'startPhotoUrl',
        'finishPhotoUrl',
        'sagaScreenshotUrl',
      ].sort(),
    );
    expect(JSON.stringify(item)).not.toContain('private');
    expect(item).not.toHaveProperty('startPhotoKey');
    expect(item).not.toHaveProperty('finishPhotoKey');
  });
  it('uses only stored thumbnails in the list and originals in detail, without generating/backfilling', async () => {
    const f = fixture(true, {
      startThumbnailKey: thumbnailKeyFor(key(Type.start)),
      finishThumbnailKey: thumbnailKeyFor(key(Type.finish)),
    });
    const list = await f.service.page();
    const detail = await f.service.one(ID);
    expect(list.data[0].startThumbnailUrl).toContain('.thumb.webp');
    expect(list.data[0].finishThumbnailUrl).toContain('.thumb.webp');
    expect(list.data[0].startPhotoUrl).toBe(list.data[0].startThumbnailUrl);
    expect(detail.startPhotoUrl).not.toContain('.thumb.webp');
    expect(detail.finishPhotoUrl).not.toContain('.thumb.webp');
    expect(detail).not.toHaveProperty('startThumbnailKey');
    expect(f.storage).not.toHaveProperty('upload');
  });
  it('falls back to original URLs for old photos or an unrelated thumbnail binding', async () => {
    const f = fixture(true, { startThumbnailKey: 'arbitrary/file.thumb.webp' });
    const item = (await f.service.page()).data[0];
    expect(item.startThumbnailUrl).toBe(
      `https://signed.test/${key(Type.start)}`,
    );
    expect(item.finishThumbnailUrl).toBe(
      `https://signed.test/${key(Type.finish)}`,
    );
    expect(f.storage.signedGetUrl).not.toHaveBeenCalledWith(
      'arbitrary/file.thumb.webp',
      expect.anything(),
      expect.anything(),
    );
  });
  it('forwards the UUID author filter with pagination and retains the filtered total', async () => {
    const f = fixture();
    f.snapshot.total = 42;
    const authorId = f.row.authorId;
    expect(await f.service.page(2, 10, authorId)).toMatchObject({
      page: 2,
      limit: 10,
      total: 42,
    });
    expect(f.dao.page).toHaveBeenCalledWith(2, 10, authorId);
    await expect(f.service.page(1, 20, 'bad-uuid')).rejects.toMatchObject({
      status: 400,
    });
  });
  it('reflects current DAO nicknames on every request and handles a missing user safely', async () => {
    const f = fixture();
    expect(await f.service.one(ID)).toMatchObject({
      authorUsername: 'Автор',
      reviewerUsername: 'Проверяющий',
    });
    f.row.authorUsername = 'Новый_ник';
    f.row.reviewerUsername = null;
    expect(await f.service.one(ID)).toMatchObject({
      authorUsername: 'Новый_ник',
      reviewerUsername: null,
    });
  });
  it('caps the URL lifetime by the remaining seven-day window', async () => {
    const f = fixture(true, { approvedAt: new Date(+NOW - 7 * DAY + 42000) });
    await f.service.one(ID);
    expect(f.storage.signedGetUrl).toHaveBeenCalledWith(
      key(Type.start),
      42,
      NOW,
    );
  });
  it.each([0, -1])(
    'excludes an expired report before the daily cleanup runs (remaining=%s)',
    async (remaining) => {
      const f = fixture(true, {
        approvedAt: new Date(+NOW - 7 * DAY + remaining),
      });
      expect((await f.service.page()).data).toEqual([]);
      await expect(f.service.one(ID)).rejects.toMatchObject({ status: 404 });
      expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
    },
  );
  it('drops URLs that expire while signing, including short configured lifetimes', async () => {
    const f = fixture();
    let elapsed = 0;
    jest.mocked(performance.now).mockImplementation(() => elapsed);
    f.storage.signedGetUrl.mockImplementation(async () => {
      elapsed = 901000;
      return 'temporary-url';
    });
    expect((await f.service.page()).data).toEqual([]);
  });
  it('rechecks early entries after signing later entries', async () => {
    const f = fixture();
    f.snapshot.rows = [f.row, { ...f.row }];
    let elapsed = 0,
      calls = 0;
    jest.mocked(performance.now).mockImplementation(() => elapsed);
    f.storage.signedGetUrl.mockImplementation(async () => {
      if (++calls > 3) elapsed = 901000;
      return 'temporary-url';
    });
    expect((await f.service.page()).data).toEqual([]);
  });
  it.each(['startPhotoKey', 'finishPhotoKey'])(
    'never signs a report without a valid %s binding',
    async (field) => {
      const f = fixture(true, { [field]: undefined });
      expect((await f.service.page()).data).toEqual([]);
      expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
    },
  );
  it('omits an absent or foreign optional screenshot without exposing a key', async () => {
    for (const screenshot of [null, 'reports/foreign/file.png']) {
      const f = fixture(true, { sagaScreenshotKey: screenshot });
      const item = await f.service.one(ID);
      expect(item).not.toHaveProperty('sagaScreenshotUrl');
      expect(f.storage.signedGetUrl).toHaveBeenCalledTimes(2);
    }
  });
  it('returns 404 for any ID absent from the approved, unexpired DAO result', async () => {
    const f = fixture();
    f.snapshot.rows = [];
    await expect(f.service.one(ID)).rejects.toMatchObject({ status: 404 });
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it.each([
    [0, 20],
    [1, 0],
    [1, 51],
    [1.5, 20],
    [100001, 20],
  ])('rejects invalid pagination page=%s limit=%s', async (page, limit) => {
    const f = fixture();
    await expect(f.service.page(page, limit)).rejects.toMatchObject({
      status: 400,
    });
    expect(f.dao.page).not.toHaveBeenCalled();
  });
  it('fails with a controlled 503 when S3 is disabled, without querying or signing', async () => {
    const f = fixture(false);
    await expect(f.service.page()).rejects.toMatchObject({ status: 503 });
    await expect(f.service.one(ID)).rejects.toMatchObject({ status: 503 });
    expect(f.dao.page).not.toHaveBeenCalled();
    expect(f.storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it('propagates the sanitized storage error instead of returning broken links', async () => {
    const f = fixture();
    f.storage.signedGetUrl.mockRejectedValue(new Error('safe storage failure'));
    await expect(f.service.page()).rejects.toThrow('safe storage failure');
  });
  it('defaults an older missing backstitch value to zero', async () => {
    const f = fixture(true, { stitchesRaw: { crosses: 100 } });
    expect((await f.service.one(ID)).backstitch).toBe(0);
  });
});
