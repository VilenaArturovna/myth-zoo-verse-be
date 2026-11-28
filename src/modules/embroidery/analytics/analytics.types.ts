import { EmbroideryProjectStatus, EmbroideryTrackingMethod } from '../types';

export const STITCH_FIELDS = [
  'crosses',
  'halfCrosses',
  'petits',
  'beads',
  'backstitch',
] as const;
export type StitchField = (typeof STITCH_FIELDS)[number];
// Aggregated integers are strings on the wire, including values above Number.MAX_SAFE_INTEGER.
export type StitchCounts = Record<StitchField, string>;
export interface AnalyticsProject {
  id: string;
  status: EmbroideryProjectStatus;
  trackingMethod: EmbroideryTrackingMethod;
  startedAt: string | null;
  completedAt: string | null;
  initialCrosses: number;
  initialHalfCrosses: number;
  initialPetits: number;
  initialBeads: number;
  initialBackstitch: number;
  totalCrosses: number | null;
  totalHalfCrosses: number | null;
  totalPetits: number | null;
  totalBeads: number | null;
  totalBackstitch: number | null;
  initialPercentage: string;
  initialMinutes: number;
}
export interface Aggregate extends StitchCounts {
  entryCount: string;
  percentageDelta: string;
  recordedMinutes: string;
  missingTimeEntries: string;
  zeroTimeEntries: string;
  timedEntryCount: string;
  timedMinutes: string;
  timedCrosses: string;
  timedHalfCrosses: string;
  timedPetits: string;
  timedBeads: string;
  timedBackstitch: string;
  firstReportDate: string | null;
  lastReportDate: string | null;
}
export interface Period {
  from: string;
  to: string;
}
export interface PeriodAggregate extends Aggregate {
  periodStart: string;
}
export interface WindowAggregate extends Aggregate {
  hasHistory: boolean;
}
export interface ExactRate {
  value: string;
  // Exact fraction in the displayed unit; forecasts use it before any display rounding.
  numerator: string;
  denominator: string;
}
export interface Tempo {
  unit: 'normalizedStitches' | 'percentagePoints';
  period: Period | null;
  dayCount: number;
  dayBasis: 'active' | 'calendar';
  volume: string | null;
  ratePerDay: ExactRate | null;
  reason: 'insufficient_data' | null;
  detail: string | null;
}
