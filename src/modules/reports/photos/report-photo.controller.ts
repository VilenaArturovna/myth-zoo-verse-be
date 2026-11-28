import {
  Controller,
  Get,
  Post,
  Param,
  ParseUUIDPipe,
  ParseEnumPipe,
  UploadedFile,
  UseInterceptors,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { MyId } from '@src/common';
import { routes } from '@libs/routes';
import { ReportPhotoService } from './report-photo.service';
import { ReportPhotoType } from './report-photo.type';
import { ReportImageUpload } from './report-image';

@ApiTags('reports/report')
@ApiBearerAuth()
@Controller()
export class ReportPhotoController {
  constructor(private readonly photos: ReportPhotoService) {}
  @Post(routes.reports.photo)
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Upload or replace a report photo (draft/rejected owner only)',
  })
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('type', new ParseEnumPipe(ReportPhotoType)) type: ReportPhotoType,
    @MyId() userId: string,
    @UploadedFile() file: ReportImageUpload,
  ) {
    return this.photos.upload(id, userId, type, file);
  }
  @Get(routes.reports.photo)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOperation({
    summary: 'Get a temporary private photo URL (owner or assigned reviewer)',
  })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('type', new ParseEnumPipe(ReportPhotoType)) type: ReportPhotoType,
    @MyId() userId: string,
  ) {
    return this.photos.signedPhoto(id, userId, type);
  }
}
