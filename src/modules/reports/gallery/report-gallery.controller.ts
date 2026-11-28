import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@src/common';
import { routes } from '@libs/routes';
import { Result } from '@libs/utils';
import {
  ReportGalleryItemDto,
  ReportGalleryRequestDto,
  ReportGalleryResponseDto,
} from './report-gallery.dto';
import {
  GetPublicReportQuery,
  GetReportGalleryQuery,
} from './report-gallery.query';

@ApiTags('reports/gallery')
@Controller()
export class ReportGalleryController {
  constructor(private readonly queries: QueryBus) {}
  @Public()
  @Get(routes.reports.gallery)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOperation({ summary: 'Public approved report gallery' })
  @ApiOkResponse({ type: ReportGalleryResponseDto })
  async page(
    @Query() params: ReportGalleryRequestDto,
  ): Promise<ReportGalleryResponseDto> {
    const result: Result<ReportGalleryResponseDto> = await this.queries.execute(
      new GetReportGalleryQuery({ params }),
    );
    return result.unwrap();
  }
  @Public()
  @Get(routes.reports.galleryById)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOperation({ summary: 'Public approved report' })
  @ApiOkResponse({ type: ReportGalleryItemDto })
  async one(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReportGalleryItemDto> {
    const result: Result<ReportGalleryItemDto> = await this.queries.execute(
      new GetPublicReportQuery({ params: { id } }),
    );
    return result.unwrap();
  }
}
