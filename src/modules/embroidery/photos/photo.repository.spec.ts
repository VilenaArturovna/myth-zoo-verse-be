import { EmbroideryAnalyticsRepository } from '@modules/embroidery/analytics/analytics.repository';
import knex from 'knex';
import { Model } from 'objection';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { EmbroideryPhotoRepository } from './photo.repository';
import { EmbroideryProjectRepository } from '../database/embroidery-project.repository';
import {
  EmbroideryPhotoType as Type,
  EmbroideryProjectStatus as Status,
} from '../types';
import { EmbroideryCoverType, PhotoRecord } from './photo.dto';
import { photoKeys } from './photo-keys';

const projectId = '00000000-0000-4000-8000-000000000001',
  owner = '00000000-0000-4000-8000-000000000002';
const uid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = '2026-11-28T12:00:00.000Z';
function record(
  n: number,
  slot: number,
  date = '2026-11-20T12:00:00.000Z',
): PhotoRecord {
  return {
    id: uid(n),
    projectId,
    slot,
    type: slot === 0 ? Type.manufacturer : Type.process,
    ...photoKeys(projectId, uid(n)),
    mimeType: 'image/webp',
    sizeBytes: 100,
    width: 1000,
    height: 500,
    uploadedAt: date,
    createdAt: date,
    updatedAt: date,
  };
}
function upload(n: number) {
  const { slot, type, uploadedAt, createdAt, updatedAt, ...values } = record(
    n,
    1,
  );
  return {
    ...values,
    sourceSizeBytes: 100,
    thumbnailSizeBytes: 40,
    thumbnailWidth: 640,
    thumbnailHeight: 320,
  };
}
describe('Embroidery photo metadata transactions (PostgreSQL SQL mocks)', () => {
  const db = knex({ client: 'pg' });
  let rows: PhotoRecord[],
    queries: any[],
    operations: string[],
    projects: any,
    garbage: any,
    repository: EmbroideryPhotoRepository,
    status: Status,
    allowed: boolean;
  beforeEach(() => {
    rows = [];
    queries = [];
    operations = [];
    status = Status.inProgress;
    allowed = true;
    projects = {
      transaction: jest.fn(async (work) => work(db)),
      lockOwn: jest.fn(async () => {
        operations.push('lock');
        if (!allowed) throw new NotFoundException();
        return { id: projectId, status };
      }),
    };
    garbage = {
      stage: jest.fn(async () => undefined),
      reserveForPublish: jest.fn(async () => {
        operations.push('reserve');
        return true;
      }),
      published: jest.fn(async () => {
        operations.push('published');
      }),
      enqueue: jest.fn(async () => {
        operations.push('enqueue');
      }),
    };
    repository = new EmbroideryPhotoRepository(projects, garbage);
    jest.spyOn(Model, 'knex').mockReturnValue(db);
    jest
      .spyOn((db as any).context, 'transaction')
      .mockImplementation(async (work: any) => work(db));
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            const compiled = builder.toSQL(),
              list = Array.isArray(compiled) ? compiled : [compiled];
            queries.push(...list);
            const q = list[0];
            if (q.sql === 'SELECT clock_timestamp() AS now')
              return { rows: [{ now: new Date(now) }] };
            if (q.sql.includes('from "embroideryProjects"'))
              return q.method === 'first'
                ? { startedAt: null, completedAt: null }
                : allowed
                  ? [{ id: projectId, status }]
                  : [];
            if (q.sql.startsWith('insert into "embroideryPhotos"')) {
              const columns = /\(([^)]+)\) values/
                .exec(q.sql)[1]
                .split(',')
                .map((v) => v.trim().replace(/"/g, ''));
              const value = {
                createdAt: now,
                updatedAt: now,
                ...Object.fromEntries(
                  columns.map((key, index) => [key, q.bindings[index]]),
                ),
              } as unknown as PhotoRecord;
              rows.push(value);
              operations.push('insert');
              return [value];
            }
            if (q.sql.startsWith('delete from "embroideryPhotos"')) {
              const before = rows.length;
              rows = rows.filter((p) => !q.bindings.includes(p.id));
              operations.push('delete');
              return before - rows.length;
            }
            if (q.sql.startsWith('update "embroideryPhotos"')) {
              const fields = [
                ...q.sql
                  .split(' set ')[1]
                  .split(' where ')[0]
                  .matchAll(/"(\w+)" = \?/g),
              ].map((m) => m[1]);
              const values = Object.fromEntries(
                fields.map((field, index) => [field, q.bindings[index]]),
              );
              for (const p of rows.filter((p) => q.bindings.includes(p.id)))
                Object.assign(p, values);
              return 1;
            }
            if (q.sql.includes('from "embroideryPhotos"')) {
              let result = [...rows];
              if (q.sql.includes('"slot" = ?'))
                result = result.filter((p) => p.slot === 0);
              if (q.sql.includes('"slot" > ?'))
                result = result.filter((p) => p.slot > 0);
              const ids = q.bindings.filter((v) =>
                rows.some((p) => p.id === v),
              );
              if (
                q.sql.includes('"id" = ?') ||
                q.sql.includes('"embroideryPhotos"."id" = ?')
              )
                result = result.filter((p) => ids.includes(p.id));
              return result.sort(
                (a, b) =>
                  String(a.uploadedAt).localeCompare(String(b.uploadedAt)) ||
                  a.id.localeCompare(b.id),
              );
            }
            return [];
          },
        }) as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => db.destroy());
  const sql = () => queries.map((q) => q.sql).join('\n');
  it.each([0, 1, 2])(
    'allocates a free process slot with %s existing photos and no retirement',
    async (count) => {
      rows = Array.from({ length: count }, (_, n) => record(n + 10, n + 1));
      const result = await repository.publish(
        owner,
        projectId,
        upload(99),
        false,
        {},
      );
      expect(result.slot).toBe(count + 1);
      expect(result.type).toBe(Type.process);
      expect(rows).toHaveLength(count + 1);
      expect(garbage.enqueue).not.toHaveBeenCalled();
      expect(operations).toEqual(['lock', 'reserve', 'insert', 'published']);
    },
  );
  it('replaces the oldest process photo atomically while preserving the cover and two other photos', async () => {
    rows = [
      record(10, 0),
      record(11, 1, '2026-11-02T12:00:00Z'),
      record(12, 2, '2026-11-01T12:00:00Z'),
      record(13, 3, '2026-11-03T12:00:00Z'),
    ];
    await repository.publish(owner, projectId, upload(99), false, {});
    expect(rows.map((r) => r.id).sort()).toEqual(
      [uid(10), uid(11), uid(13), uid(99)].sort(),
    );
    expect(rows.find((r) => r.id === uid(99)).slot).toBe(2);
    expect(garbage.enqueue).toHaveBeenCalledWith(db, projectId, [
      photoKeys(projectId, uid(12)).imageKey,
      photoKeys(projectId, uid(12)).thumbnailKey,
    ]);
    expect(operations).toEqual([
      'lock',
      'reserve',
      'enqueue',
      'delete',
      'insert',
      'published',
    ]);
    expect(sql()).toContain('order by "uploadedAt" asc, "id" asc');
  });
  it('breaks equal upload-time ties deterministically by photo ID', async () => {
    rows = [record(13, 3), record(11, 1), record(12, 2)];
    await repository.publish(owner, projectId, upload(99), false, {});
    expect(rows.some((r) => r.id === uid(11))).toBe(false);
    expect(rows.filter((r) => r.slot > 0)).toHaveLength(3);
  });
  it('uses a parent project FOR UPDATE lock before loading slots and publishing, under READ COMMITTED', async () => {
    const real = new EmbroideryPhotoRepository(
      new EmbroideryProjectRepository(new EmbroideryAnalyticsRepository()),
      garbage,
    );
    await real.publish(owner, projectId, upload(99), false, {});
    expect(queries[0].sql).toContain('for update');
    expect(queries[0].bindings).toContain(owner);
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'read committed' },
    );
  });
  it('serializes two publications and keeps exactly the last three committed process photos', async () => {
    rows = [record(11, 1), record(12, 2), record(13, 3)];
    let tail = Promise.resolve();
    projects.transaction.mockImplementation(async (work) => {
      const previous = tail;
      let release: () => void;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await work(db);
      } finally {
        release();
      }
    });
    await Promise.all([
      repository.publish(owner, projectId, upload(98), false, {}),
      repository.publish(owner, projectId, upload(99), false, {}),
    ]);
    expect(rows.map((r) => r.id).sort()).toEqual(
      [uid(13), uid(98), uid(99)].sort(),
    );
    expect(new Set(rows.map((r) => r.slot)).size).toBe(3);
    // Mocks prove operation ordering; physical PostgreSQL concurrency is not emulated here.
  });
  it.each([
    Status.planned,
    Status.inProgress,
    Status.paused,
    Status.abandoned,
    Status.completed,
  ])(
    'permits process photos in %s without consulting diary permissions',
    async (value) => {
      status = value;
      expect(
        (await repository.publish(owner, projectId, upload(99), false, {}))
          .type,
      ).toBe(Type.process);
      expect(sql()).not.toMatch(
        /embroideryEntries|embroideryStatusEvents|totalStitches|reports/,
      );
    },
  );
  it.each([Status.planned, Status.inProgress, Status.completed])(
    'defaults a newly uploaded cover appropriately for %s',
    async (value) => {
      status = value;
      const result = await repository.publish(
        owner,
        projectId,
        upload(99),
        true,
        {},
      );
      expect(result.slot).toBe(0);
      expect(result.type).toBe(
        value === Status.completed ? Type.personal : Type.manufacturer,
      );
    },
  );
  it('replaces a single cover, respects explicit type and keeps persisted types unchanged on reads after completion', async () => {
    rows = [record(10, 0), record(11, 1)];
    status = Status.completed;
    const result = await repository.publish(
      owner,
      projectId,
      upload(99),
      true,
      { type: EmbroideryCoverType.manufacturer },
    );
    expect(rows).toHaveLength(2);
    expect(result.type).toBe(Type.manufacturer);
    expect(
      (await repository.read(projectId, owner)).find((r) => r.slot === 0).type,
    ).toBe(Type.manufacturer);
    expect(garbage.enqueue).toHaveBeenCalledWith(db, projectId, [
      record(10, 0).imageKey,
      record(10, 0).thumbnailKey,
    ]);
    await repository.changeCover(owner, projectId, Type.personal);
    expect(rows.find((r) => r.slot === 0).type).toBe(Type.personal);
  });
  it('refuses expired/claimed upload reservations before deleting old metadata', async () => {
    rows = [record(10, 0)];
    garbage.reserveForPublish.mockResolvedValue(false);
    await expect(
      repository.publish(owner, projectId, upload(99), true, {}),
    ).rejects.toThrow(ConflictException);
    expect(garbage.enqueue).not.toHaveBeenCalled();
    expect(rows[0].id).toBe(uid(10));
  });
  it('scopes guest and optional-owner reads to a visible non-trashed project before selecting photos', async () => {
    await repository.read(projectId);
    expect(sql()).toContain('"deletedAt" is null');
    expect(sql()).toContain('"visibility" = ?');
    expect(sql()).not.toContain('"userId" = ?');
    queries = [];
    await repository.read(projectId, owner);
    expect(sql()).toContain('("visibility" = ? or "userId" = ?)');
    expect(queries[0].bindings).toContain(owner);
    expect((db as any).context.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
    allowed = false;
    queries = [];
    await expect(repository.read(projectId, 'another')).rejects.toThrow(
      NotFoundException,
    );
    expect(queries).toHaveLength(1);
  });
  it('makes cover deletion idempotent but rejects a cover or foreign ID passed as a process photo', async () => {
    await repository.remove(owner, projectId);
    rows = [record(10, 0), record(11, 1)];
    await expect(repository.remove(owner, projectId, uid(10))).rejects.toThrow(
      NotFoundException,
    );
    await expect(repository.remove(owner, projectId, uid(999))).rejects.toThrow(
      NotFoundException,
    );
    await repository.remove(owner, projectId, uid(11));
    expect(rows.map((r) => r.id)).toEqual([uid(10)]);
    expect(sql()).not.toMatch(/embroideryEntries|reports|avatars/);
  });
  it('rejects unauthorized or trashed mutations before any stage/publication/type/delete writes', async () => {
    allowed = false;
    await expect(
      repository.stage(owner, projectId, uid(99), ['new']),
    ).rejects.toThrow(NotFoundException);
    await expect(
      repository.publish(owner, projectId, upload(99), false, {}),
    ).rejects.toThrow(NotFoundException);
    await expect(
      repository.changeCover(owner, projectId, Type.personal),
    ).rejects.toThrow(NotFoundException);
    await expect(repository.remove(owner, projectId)).rejects.toThrow(
      NotFoundException,
    );
    expect(garbage.stage).not.toHaveBeenCalled();
    expect(queries).toHaveLength(0);
  });
  it('prepares permanent file cleanup only for an owner project already in trash, without deleting its diary or project row', async () => {
    rows = [record(10, 0), record(11, 1)];
    await repository.detachForPurge(owner, projectId);
    expect(queries[0].sql).toContain('"deletedAt" is not null');
    expect(queries[0].sql).toContain('for update');
    expect(queries[0].bindings).toContain(owner);
    expect(rows).toHaveLength(0);
    expect(garbage.enqueue).toHaveBeenCalledTimes(1);
    expect(sql()).not.toMatch(
      /delete from "embroideryProjects"|embroideryEntries|reports/,
    );
  });
});
