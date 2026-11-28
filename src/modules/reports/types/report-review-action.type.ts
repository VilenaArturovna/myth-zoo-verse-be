export enum ReportReviewAction {
  approved = 'approved',
  rejected = 'rejected',
  skipped = 'skipped',
  expired = 'expired',
}
export type ReportReviewDecision = Exclude<
  ReportReviewAction,
  ReportReviewAction.expired
>;
