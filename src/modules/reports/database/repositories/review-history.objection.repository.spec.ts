import { DateVO, UuidVO } from '@libs/value-objects';
import { ReportReviewAction as Action } from '../../types/report-review-action.type';
import { ReportReviewHistoryEntity } from '../../domain/entities/report-review-history.entity';
import { ReviewHistoryOrmMapper } from '../mappers/review-history.orm-mapper';
import { ReviewHistoryObjectionOrmEntity } from '../entities/review-history/review-history.objection.orm-entity';
import { ReviewHistoryObjectionRepository } from './review-history.objection.repository';
const id = new UuidVO('00000000-0000-4000-8000-000000000001');
const props = {
  reportId: id,
  reviewerId: id,
  reviewAssignmentId: id,
  actedAt: new DateVO('2026-11-15T10:00:00Z'),
};
describe('Permanent review history', () => {
  it.each(Object.values(Action))(
    'round-trips %s without report photos or S3 dependencies',
    (action) => {
      const entity = ReportReviewHistoryEntity.create({
        ...props,
        action,
        reviewerComment:
          action === Action.rejected ? 'Исправить фото' : undefined,
      });
      const mapper = new ReviewHistoryOrmMapper(),
        orm = mapper.toOrmEntity(entity);
      expect((orm as any).id).toBe(entity.id.value);
      expect(orm.actedAt).toBe(props.actedAt.ISOString);
      const restored = mapper.toDomainEntity(orm).getCopiedProps();
      expect(restored.action).toBe(action);
      expect(restored.reviewAssignmentId.value).toBe(id.value);
      expect(restored.actedAt.ISOString).toBe(props.actedAt.ISOString);
      expect(Object.keys(orm)).not.toContain('startPhotoKey');
    },
  );
  it.each([undefined, '', ' \t\n'])(
    'requires a rejection reason at the domain boundary (%s)',
    (reviewerComment) => {
      expect(() =>
        ReportReviewHistoryEntity.create({
          ...props,
          action: Action.rejected,
          reviewerComment,
        }),
      ).toThrow();
    },
  );
  it('appends using the caller transaction and has no update/delete API', async () => {
    const trx: any = {},
      insert = jest.fn().mockResolvedValue(undefined);
    const query = jest
      .spyOn(ReviewHistoryObjectionOrmEntity, 'query')
      .mockReturnValue({ insert } as any);
    const repo = new ReviewHistoryObjectionRepository(
      { getTrx: () => trx } as any,
      'tx',
    );
    const entity = ReportReviewHistoryEntity.create({
      ...props,
      action: Action.skipped,
    });
    expect((await repo.append(entity)).isErr).toBe(false);
    expect(query).toHaveBeenCalledWith(trx);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: entity.id.value,
        reviewAssignmentId: id.value,
      }),
    );
    expect((repo as any).update).toBeUndefined();
    expect((repo as any).delete).toBeUndefined();
    query.mockRestore();
  });
});
