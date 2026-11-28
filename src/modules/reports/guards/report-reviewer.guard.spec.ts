import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import { Role } from '@modules/users/types';
import { ReportReviewerGuard } from './report-reviewer.guard';
import { GetNextReportController } from '../queries/report/get-next-report/get-next-report.controller';
import { ReviewReportController } from '../commands/report/review-report/review-report.controller';
import { ApproveReportController } from '../commands/report/approve-report/approve-report.controller';
import { RejectReportController } from '../commands/report/reject-report/reject-report.controller';
import { SkipReportController } from '../commands/report/skip-report/skip-report.controller';
import { ReportsModule } from '../reports.module';

const context = (role?: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        user: role ? { id: 'authenticated-user', role } : undefined,
      }),
    }),
  }) as unknown as ExecutionContext;

describe('Report reviewer permissions', () => {
  const guard = new ReportReviewerGuard();
  it.each([Role.user, undefined, 'unknown'])('rejects role %s', (role) => {
    expect(() => guard.canActivate(context(role))).toThrow(ForbiddenException);
  });
  it.each([Role.reviewer, Role.admin])('allows role %s', (role) => {
    expect(guard.canActivate(context(role))).toBe(true);
  });
  it.each([
    GetNextReportController,
    ReviewReportController,
    ApproveReportController,
    RejectReportController,
    SkipReportController,
  ])('protects %p on every review action', (controller) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(
      ReportReviewerGuard,
    );
  });
  it('registers the guard in ReportsModule', () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.PROVIDERS, ReportsModule),
    ).toContain(ReportReviewerGuard);
  });
});
