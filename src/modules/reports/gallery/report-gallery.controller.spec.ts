import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Result } from '@libs/utils';
import { routes } from '@libs/routes';
import { JwtAuthGuard } from '@modules/auth/guards/jwt-auth.guard';
import { ReportGalleryController } from './report-gallery.controller';
import { ReportGalleryRequestDto } from './report-gallery.dto';
import {
  GetPublicReportHandler,
  GetReportGalleryHandler,
  GetPublicReportQuery,
  GetReportGalleryQuery,
} from './report-gallery.query';
import { ReportsModule } from '../reports.module';
import { GetOneReportController } from '../queries/report/get-one-report/get-one-report.controller';

describe('Public gallery CQRS routes', () => {
  it.each(['page', 'one'])(
    'allows unauthenticated %s access through the existing JWT guard',
    (method) => {
      const guard = new JwtAuthGuard(new Reflector());
      const context: any = {
        getHandler: () => ReportGalleryController.prototype[method],
        getClass: () => ReportGalleryController,
      };
      expect(guard.canActivate(context)).toBe(true);
    },
  );
  it('registers the static gallery route before the protected report-by-ID controller', () => {
    const controllers = Reflect.getMetadata('controllers', ReportsModule);
    expect(controllers.indexOf(ReportGalleryController)).toBeLessThan(
      controllers.indexOf(GetOneReportController),
    );
    expect(routes.reports.gallery).toBe('/reports/gallery');
    expect(routes.reports.galleryById).toBe('/reports/gallery/:id');
    expect(
      new Reflector().getAllAndOverride('isPublic', [
        GetOneReportController.prototype.getOneReport,
        GetOneReportController,
      ]),
    ).toBeUndefined();
  });
  it('transforms query values and bounds the page size', () => {
    expect(validateSync(new ReportGalleryRequestDto())).toEqual([]);
    expect(
      validateSync(
        plainToInstance(ReportGalleryRequestDto, { page: '2', limit: '50' }),
      ),
    ).toEqual([]);
    expect(
      validateSync(plainToInstance(ReportGalleryRequestDto, { limit: '51' }))
        .length,
    ).toBeGreaterThan(0);
  });
  it('validates optional author UUID independently from the username', () => {
    expect(
      validateSync(
        plainToInstance(ReportGalleryRequestDto, {
          authorId: '00000000-0000-4000-8000-000000000001',
        }),
      ),
    ).toEqual([]);
    for (const authorId of [
      'bad',
      '',
      ['00000000-0000-4000-8000-000000000001'],
    ])
      expect(
        validateSync(
          plainToInstance(ReportGalleryRequestDto, { authorId }),
        ).some((e) => e.property === 'authorId'),
      ).toBe(true);
  });
  it('dispatches dedicated public queries and unwraps controlled errors', async () => {
    const bus = {
      execute: jest.fn(async (_query: any) => Result.ok({ data: [] })),
    };
    const controller = new ReportGalleryController(bus as any);
    await controller.page(new ReportGalleryRequestDto());
    expect(bus.execute.mock.calls[0][0]).toBeInstanceOf(GetReportGalleryQuery);
    await controller.one('id');
    expect(bus.execute.mock.calls[1][0]).toBeInstanceOf(GetPublicReportQuery);
    bus.execute.mockResolvedValue(Result.fail(new Error('unavailable')) as any);
    await expect(controller.one('id')).rejects.toThrow('unavailable');
  });
  it('keeps query handlers on the existing Result contract', async () => {
    const gallery = {
      page: jest.fn(async () => ({ data: [] })),
      one: jest.fn(async () => ({ id: 'id' })),
    };
    expect(
      (
        await new GetReportGalleryHandler(gallery as any).execute(
          new GetReportGalleryQuery({ params: new ReportGalleryRequestDto() }),
        )
      ).isErr,
    ).toBe(false);
    expect(gallery.page).toHaveBeenCalledWith(1, 20, undefined);
    expect(
      (
        await new GetPublicReportHandler(gallery as any).execute(
          new GetPublicReportQuery({ params: { id: 'id' } }),
        )
      ).isErr,
    ).toBe(false);
    gallery.one.mockRejectedValue(new Error('not found'));
    expect(
      (
        await new GetPublicReportHandler(gallery as any).execute(
          new GetPublicReportQuery({ params: { id: 'id' } }),
        )
      ).isErr,
    ).toBe(true);
  });
});
