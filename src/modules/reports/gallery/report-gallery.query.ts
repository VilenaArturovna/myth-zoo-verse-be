import { QueryHandler } from '@nestjs/cqrs';
import { QueryBase } from '@libs/base-classes';
import { Result } from '@libs/utils';
import { ReportGalleryService } from './report-gallery.service';
import { ReportGalleryRequestDto } from './report-gallery.dto';
export class GetReportGalleryQuery extends QueryBase<ReportGalleryRequestDto> {}
export class GetPublicReportQuery extends QueryBase<{ id: string }> {}
@QueryHandler(GetReportGalleryQuery)
export class GetReportGalleryHandler {
  constructor(private readonly gallery: ReportGalleryService) {}
  async execute(query: GetReportGalleryQuery) {
    try {
      return Result.ok(
        await this.gallery.page(
          query.params?.page,
          query.params?.limit,
          query.params?.authorId,
        ),
      );
    } catch (error) {
      return Result.fail(error);
    }
  }
}
@QueryHandler(GetPublicReportQuery)
export class GetPublicReportHandler {
  constructor(private readonly gallery: ReportGalleryService) {}
  async execute(query: GetPublicReportQuery) {
    try {
      return Result.ok(await this.gallery.one(query.params.id));
    } catch (error) {
      return Result.fail(error);
    }
  }
}
