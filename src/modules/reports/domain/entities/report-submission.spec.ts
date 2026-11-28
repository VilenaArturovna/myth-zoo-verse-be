import { ReportStatus } from '@modules/reports/types';
import { DateVO, UuidVO, S3VO } from '@libs/value-objects';
import { ReportEntity } from './report.entity';
import { CodeWordEntity } from './code-word.entity';
import { StitchesVO } from '../value-objects';
import { ReportOrmMapper } from '../../database/mappers/report.orm-mapper';
import { CodeWordOrmMapper } from '../../database/mappers/code-word.orm-mapper';
import { GetNextReportDaoModel } from '../../database/read-model/report/get-next-report/get-next-report.read.dao';

describe('Report submission FIFO timestamp', () => {
  afterEach(() => jest.restoreAllMocks());
  it('records submission time, persists it and keeps it when skipping an assignment', () => {
    const submitted = new DateVO('2026-11-15T10:00:00.000Z');
    const report = new ReportEntity({
      props: {
        userId: new UuidVO('00000000-0000-4000-8000-000000000001'),
        codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
        status: ReportStatus.draft,
        startPhotoKey: new S3VO('start.jpg'),
        finishPhotoKey: new S3VO('finish.jpg'),
        stitchesNormalized: 100,
        stitchesRaw: new StitchesVO({
          crosses: 100,
          halfCrosses: 0,
          petits: 0,
          beads: 0,
        }),
      },
    });
    jest.spyOn(DateVO, 'now').mockReturnValue(submitted);
    report.sendToReview();
    expect(report.getCopiedProps().submittedAt?.ISOString).toBe(
      submitted.ISOString,
    );
    expect(new ReportOrmMapper().toOrmEntity(report).submittedAt).toBe(
      submitted.ISOString,
    );
    report.startReview(new UuidVO('00000000-0000-4000-8000-000000000002'));
    report.skip();
    expect(report.getCopiedProps().submittedAt?.ISOString).toBe(
      submitted.ISOString,
    );
  });

  it('returns the latest submission after rejection without changing creation or approval dates', () => {
    const createdAt = new DateVO('2026-11-14T09:00:00.000Z');
    const firstSubmission = new DateVO('2026-11-15T10:00:00.000Z');
    const lastSubmission = new DateVO('2026-11-16T11:00:00.000Z');
    const report = new ReportEntity({
      createdAt,
      props: {
        userId: new UuidVO('00000000-0000-4000-8000-000000000001'),
        codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
        status: ReportStatus.draft,
        startPhotoKey: new S3VO('start.jpg'),
        finishPhotoKey: new S3VO('finish.jpg'),
        stitchesNormalized: 100,
        stitchesRaw: new StitchesVO({ crosses: 100 }),
      },
    });
    jest.spyOn(DateVO, 'now').mockReturnValue(firstSubmission);
    report.sendToReview();
    report.startReview(new UuidVO('00000000-0000-4000-8000-000000000002'));
    report.reject('Исправьте отчёт');
    expect(report.getCopiedProps().submittedAt?.ISOString).toBe(
      firstSubmission.ISOString,
    );

    jest.mocked(DateVO.now).mockReturnValue(lastSubmission);
    report.sendToReview();
    const mapper = new ReportOrmMapper();
    const orm = mapper.toOrmEntity(report);
    // The code-word relation is normally loaded by the repository.
    orm.codeWord = new CodeWordOrmMapper().toOrmEntity(
      report.getCopiedProps().codeWord,
    );
    expect(orm.submittedAt).toBe(lastSubmission.ISOString);
    expect(report.createdAt.ISOString).toBe(createdAt.ISOString);
    expect(report.getCopiedProps().approvedAt).toBeUndefined();
    const dto = new GetNextReportDaoModel(mapper.toDomainEntity(orm));
    expect(dto.createdAt).toBe(createdAt.ISOString);
    expect(dto.submittedAt).toBe(lastSubmission.ISOString);
  });
});
