import { STITCH_FIELDS, StitchCounts } from './analytics.types';

export const ceilDivide = (numerator: bigint, denominator: bigint) => {
  if (numerator < 0n || denominator <= 0n)
    throw new Error('Invalid nonnegative ratio');
  return (numerator + denominator - 1n) / denominator;
};
export function normalizeStitches(counts: StitchCounts): bigint {
  // Common denominator 6: crosses=6/6, half/back=3/6, petits/beads=4/6.
  return ceilDivide(
    6n * BigInt(counts.crosses) +
      3n * (BigInt(counts.halfCrosses) + BigInt(counts.backstitch)) +
      4n * (BigInt(counts.petits) + BigInt(counts.beads)),
    6n,
  );
}
export function zeroStitches(): StitchCounts {
  return {
    crosses: '0',
    halfCrosses: '0',
    petits: '0',
    beads: '0',
    backstitch: '0',
  };
}
export function addStitches(a: StitchCounts, b: StitchCounts): StitchCounts {
  return Object.fromEntries(
    STITCH_FIELDS.map((key) => [
      key,
      (BigInt(a[key]) + BigInt(b[key])).toString(),
    ]),
  ) as StitchCounts;
}
export function decimalRatio(
  numerator: bigint,
  denominator: bigint,
  digits = 4,
): string {
  if (numerator < 0n || denominator <= 0n)
    throw new Error('Invalid nonnegative ratio');
  const scale = 10n ** BigInt(digits);
  // One final round, half up. Integer sums and forecast fractions are never rounded here.
  const scaled = (numerator * scale + denominator / 2n) / denominator;
  return `${scaled / scale}.${String(scaled % scale).padStart(digits, '0')}`;
}
export const percentageString = (units: bigint) => decimalRatio(units, 10000n);
export function exactRate(numerator: bigint, denominator: bigint) {
  return {
    value: decimalRatio(numerator, denominator, 12),
    numerator: numerator.toString(),
    denominator: denominator.toString(),
  };
}
