import knex from 'knex';
import { Result } from '@libs/utils';
import { UuidVO, S3VO } from '@libs/value-objects';
import { ReportEntity, CodeWordEntity } from '../../domain';
import { ReportObjectionRepository } from './report.objection.repository';
import {
  ReportObjectionOrmEntity,
  CodeWordObjectionOrmEntity,
} from '../entities';
import { CodeWordObjectionRepository } from './code-word.objection.repository';
import { up } from '../../../../../database/migrations/core/20261115020000_report_draft_and_backstitch';
function fixture() {
  const trx: any = jest.fn();
  trx.raw = jest.fn(async () => undefined);
  const repo = new ReportObjectionRepository(
    { getTrx: () => trx } as any,
    'tx',
  );
  const report = ReportEntity.create({
    userId: UuidVO.generate(),
    codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
  });
  return { trx, repo, report };
}
describe('Owner persistence contracts (no database)', () => {
  afterEach(() => jest.restoreAllMocks());
  it('uses a PostgreSQL draft advisory lock and checks every draft, regardless of latest report', async () => {
    const f = fixture(),
      q = {
        where: jest.fn().mockReturnThis(),
        first: jest.fn(async () => ({ id: 'draft' })),
      };
    f.trx.mockReturnValue(q);
    await f.repo.lockDraftCreation(f.report.getCopiedProps().userId);
    expect(
      (await f.repo.hasDraft(f.report.getCopiedProps().userId)).unwrap(),
    ).toBe(true);
    expect(f.trx.raw).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      [`reports:draft:${f.report.getCopiedProps().userId.value}`],
    );
    expect(q.where).toHaveBeenCalledWith({
      userId: f.report.getCopiedProps().userId.value,
      status: 'draft',
    });
  });
  it('locks the report before mapping it for owner mutations', async () => {
    const f = fixture();
    const q: any = {
      findById: jest.fn().mockReturnThis(),
      withGraphFetched: jest.fn().mockReturnThis(),
      forUpdate: jest.fn(async () => null),
    };
    const query = jest
      .spyOn(ReportObjectionOrmEntity, 'query')
      .mockReturnValue(q);
    await f.repo.getOneById(f.report.id);
    expect(query).toHaveBeenCalledWith(f.trx);
    expect(q.forUpdate).toHaveBeenCalled();
  });
  it.each([false, true])(
    'saves only owner content with a status precondition (submit=%s)',
    async (submit) => {
      const f = fixture();
      f.report.update({
        startPhotoKey: new S3VO('start'),
        finishPhotoKey: new S3VO('finish'),
      });
      const q: any = {
        where: jest.fn().mockReturnThis(),
        whereIn: jest.fn().mockReturnThis(),
        patch: jest.fn(async () => 1),
      };
      jest.spyOn(ReportObjectionOrmEntity, 'query').mockReturnValue(q);
      expect((await f.repo.saveOwnerContent(f.report, submit)).isErr).toBe(
        false,
      );
      expect(q.whereIn).toHaveBeenCalledWith('status', ['draft', 'rejected']);
      const patch = q.patch.mock.calls[0][0];
      for (const field of [
        'userId',
        'codeWordId',
        'reviewerComment',
        'reviewerId',
        'reviewAssignmentId',
        'startPhotoKey',
        'finishPhotoKey',
        'sagaScreenshotKey',
      ])
        expect(patch).not.toHaveProperty(field);
      expect(patch.status).toBe(submit ? 'pending' : undefined);
    },
  );
  it('rejects a stale save when its status precondition no longer matches', async () => {
    const f = fixture();
    const q: any = {
      where: jest.fn().mockReturnThis(),
      whereIn: jest.fn().mockReturnThis(),
      patch: jest.fn(async () => 0),
    };
    jest.spyOn(ReportObjectionOrmEntity, 'query').mockReturnValue(q);
    expect((await f.repo.saveOwnerContent(f.report)).isErr).toBe(true);
  });
  it('rejects manual draft deletion without executing SQL', async () => {
    const f = fixture();
    expect((await f.repo.remove(f.report.id)).isErr).toBe(true);
    expect(f.trx).not.toHaveBeenCalled();
  });
  it('rejects arbitrary legacy keys; only the upload service may bind server-generated report keys', async () => {
    const f = fixture();
    f.report.update({ startPhotoKey: new S3VO('arbitrary-key') });
    expect((await f.repo.checkPhotoKeysAvailable(f.report)).isErr).toBe(true);
    expect(f.trx).not.toHaveBeenCalled();
  });
  it('selects only active words, excluding the previous word inside the same transaction', async () => {
    const f = fixture();
    const q: any = {
      orderByRaw: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      first: jest.fn().mockReturnThis(),
      whereNot: jest.fn().mockReturnThis(),
      then: (resolve) => resolve(undefined),
    };
    const query = jest
      .spyOn(CodeWordObjectionOrmEntity, 'query')
      .mockReturnValue(q);
    const repo = new CodeWordObjectionRepository(
      { getTrx: () => f.trx } as any,
      'tx',
    );
    const previous = UuidVO.generate();
    await repo.getRandom(previous);
    expect(query).toHaveBeenCalledWith(f.trx);
    expect(q.where).toHaveBeenCalledWith('isActive', true);
    expect(q.whereNot).toHaveBeenCalledWith('id', previous.value);
    expect(q.orderByRaw).toHaveBeenCalledWith('random()');
  });
  it('creates the partial unique draft index and backfills the JSON field without altering historical totals', async () => {
    const db = knex({ client: 'pg' });
    const statements: any[] = [];
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            statements.push(builder.toSQL());
            return 0;
          },
        }) as any,
    );
    await up(db);
    expect(statements[0].sql).toBe(
      'CREATE UNIQUE INDEX reports_one_draft_per_user ON reports ("userId") WHERE status = \'draft\'',
    );
    expect(statements[1].sql).toContain(
      'jsonb_set("stitchesRaw", \'{backstitch}\'',
    );
    expect(statements[1].sql).not.toContain('stitchesNormalized');
    await db.destroy();
  });
});
