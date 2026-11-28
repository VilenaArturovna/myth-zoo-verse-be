import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { QueryBus } from '@nestjs/cqrs';
import { JwtAuthGuard } from '@modules/auth/guards/jwt-auth.guard';
import { Role } from '@modules/users/types';
import { IS_PUBLIC_KEY } from '@src/common';
import { Result } from '@libs/utils';
import { ReportReviewerGuard } from '../guards/report-reviewer.guard';
import { ReportsModule } from '../reports.module';
import { GetOneReportController } from '../queries/report/get-one-report/get-one-report.controller';
import { ReviewQueueCountController } from './review-queue-count.controller';
import {
  GetReviewQueueCountHandler,
  GetReviewQueueCountQuery,
} from './review-queue-count.query';
import { ReviewQueueCountReadDao } from './review-queue-count.read.dao';

const ID = '00000000-0000-4000-8000-000000000001';
const context = (role?: Role) =>
  ({
    getHandler: () => ReviewQueueCountController.prototype.count,
    getClass: () => ReviewQueueCountController,
    switchToHttp: () => ({
      getRequest: () => ({
        user: role ? { id: ID, role } : undefined,
        query: { reviewerId: 'foreign' },
        body: { reviewerId: 'foreign' },
      }),
    }),
  }) as unknown as ExecutionContext;

describe('Review queue count API (CQRS and guards unit tests)', () => {
  it('registers a protected static route before report-by-ID and wires the read query', () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      ReportsModule,
    );
    expect(
      controllers.indexOf(ReviewQueueCountController),
    ).toBeGreaterThanOrEqual(0);
    expect(controllers.indexOf(ReviewQueueCountController)).toBeLessThan(
      controllers.indexOf(GetOneReportController),
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        ReviewQueueCountController.prototype.count,
      ),
    ).toBe('/reports/review-queue/count');
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ReviewQueueCountController),
    ).toContain(ReportReviewerGuard);
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      ReportsModule,
    );
    expect(providers).toEqual(
      expect.arrayContaining([
        GetReviewQueueCountHandler,
        ReviewQueueCountReadDao,
      ]),
    );
  });
  it.each([Role.reviewer, Role.admin])(
    '%s can request only the aggregate for the authenticated identity',
    async (role) => {
      expect(new ReportReviewerGuard().canActivate(context(role))).toBe(true);
      const metadata = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        ReviewQueueCountController,
        'count',
      );
      const args = Object.values(metadata) as any[];
      expect(args).toHaveLength(1);
      const currentId = args[0].factory(undefined, context(role));
      expect(currentId).toBe(ID);
      const bus = { execute: jest.fn(async () => Result.ok({ count: 3 })) };
      expect(
        await new ReviewQueueCountController(bus as unknown as QueryBus).count(
          currentId,
        ),
      ).toEqual({ count: 3 });
      expect(bus.execute).toHaveBeenCalledWith(
        new GetReviewQueueCountQuery({ params: { reviewerId: ID } }),
      );
    },
  );
  it('rejects an ordinary user with the existing role guard', () => {
    expect(() =>
      new ReportReviewerGuard().canActivate(context(Role.user)),
    ).toThrow(ForbiddenException);
  });
  it('keeps normal JWT unauthorized behavior and has no Public exemption', () => {
    const ctx = context();
    const reflector = new Reflector();
    expect(
      reflector.getAllAndOverride(IS_PUBLIC_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ]),
    ).toBeUndefined();
    expect(() =>
      new JwtAuthGuard(reflector).handleRequest(null, null, null, ctx),
    ).toThrow(UnauthorizedException);
  });
  it('unwraps the existing Result error contract', async () => {
    const error = new Error('read failed');
    const controller = new ReviewQueueCountController({
      execute: jest.fn(async () => Result.fail(error)),
    } as any);
    await expect(controller.count(ID)).rejects.toThrow(error);
  });
  it('the handler invokes only the read DAO and wraps query errors', async () => {
    const dao = { count: jest.fn(async (_id: string) => ({ count: 0 })) };
    const handler = new GetReviewQueueCountHandler(dao as any);
    const query = new GetReviewQueueCountQuery({ params: { reviewerId: ID } });
    expect((await handler.execute(query)).unwrap()).toEqual({ count: 0 });
    expect(dao.count).toHaveBeenCalledWith(ID);
    const error = new Error('database unavailable');
    dao.count.mockRejectedValue(error);
    expect(() => Result.fail(error).unwrap()).toThrow(error);
    const result = await handler.execute(query);
    expect(() => result.unwrap()).toThrow(error);
  });
});
