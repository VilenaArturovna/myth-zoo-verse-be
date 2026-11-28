import { Result } from '@libs/utils';
import { S3VO, UuidVO } from '@libs/value-objects';
import { ReportEntity, CodeWordEntity, StitchesVO } from '../../domain';
import { ReportStatus } from '../../types';
import { CreateReportCommandHandler } from './create-report/create-report.command-handler';
import { CreateReportCommand } from './create-report/create-report.command';
import { UpdateReportCommandHandler } from './update-report/update-report.command-handler';
import { UpdateReportCommand } from './update-report/update-report.command';
import { SendToReviewReportCommandHandler } from './send-to-review-report/send-to-review-report.command-handler';
import { SendToReviewReportCommand } from './send-to-review-report/send-to-review-report.command';
import { AddStartPhotoCommandHandler } from './add-start-photo/add-start-photo.command-handler';
import { AddStartPhotoCommand } from './add-start-photo/add-start-photo.command';
const OWNER = '00000000-0000-4000-8000-000000000001';
const word = () => CodeWordEntity.create({ word: 'Роза', isActive: true });
function fixture(status = ReportStatus.draft) {
  const report = new ReportEntity({
    props: {
      userId: new UuidVO(OWNER),
      codeWord: word(),
      status,
      stitchesRaw: new StitchesVO({ crosses: 100 }),
      stitchesNormalized: 100,
      startPhotoKey: new S3VO('start'),
      finishPhotoKey: new S3VO('finish'),
      reviewerComment: 'Неудачное фото',
    },
  });
  const repo = {
    lockDraftCreation: jest.fn(async () => Result.ok()),
    hasDraft: jest.fn(async () => Result.ok(false)),
    getLastByUser: jest.fn(async () => Result.ok(report)),
    create: jest.fn(async (value: ReportEntity) => Result.ok(value)),
    getOneById: jest.fn(async () => Result.ok(report)),
    checkPhotoKeysAvailable: jest.fn(async () => Result.ok()),
    saveOwnerContent: jest.fn(async (_value: ReportEntity, _submit?: boolean) =>
      Result.ok(report),
    ),
  };
  const words = { getRandom: jest.fn(async () => Result.ok(word())) };
  const uow = {
    getReportRepository: () => repo,
    getCodeWordRepository: () => words,
  };
  const payload = { id: report.id.value, userId: OWNER };
  return { report, repo, words, uow, payload };
}
describe('Owner command contracts', () => {
  it('refuses a second draft before selecting a word, even when the latest report is rejected', async () => {
    const f = fixture(ReportStatus.rejected);
    f.repo.hasDraft.mockResolvedValue(Result.ok(true));
    const result = await new CreateReportCommandHandler(f.uow as any).handle(
      new CreateReportCommand({ trxId: 'tx', payload: { userId: OWNER } }),
    );
    expect(result.isErr).toBe(true);
    expect(f.words.getRandom).not.toHaveBeenCalled();
    expect(f.repo.create).not.toHaveBeenCalled();
    expect(f.repo.lockDraftCreation.mock.invocationCallOrder[0]).toBeLessThan(
      f.repo.hasDraft.mock.invocationCallOrder[0],
    );
  });
  it.each([
    ReportStatus.pending,
    ReportStatus.inReview,
    ReportStatus.rejected,
    ReportStatus.approved,
  ])(
    'allows a fresh word with existing %s reports and excludes the last issued word',
    async (status) => {
      const f = fixture(status);
      const result = await new CreateReportCommandHandler(f.uow as any).handle(
        new CreateReportCommand({ trxId: 'tx', payload: { userId: OWNER } }),
      );
      expect(result.unwrap().isDraft).toBe(true);
      expect(f.words.getRandom).toHaveBeenCalledWith(f.report.codeWordId);
      expect(f.repo.create).toHaveBeenCalledTimes(1);
    },
  );
  it('updates rejected reports in place without accessing words, drafts or permanent history', async () => {
    const f = fixture(ReportStatus.rejected),
      id = f.report.id.value;
    const result = await new UpdateReportCommandHandler(f.uow as any).handle(
      new UpdateReportCommand({
        trxId: 'tx',
        payload: { ...f.payload, backstitch: 4, startPhotoKey: 'start' },
      }),
    );
    expect(result.unwrap().id.value).toBe(id);
    expect(f.report.getCopiedProps().reviewerComment).toBe('Неудачное фото');
    expect(f.repo.saveOwnerContent).toHaveBeenCalledWith(f.report);
    expect(f.words.getRandom).not.toHaveBeenCalled();
    expect(f.repo.hasDraft).not.toHaveBeenCalled();
  });
  it('submits already-saved content and never creates a new draft automatically', async () => {
    const f = fixture();
    const result = await new SendToReviewReportCommandHandler(
      f.uow as any,
    ).handle(
      new SendToReviewReportCommand({ trxId: 'tx', payload: f.payload }),
    );
    expect(result.unwrap().getCopiedProps().status).toBe(ReportStatus.pending);
    expect(f.repo.saveOwnerContent).toHaveBeenCalledWith(f.report, true);
    expect(f.repo.create).not.toHaveBeenCalled();
    expect(f.words.getRandom).not.toHaveBeenCalled();
  });
  it.each(['edit', 'submit', 'photo'])(
    'rejects foreign ownership for %s before saving',
    async (operation) => {
      const f = fixture(),
        payload = {
          ...f.payload,
          userId: UuidVO.generate().value,
          startPhotoKey: 'start',
        };
      const work =
        operation === 'edit'
          ? new UpdateReportCommandHandler(f.uow as any).handle(
              new UpdateReportCommand({ payload }),
            )
          : operation === 'submit'
            ? new SendToReviewReportCommandHandler(f.uow as any).handle(
                new SendToReviewReportCommand({ payload }),
              )
            : new AddStartPhotoCommandHandler(f.uow as any).handle(
                new AddStartPhotoCommand({ payload }),
              );
      await expect(work).rejects.toThrow();
      expect(f.repo.saveOwnerContent).not.toHaveBeenCalled();
    },
  );
  it.each(['startPhotoKey', 'finishPhotoKey', 'sagaScreenshotKey'])(
    'does not permit assigning a client-supplied %s through JSON',
    async (field) => {
      const f = fixture();
      await expect(
        new UpdateReportCommandHandler(f.uow as any).handle(
          new UpdateReportCommand({
            payload: { ...f.payload, [field]: 'forged/key' },
          }),
        ),
      ).rejects.toThrow('API загрузки');
      expect(f.repo.saveOwnerContent).not.toHaveBeenCalled();
    },
  );
  it('refuses arbitrary keys through the legacy add-start-photo route', async () => {
    const f = fixture();
    await expect(
      new AddStartPhotoCommandHandler(f.uow as any).handle(
        new AddStartPhotoCommand({
          payload: { ...f.payload, startPhotoKey: 'forged' },
        }),
      ),
    ).rejects.toThrow('POST /reports');
    expect(f.repo.saveOwnerContent).not.toHaveBeenCalled();
  });
  it('allows a legacy echo of its existing key without changing the binding', async () => {
    const f = fixture();
    const result = await new AddStartPhotoCommandHandler(f.uow as any).handle(
      new AddStartPhotoCommand({
        payload: { ...f.payload, startPhotoKey: 'start' },
      }),
    );
    expect(result.unwrap()).toBe(f.report);
    expect(f.repo.saveOwnerContent).not.toHaveBeenCalled();
  });
  it('does not persist content when a photo belongs to another report', async () => {
    const f = fixture();
    f.repo.checkPhotoKeysAvailable.mockResolvedValue(
      Result.fail(new Error('foreign photo')) as any,
    );
    await expect(
      new UpdateReportCommandHandler(f.uow as any).handle(
        new UpdateReportCommand({ payload: f.payload }),
      ),
    ).rejects.toThrow('foreign photo');
    expect(f.repo.saveOwnerContent).not.toHaveBeenCalled();
  });
  it('rechecks current status after loading before applying a late owner edit', async () => {
    const f = fixture(ReportStatus.pending);
    await expect(
      new UpdateReportCommandHandler(f.uow as any).handle(
        new UpdateReportCommand({ payload: { ...f.payload, crosses: 200 } }),
      ),
    ).rejects.toThrow();
    expect(f.repo.saveOwnerContent).not.toHaveBeenCalled();
    expect(f.report.getCopiedProps().stitchesRaw.crosses).toBe(100);
  });
});
