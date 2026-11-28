import { Result } from '@libs/utils';
import { DateVO, S3VO, UuidVO } from '@libs/value-objects';
import { Role } from '@modules/users/types';
import { ReportEntity, CodeWordEntity, StitchesVO } from '../domain';
import { ReportStatus } from '../types';
import { ReportObjectionRepository } from '../database/repositories';
import { ReportOrmMapper } from '../database/mappers/report.orm-mapper';
import { CodeWordOrmMapper } from '../database/mappers/code-word.orm-mapper';
import {
  PHOTO_FIELDS,
  THUMBNAIL_FIELDS,
  ALL_PHOTO_FIELDS,
  thumbnailKeyFor,
  ReportPhotoType as Type,
} from './report-photo.type';
const OWNER = UuidVO.generate(),
  REVIEWER = UuidVO.generate(),
  ID = UuidVO.generate();
const NOW = new Date('2026-11-16T10:00:00Z');
function fixture(status = ReportStatus.inReview) {
  const q: any = {};
  for (const method of ['where', 'whereIn', 'whereRaw', 'forUpdate'])
    q[method] = jest.fn(() => q);
  q.first = jest.fn(async () => ({ role: Role.reviewer }));
  q.update = jest.fn(async () => 1);
  const trx: any = jest.fn(() => q);
  trx.raw = jest.fn(async () => ({ rows: [{ now: NOW }] }));
  const repo = new ReportObjectionRepository(
    { getTrx: () => trx } as any,
    'tx',
  );
  const report = new ReportEntity({
    id: ID,
    props: {
      userId: OWNER,
      codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
      status,
      stitchesRaw: new StitchesVO({ crosses: 100 }),
      stitchesNormalized: 100,
      reviewerId: REVIEWER,
      reviewExpiresAt: new DateVO(new Date(+NOW + 300000)),
    },
  });
  return { repo, report, trx, q };
}
describe('Photo persistence and permissions', () => {
  it.each(Object.values(Type))(
    'conditionally patches only the %s key for the same owner and editable status',
    async (type) => {
      const f = fixture();
      const key = `reports/${ID.value}/${type}/${UuidVO.generate().value}.jpg`;
      expect((await f.repo.savePhotoKey(ID, OWNER, type, key)).isErr).toBe(
        false,
      );
      expect(f.q.where).toHaveBeenCalledWith({
        id: ID.value,
        userId: OWNER.value,
      });
      expect(f.q.whereIn).toHaveBeenCalledWith('status', ['draft', 'rejected']);
      expect(f.q.update).toHaveBeenCalledWith({
        [PHOTO_FIELDS[type]]: key,
        ...(type !== Type.screenshot ? { [THUMBNAIL_FIELDS[type]]: null } : {}),
        photoCleanupKeys: '{}',
      });
      expect(f.q.whereRaw).toHaveBeenCalledWith(
        '("photoCleanupKeys"->>?::text)::timestamptz > clock_timestamp()',
        [key],
      );
    },
  );
  it('rejects a late status change or invalid report namespace without overwriting content', async () => {
    const f = fixture();
    const key = `reports/${ID.value}/start/${UuidVO.generate().value}.png`;
    f.q.update.mockResolvedValue(0);
    expect((await f.repo.savePhotoKey(ID, OWNER, Type.start, key)).isErr).toBe(
      true,
    );
    f.q.update.mockClear();
    expect(
      (await f.repo.savePhotoKey(ID, OWNER, Type.start, 'arbitrary')).isErr,
    ).toBe(true);
    expect(f.q.update).not.toHaveBeenCalled();
  });
  it('locks the report when verifying whether ambiguous commit bound the object', async () => {
    const f = fixture();
    f.q.first.mockResolvedValue({ startPhotoKey: 'key' });
    expect((await f.repo.isPhotoReferenced(ID, 'key')).unwrap()).toBe(true);
    expect(f.q.forUpdate).toHaveBeenCalled();
  });
  it('binds a paired thumbnail and queues only replaced files atomically without losing other pending cleanup', async () => {
    const f = fixture();
    const old = `reports/${ID.value}/start/${UuidVO.generate().value}.jpg`;
    const key = `reports/${ID.value}/start/${UuidVO.generate().value}.jpg`;
    const unrelated = `reports/${ID.value}/finish/${UuidVO.generate().value}.png`;
    f.q.first.mockResolvedValue({
      startPhotoKey: old,
      startThumbnailKey: thumbnailKeyFor(old),
      photoCleanupKeys: {
        [key]: 'later',
        [thumbnailKeyFor(key)]: 'later',
        [unrelated]: 'pending',
      },
    });
    expect(
      (
        await f.repo.savePhotoKey(
          ID,
          OWNER,
          Type.start,
          key,
          thumbnailKeyFor(key),
        )
      ).isErr,
    ).toBe(false);
    const patch = f.q.update.mock.calls[0][0];
    expect(patch.startThumbnailKey).toBe(thumbnailKeyFor(key));
    expect(JSON.parse(patch.photoCleanupKeys)).toEqual({
      [old]: NOW.toISOString(),
      [thumbnailKeyFor(old)]: NOW.toISOString(),
      [unrelated]: 'pending',
    });
    expect(f.q.forUpdate).toHaveBeenCalled();
    expect(f.q.whereRaw).toHaveBeenCalledWith(
      '("photoCleanupKeys"->>?::text)::timestamptz > clock_timestamp()',
      [thumbnailKeyFor(key)],
    );
  });
  it('refuses a thumbnail belonging to another upload or a screenshot thumbnail', async () => {
    const f = fixture();
    const key = `reports/${ID.value}/start/${UuidVO.generate().value}.jpg`;
    expect(
      (await f.repo.savePhotoKey(ID, OWNER, Type.start, key, 'foreign')).isErr,
    ).toBe(true);
    expect(f.q.update).not.toHaveBeenCalled();
  });
  it('tracks objects before upload and does not forget a possibly referenced original or thumbnail', async () => {
    const f = fixture();
    const key = `reports/${ID.value}/start/${UuidVO.generate().value}.jpg`;
    expect(
      (await f.repo.stagePhotoKeys(ID, OWNER, [key, thumbnailKeyFor(key)]))
        .isErr,
    ).toBe(false);
    expect(f.trx.raw).toHaveBeenCalledWith(
      expect.stringContaining("interval '1 hour'"),
      [key, thumbnailKeyFor(key)],
    );
    await f.repo.forgetUnusedPhotoKey(ID, key);
    for (const field of ALL_PHOTO_FIELDS)
      expect(f.q.whereRaw).toHaveBeenCalledWith('?? IS DISTINCT FROM ?', [
        field,
        key,
      ]);
  });
  it('preserves original and thumbnail bindings through ORM hydration and approval', () => {
    const f = fixture();
    const original = `reports/${ID.value}/start/${UuidVO.generate().value}.jpg`;
    const thumbnail = thumbnailKeyFor(original);
    const report = new ReportEntity({
      id: ID,
      props: {
        ...f.report.getCopiedProps(),
        startPhotoKey: new S3VO(original),
        startThumbnailKey: new S3VO(thumbnail),
      },
    });
    const mapper = new ReportOrmMapper();
    const orm = mapper.toOrmEntity(report);
    orm.codeWord = new CodeWordOrmMapper().toOrmEntity(
      report.getCopiedProps().codeWord,
    );
    const hydrated = mapper.toDomainEntity(orm);
    hydrated.approve();
    const approved = mapper.toOrmEntity(hydrated);
    expect(approved.status).toBe(ReportStatus.approved);
    expect(approved.startPhotoKey).toBe(original);
    expect(approved.startThumbnailKey).toBe(thumbnail);
  });
  it('allows the owner without granting other users blanket reviewer access', async () => {
    const f = fixture();
    expect((await f.repo.photoReadSeconds(f.report, OWNER, 900)).unwrap()).toBe(
      900,
    );
    expect(
      (
        await f.repo.photoReadSeconds(f.report, UuidVO.generate(), 900)
      ).unwrap(),
    ).toBe(0);
  });
  it('stops owner links for approved photos at the seven-day retention boundary', async () => {
    const f = fixture(ReportStatus.approved);
    const props = f.report.getCopiedProps();
    const report = new ReportEntity({
      id: ID,
      props: {
        ...props,
        approvedAt: new DateVO(new Date(+NOW - 7 * 86400000 + 42000)),
      },
    });
    expect((await f.repo.photoReadSeconds(report, OWNER, 900)).unwrap()).toBe(
      42,
    );
    f.trx.raw.mockResolvedValue({ rows: [{ now: new Date(+NOW + 42000) }] });
    expect((await f.repo.photoReadSeconds(report, OWNER, 900)).unwrap()).toBe(
      0,
    );
  });
  it.each([Role.reviewer, Role.admin])(
    'allows the assigned %s only until the PostgreSQL assignment deadline',
    async (role) => {
      const f = fixture();
      f.q.first.mockResolvedValue({ role });
      expect(
        (await f.repo.photoReadSeconds(f.report, REVIEWER, 900)).unwrap(),
      ).toBe(300);
      expect(f.trx.raw).toHaveBeenCalledWith('SELECT clock_timestamp() AS now');
    },
  );
  it.each([ReportStatus.pending, ReportStatus.rejected, ReportStatus.approved])(
    'denies reviewer reads after leaving inReview (%s)',
    async (status) => {
      const f = fixture(status);
      expect(
        (await f.repo.photoReadSeconds(f.report, REVIEWER, 900)).unwrap(),
      ).toBe(0);
    },
  );
  it('denies an expired assignment or reviewer who lost the role', async () => {
    const f = fixture();
    f.trx.raw.mockResolvedValue({ rows: [{ now: new Date(+NOW + 300000) }] });
    expect(
      (await f.repo.photoReadSeconds(f.report, REVIEWER, 900)).unwrap(),
    ).toBe(0);
    f.q.first.mockResolvedValue({ role: Role.user });
    expect(
      (await f.repo.photoReadSeconds(f.report, REVIEWER, 900)).unwrap(),
    ).toBe(0);
  });
});
