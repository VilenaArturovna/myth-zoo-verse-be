import { CommandBus } from '@nestjs/cqrs';
import { Result } from '@libs/utils';
import { ReportEntity } from '@modules/reports/domain';
import { ReportStatus } from '@modules/reports/types';
import { ReportReviewResponseDto } from './report-review.response.dto';
import { GetNextReportDaoModel } from '../database/read-model/report/get-next-report/get-next-report.read.dao';
import { ReviewReportController } from '../commands/report/review-report/review-report.controller';
import { ApproveReportController } from '../commands/report/approve-report/approve-report.controller';
import { RejectReportController } from '../commands/report/reject-report/reject-report.controller';
import { SkipReportController } from '../commands/report/skip-report/skip-report.controller';

const ID = '00000000-0000-4000-8000-000000000001';
const REVIEWER = '00000000-0000-4000-8000-000000000002';
const AUTHOR = '00000000-0000-4000-8000-000000000003';
const EXPIRES = '2026-11-15T10:05:00.000Z';
const SUBMITTED = '2026-11-15T09:30:00.000Z';
const entity = {
  getCopiedProps: () => ({
    id: { value: ID },
    createdAt: { ISOString: '2026-11-15T09:00:00.000Z' },
    updatedAt: { ISOString: '2026-11-15T09:30:00.000Z' },
    submittedAt: { ISOString: SUBMITTED },
    codeWord: { word: 'Роза', user: { id: AUTHOR } },
    userId: { value: AUTHOR },
    user: {
      id: AUTHOR,
      firstName: 'private-name',
      username: 'private-author',
      photoUrl: 'private-avatar',
      email: 'private@example.com',
      tgId: 'private-telegram',
      totalStitches: 999,
    },
    username: 'private-author',
    firstName: 'private-name',
    email: 'private@example.com',
    status: ReportStatus.inReview,
    reviewerId: { value: REVIEWER },
    reviewExpiresAt: { ISOString: EXPIRES },
    reviewAssignmentId: { value: '00000000-0000-4000-8000-000000000004' },
    startPhotoKey: { value: 'start.jpg' },
    finishPhotoKey: { value: 'finish.jpg' },
    sagaScreenshotKey: { value: 'saga.jpg' },
    userComment: 'Комментарий',
    reviewerComment: 'Замечание',
    stitchesNormalized: 120,
    stitchesRaw: { crosses: 100, halfCrosses: 20, petits: 10, beads: 5 },
  }),
} as unknown as ReportEntity;
function assertAnonymous(dto: object) {
  const json = JSON.parse(JSON.stringify(dto));
  expect(json).toMatchObject({
    id: ID,
    createdAt: '2026-11-15T09:00:00.000Z',
    submittedAt: SUBMITTED,
    codeWord: 'Роза',
    status: ReportStatus.inReview,
    reviewerId: REVIEWER,
    reviewExpiresAt: EXPIRES,
    crosses: 100,
    halfCrosses: 20,
    petits: 10,
    beads: 5,
    userComment: 'Комментарий',
  });
  for (const key of [
    'userId',
    'firstName',
    'user',
    'username',
    'photoUrl',
    'email',
    'tgId',
    'totalStitches',
    'codeWordId',
  ])
    expect(json).not.toHaveProperty(key);
  expect(JSON.stringify(json)).not.toMatch(new RegExp(`${AUTHOR}|private-`));
}
describe('Anonymous report review responses', () => {
  it.each([GetNextReportDaoModel, ReportReviewResponseDto])(
    '%p does not substitute creation time for an unknown submission time',
    (Dto) => {
      const legacy = {
        getCopiedProps: () => ({
          ...entity.getCopiedProps(),
          submittedAt: undefined,
        }),
      } as unknown as ReportEntity;
      const dto = new Dto(legacy);
      expect(dto.createdAt).toBe('2026-11-15T09:00:00.000Z');
      expect(dto.submittedAt).toBeUndefined();
    },
  );
  it('keeps queue photo keys and assignment expiry without copying author or ORM relations', () => {
    const dto = new GetNextReportDaoModel(entity);
    assertAnonymous(dto);
    expect(dto.startPhotoKey).toBe('start.jpg');
    expect(dto.finishPhotoKey).toBe('finish.jpg');
  });
  it('keeps assignment data without exposing owner identity or raw keys as public photo URLs', () => {
    const dto = new ReportReviewResponseDto(entity);
    assertAnonymous(dto);
    expect(dto.startPhotoUrl).toBeUndefined();
    expect(dto.finishPhotoUrl).toBeUndefined();
  });
  it.each(['review', 'approve', 'reject', 'skip'])(
    '%s controller returns the anonymous DTO',
    async (action) => {
      const bus = {
        execute: jest.fn(async () => Result.ok(entity)),
      } as unknown as CommandBus;
      const calls = {
        review: () =>
          new ReviewReportController(bus).reviewReport(ID, REVIEWER),
        approve: () =>
          new ApproveReportController(bus).approveReport(
            ID,
            { reviewAssignmentId: '00000000-0000-4000-8000-000000000004' },
            REVIEWER,
          ),
        reject: () =>
          new RejectReportController(bus).rejectReport(
            ID,
            {
              reviewerComment: 'Комментарий',
              reviewAssignmentId: '00000000-0000-4000-8000-000000000004',
            },
            REVIEWER,
          ),
        skip: () =>
          new SkipReportController(bus).skipReport(
            ID,
            { reviewAssignmentId: '00000000-0000-4000-8000-000000000004' },
            REVIEWER,
          ),
      };
      assertAnonymous(await calls[action]());
    },
  );
});
