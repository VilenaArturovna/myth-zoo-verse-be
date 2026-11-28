import { Result } from '@libs/utils';
import { QueryBus } from '@nestjs/cqrs';
import { GetNextReportController } from '@modules/reports/queries/report/get-next-report/get-next-report.controller';
import { NotFoundException } from '@libs/exceptions';
import { UuidVO } from '@libs/value-objects';
import { ReportEntity } from '@modules/reports/domain';
import { ReportsUnitOfWork } from '@modules/reports/database/unit-of-work';
import { GetNextReportQuery } from '@modules/reports/queries';
import { GetNextReportObjectionReadDao } from './get-next-report.objection.read.dao';
import { ReviewReportCommandHandler } from '@modules/reports/commands/report/review-report/review-report.command-handler';
import { ReviewReportCommand } from '@modules/reports/commands/report/review-report/review-report.command';

const REVIEWER = '00000000-0000-4000-8000-000000000001';
const REPORT = '00000000-0000-4000-8000-000000000002';
const EXPIRES = '2026-11-15T10:05:00.000Z';
function fixture() {
  const repository = { getOrAssignForReview: jest.fn() };
  const unitOfWork = {
    start: jest.fn(async () => 'transaction-id'),
    execute: jest.fn(async (_id, callback) => callback()),
    getReportRepository: jest.fn(() => repository),
  };
  const dao = new GetNextReportObjectionReadDao(
    unitOfWork as unknown as ReportsUnitOfWork,
  );
  return { repository, unitOfWork, dao };
}
const query = new GetNextReportQuery({ params: { reviewerId: REVIEWER } });
describe('Get next report transactional DAO', () => {
  it('delegates allocation to the same UoW transaction and returns the unchanged active expiry', async () => {
    const f = fixture();
    const props = {
      id: { value: REPORT },
      createdAt: { ISOString: '2026-11-15T09:00:00.000Z' },
      submittedAt: { ISOString: '2026-11-15T09:55:00.000Z' },
      codeWord: { word: 'Роза' },
      stitchesNormalized: 100,
      stitchesRaw: { crosses: 100 },
      status: 'inReview',
      reviewerId: { value: REVIEWER },
      reviewExpiresAt: { ISOString: EXPIRES },
      reviewAssignmentId: { value: '00000000-0000-4000-8000-000000000003' },
      userId: { value: REVIEWER },
      user: { email: 'private@example.com' },
    };
    f.repository.getOrAssignForReview.mockResolvedValue(
      Result.ok({ getCopiedProps: () => props } as unknown as ReportEntity),
    );
    const one = (await f.dao.query(query)).unwrap(),
      two = (await f.dao.query(query)).unwrap();
    expect(one.id).toBe(REPORT);
    expect(two.id).toBe(REPORT);
    expect(one.reviewExpiresAt).toBe(EXPIRES);
    expect(two.reviewExpiresAt).toBe(EXPIRES);
    const controller = new GetNextReportController({
      execute: jest.fn((q) => f.dao.query(q)),
    } as unknown as QueryBus);
    const response = JSON.parse(
      JSON.stringify(await controller.getNextReport(REVIEWER)),
    );
    expect(response).toMatchObject({
      createdAt: '2026-11-15T09:00:00.000Z',
      submittedAt: '2026-11-15T09:55:00.000Z',
      reviewExpiresAt: EXPIRES,
      reviewAssignmentId: '00000000-0000-4000-8000-000000000003',
    });
    expect(JSON.stringify(response)).not.toContain('private@example.com');
    expect(f.unitOfWork.execute).toHaveBeenCalledWith(
      'transaction-id',
      expect.any(Function),
    );
    expect(f.unitOfWork.getReportRepository).toHaveBeenCalledWith(
      'transaction-id',
    );
    expect(f.repository.getOrAssignForReview).toHaveBeenCalledWith(
      new UuidVO(REVIEWER),
    );
    expect(one).not.toHaveProperty('userId');
    expect(one).not.toHaveProperty('user');
  });
  it('completes the transaction for an empty queue before returning the usual not-found Result', async () => {
    const f = fixture();
    let completed = false;
    f.repository.getOrAssignForReview.mockResolvedValue(Result.ok(null));
    f.unitOfWork.execute.mockImplementation(async (_id, callback) => {
      const result = await callback();
      expect(result.isErr).toBe(false);
      completed = true;
      return result;
    });
    const result = await f.dao.query(query);
    expect(completed).toBe(true);
    expect(() => result.unwrap()).toThrow(NotFoundException);
  });
  it('propagates a failed repository Result through the transaction', async () => {
    const f = fixture(),
      error = new Error('allocation failed');
    f.repository.getOrAssignForReview.mockResolvedValue(Result.fail(error));
    const result = await f.dao.query(query);
    expect(() => result.unwrap()).toThrow(error);
  });
  it('returns a failed Result when transaction startup fails', async () => {
    const f = fixture(),
      error = new Error('unavailable');
    f.unitOfWork.start.mockRejectedValue(error);
    const result = await f.dao.query(query);
    expect(() => result.unwrap()).toThrow(error);
    expect(f.repository.getOrAssignForReview).not.toHaveBeenCalled();
  });
  it('manual review uses the exact same allocation operation with its requested report ID', async () => {
    const f = fixture();
    f.repository.getOrAssignForReview.mockResolvedValue(Result.ok(null));
    const handler = new ReviewReportCommandHandler(
      f.unitOfWork as unknown as ReportsUnitOfWork,
    );
    await handler.handle(
      new ReviewReportCommand({
        trxId: 'transaction-id',
        payload: { id: REPORT, reviewerId: REVIEWER },
      }),
    );
    expect(f.repository.getOrAssignForReview).toHaveBeenCalledWith(
      new UuidVO(REVIEWER),
      new UuidVO(REPORT),
    );
  });
});
