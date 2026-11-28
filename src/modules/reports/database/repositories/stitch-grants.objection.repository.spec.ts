import knex from 'knex';
import { DateVO, UuidVO } from '@libs/value-objects';
import { ConflictException } from '@libs/exceptions';
import { ReportStitchGrantEntity } from '../../domain/entities/report-stitch-grant.entity';
import { StitchGrantOrmMapper } from '../mappers/stitch-grant.orm-mapper';
import { StitchGrantObjectionOrmEntity } from '../entities/stitch-grant/stitch-grant.objection.orm-entity';
import { StitchGrantsObjectionRepository } from './stitch-grants.objection.repository';
const USER = new UuidVO('00000000-0000-4000-8000-000000000001');
const REPORT = new UuidVO('00000000-0000-4000-8000-000000000002');
const NOW = new DateVO('2026-11-15T10:00:00Z');
const grant = () =>
  ReportStitchGrantEntity.create(
    { userId: USER, reportId: REPORT, stitchesNormalized: 137 },
    NOW,
  );

describe('Append-only stitch grant persistence (no database)', () => {
  afterEach(() => jest.restoreAllMocks());
  it('round-trips the fixed formula version, saved amount, owner and transaction timestamp', () => {
    const entity = grant(),
      mapper = new StitchGrantOrmMapper(),
      orm = mapper.toOrmEntity(entity);
    expect(orm).toEqual({
      id: entity.id.value,
      reportId: REPORT.value,
      userId: USER.value,
      stitchesNormalized: 137,
      calculationVersion: 1,
      createdAt: NOW.ISOString,
    });
    expect(mapper.toDomainEntity(orm).getCopiedProps()).toEqual(
      entity.getCopiedProps(),
    );
    expect(orm).not.toHaveProperty('updatedAt');
  });
  it('validates the actual Objection model before insertion', () => {
    const row = new StitchGrantOrmMapper().toOrmEntity(grant());
    expect(
      StitchGrantObjectionOrmEntity.fromJson({ ...row }).stitchesNormalized,
    ).toBe(137);
    for (const amount of [0, -1, 1.5]) {
      expect(() =>
        StitchGrantObjectionOrmEntity.fromJson({
          ...row,
          stitchesNormalized: amount,
        }),
      ).toThrow();
    }
  });
  it('inserts the grant using the caller transaction, with no conflict-ignore or mutation API', async () => {
    const trx: any = {},
      uow = { getTrx: jest.fn(() => trx) };
    const insert = jest.fn(async () => undefined),
      query = jest
        .spyOn(StitchGrantObjectionOrmEntity, 'query')
        .mockReturnValue({ insert } as any);
    const repo = new StitchGrantsObjectionRepository(uow as any, 'approval');
    expect((await repo.append(grant())).isErr).toBe(false);
    expect(query).toHaveBeenCalledWith(trx);
    expect(uow.getTrx).toHaveBeenCalledWith('approval');
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        reportId: REPORT.value,
        userId: USER.value,
        stitchesNormalized: 137,
        calculationVersion: 1,
      }),
    );
    expect((repo as any).update).toBeUndefined();
    expect((repo as any).remove).toBeUndefined();
  });
  it.each([{ code: '23505' }, { nativeError: { code: '23505' } }])(
    'returns a controlled conflict for an existing journal entry (%o)',
    async (error) => {
      jest
        .spyOn(StitchGrantObjectionOrmEntity, 'query')
        .mockReturnValue({ insert: jest.fn().mockRejectedValue(error) } as any);
      const repo = new StitchGrantsObjectionRepository(
        { getTrx: () => ({}) } as any,
        'tx',
      );
      const result = await repo.append(grant());
      expect(() => result.unwrap()).toThrow(ConflictException);
    },
  );
  it('returns insert errors for rollback instead of attempting to update user statistics', async () => {
    const error = new Error('insert failed');
    jest
      .spyOn(StitchGrantObjectionOrmEntity, 'query')
      .mockReturnValue({ insert: jest.fn().mockRejectedValue(error) } as any);
    const repo = new StitchGrantsObjectionRepository(
      { getTrx: () => ({}) } as any,
      'tx',
    );
    const result = await repo.append(grant());
    expect(() => result.unwrap()).toThrow(error);
  });
  it('compiles a single SQL increment that preserves existing totals and all other statistics', async () => {
    const db = knex({ client: 'pg' });
    let compiled: any;
    jest.spyOn(db.client, 'runner').mockImplementation(
      (builder: any) =>
        ({
          run: async () => {
            compiled = builder.toSQL();
            return 1;
          },
        }) as any,
    );
    const uow = { getTrx: jest.fn(() => db) };
    const repo = new StitchGrantsObjectionRepository(
      uow as any,
      'same-transaction',
    );
    expect((await repo.incrementUserTotal(USER, 137)).isErr).toBe(false);
    expect(compiled.sql).toBe(
      'update "users" set "totalStitches" = "totalStitches" + ? where "id" = ?',
    );
    expect(compiled.bindings).toEqual([137, USER.value]);
    expect(uow.getTrx).toHaveBeenCalledWith('same-transaction');
    expect(compiled.sql).not.toContain('select');
    expect(compiled.sql).not.toContain('crystals');
    await db.destroy();
  });
  it.each([0, -1, 1.5, NaN])(
    'refuses an invalid increment %s before SQL',
    async (amount) => {
      const trx: any = jest.fn(),
        repo = new StitchGrantsObjectionRepository(
          { getTrx: () => trx } as any,
          'tx',
        );
      expect((await repo.incrementUserTotal(USER, amount)).isErr).toBe(true);
      expect(trx).not.toHaveBeenCalled();
    },
  );
  it.each([0, 'overflow', 'failure'])(
    'surfaces a missing recipient or statistics failure (%s) for rollback',
    async (failure) => {
      const q: any = {
        where: jest.fn().mockReturnThis(),
        increment: jest.fn(async () => {
          if (failure === 'overflow') throw { code: '22003' };
          if (failure === 'failure') throw new Error('update failed');
          return 0;
        }),
      };
      const trx: any = jest.fn(() => q),
        repo = new StitchGrantsObjectionRepository(
          { getTrx: () => trx } as any,
          'tx',
        );
      const result = await repo.incrementUserTotal(USER, 137);
      expect(result.isErr).toBe(true);
      expect(q.increment).toHaveBeenCalledWith('totalStitches', 137);
      if (failure !== 'failure')
        expect(() => result.unwrap()).toThrow(ConflictException);
    },
  );
});
