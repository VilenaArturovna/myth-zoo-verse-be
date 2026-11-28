import { DateVO, S3VO, UuidVO } from '@libs/value-objects';
import { ReportEntity } from './report.entity';
import { CodeWordEntity } from './code-word.entity';
import { StitchesVO } from '../value-objects';
import { ReportStatus } from '../../types';
import { applyReportContent } from '../../commands/report/report-content';
const OWNER = new UuidVO('00000000-0000-4000-8000-000000000001');
function report(status = ReportStatus.draft, overrides: any = {}) {
  return new ReportEntity({
    props: {
      userId: OWNER,
      codeWord: CodeWordEntity.create({ word: 'Роза', isActive: true }),
      status,
      stitchesRaw: new StitchesVO({ crosses: 100 }),
      stitchesNormalized: 100,
      startPhotoKey: new S3VO('start'),
      finishPhotoKey: new S3VO('finish'),
      ...overrides,
    },
  });
}
describe('Report content lifecycle', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each([ReportStatus.draft, ReportStatus.rejected])(
    'allows gradual %s editing below the submission minimum',
    (status) => {
      const r = report(status);
      r.update({ stitchesRaw: new StitchesVO() });
      expect(r.getCopiedProps().stitchesNormalized).toBe(0);
      expect(() => r.sendToReview()).toThrow();
      expect(r.getCopiedProps().status).toBe(status);
    },
  );
  it.each([ReportStatus.draft, ReportStatus.rejected])(
    'rejects 99 at %s submission regardless of stored normalized count',
    (status) => {
      const r = report(status, {
        stitchesNormalized: 999,
        stitchesRaw: new StitchesVO({ crosses: 99 }),
      });
      expect(() => r.sendToReview()).toThrow();
      expect(r.getCopiedProps().submittedAt).toBeUndefined();
    },
  );
  it('allows the rounded final value 100 and recalculates it exclusively from raw stitches', () => {
    const r = report(ReportStatus.draft, {
      stitchesNormalized: 0,
      stitchesRaw: new StitchesVO({ crosses: 98, halfCrosses: 1, petits: 1 }),
    });
    r.sendToReview();
    expect(r.getCopiedProps().stitchesNormalized).toBe(100);
  });
  it.each(['startPhotoKey', 'finishPhotoKey'])(
    'refuses submission without %s',
    (key) => {
      for (const value of [undefined, new S3VO(''), new S3VO(' \t')])
        expect(() =>
          report(ReportStatus.draft, { [key]: value }).sendToReview(),
        ).toThrow();
    },
  );
  it('requires no additional screenshot', () => {
    const r = report();
    r.sendToReview();
    expect(r.getCopiedProps().status).toBe(ReportStatus.pending);
  });
  it.each([ReportStatus.pending, ReportStatus.inReview, ReportStatus.approved])(
    'forbids all owner mutations in %s',
    (status) => {
      const r = report(status),
        before = r.getCopiedProps();
      expect(() => r.update({ userComment: 'changed' })).toThrow();
      expect(() => r.addStartPhoto(new S3VO('replacement'))).toThrow();
      expect(() => r.sendToReview()).toThrow();
      expect(r.getCopiedProps()).toEqual(before);
    },
  );
  it('allows early start photo upload and its replacement after rejection', () => {
    for (const status of [ReportStatus.draft, ReportStatus.rejected]) {
      const r = report(status);
      r.addStartPhoto(new S3VO('new-start'));
      expect(r.getCopiedProps().startPhotoKey.value).toBe('new-start');
    }
  });
  it('preserves identity, word and rejection comments through unlimited correction/resubmission cycles', () => {
    const r = report(ReportStatus.rejected, {
      reviewerComment: 'Первое замечание',
      submittedAt: new DateVO('2026-01-01'),
    });
    const id = r.id.value,
      word = r.codeWordId.value;
    const now = new DateVO('2026-11-15T10:00:00Z');
    jest.spyOn(DateVO, 'now').mockReturnValue(now);
    for (let round = 0; round < 3; round++) {
      applyReportContent(r, {
        crosses: 100,
        backstitch: 2,
        userComment: `Исправлено ${round}`,
      });
      r.sendToReview();
      expect(r.getCopiedProps().submittedAt.ISOString).toBe(now.ISOString);
      expect(r.getCopiedProps().reviewerComment).toBe(
        round ? `Замечание ${round - 1}` : 'Первое замечание',
      );
      expect(r.id.value).toBe(id);
      expect(r.codeWordId.value).toBe(word);
      r.startReview(OWNER);
      r.reject(`Замечание ${round}`);
    }
  });
  it('preserves omitted content and ignores client normalized totals, status, owner and code word', () => {
    const r = report();
    const original = r.getCopiedProps();
    applyReportContent(r, {
      backstitch: 2,
      stitchesNormalized: 9999,
      status: 'approved',
      userId: 'foreign',
      codeWord: 'fake',
    } as any);
    const p = r.getCopiedProps();
    expect(p.stitchesNormalized).toBe(101);
    expect(p.stitchesRaw.crosses).toBe(100);
    expect(p.startPhotoKey.value).toBe('start');
    expect(p.status).toBe(ReportStatus.draft);
    expect(p.codeWord).toEqual(original.codeWord);
    expect(p.userId.value).toBe(OWNER.value);
  });
  it('rejects another owner', () => {
    expect(() => report().checkIsMyReport(UuidVO.generate())).toThrow();
  });
  it('allows any number of reports to be submitted for the same owner', () => {
    const reports = Array.from({ length: 5 }, () => report());
    reports.forEach((r) => r.sendToReview());
    expect(
      reports.every((r) => r.getCopiedProps().status === ReportStatus.pending),
    ).toBe(true);
  });
});
