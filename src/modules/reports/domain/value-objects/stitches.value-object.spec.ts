import { StitchesVO } from './stitches.value-object';
import { SendToReviewReportRequestDto } from '../../commands/report/send-to-review-report/send-to-review-report.request.dto';
import { validateSync } from 'class-validator';
const fields = [
  'crosses',
  'halfCrosses',
  'backstitch',
  'petits',
  'beads',
] as const;
describe('Stitch normalization and input validation', () => {
  it.each([
    ['crosses', 10, 10],
    ['halfCrosses', 10, 5],
    ['backstitch', 10, 5],
    ['petits', 15, 10],
    ['beads', 15, 10],
  ])('%s uses its coefficient', (field, value, expected) => {
    expect(new StitchesVO({ [field]: value }).calcNormalized()).toBe(expected);
  });
  it('rounds once after adding all types, including backstitch and decorative seams', () => {
    expect(
      new StitchesVO({
        crosses: 98,
        halfCrosses: 1,
        backstitch: 1,
        petits: 1,
        beads: 1,
      }).calcNormalized(),
    ).toBe(101);
    expect(
      new StitchesVO({ halfCrosses: 1, backstitch: 1 }).calcNormalized(),
    ).toBe(1);
  });
  it('defaults missing fields to zero and serializes backstitch explicitly for old JSON records', () => {
    expect(StitchesVO.toJSON(new StitchesVO({ crosses: 100 }))).toEqual({
      crosses: 100,
      halfCrosses: 0,
      backstitch: 0,
      petits: 0,
      beads: 0,
    });
    expect(new StitchesVO().calcNormalized()).toBe(0);
  });
  it.each(fields)(
    'rejects invalid %s in both DTO and value object',
    (field) => {
      for (const value of [
        -1,
        1.5,
        NaN,
        Infinity,
        '2',
        null,
        true,
        {},
        Number.MAX_SAFE_INTEGER + 1,
      ]) {
        expect(() => new StitchesVO({ [field]: value } as any)).toThrow();
        const dto = Object.assign(new SendToReviewReportRequestDto(), {
          [field]: value,
        });
        expect(
          validateSync(dto).some((error) => error.property === field),
        ).toBe(true);
      }
    },
  );
  it('accepts partial and empty content DTOs; submission requirements belong to the transition', () => {
    expect(validateSync(new SendToReviewReportRequestDto())).toEqual([]);
    expect(
      validateSync(
        Object.assign(new SendToReviewReportRequestDto(), { backstitch: 200 }),
      ),
    ).toEqual([]);
  });
  it('rejects combined totals that cannot be represented as safe integers', () => {
    expect(
      () =>
        new StitchesVO({ crosses: Number.MAX_SAFE_INTEGER, halfCrosses: 10 }),
    ).toThrow();
  });
});
