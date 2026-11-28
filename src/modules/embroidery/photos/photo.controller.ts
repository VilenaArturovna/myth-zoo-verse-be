import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { MyId, Public } from '@src/common';
import { EmbroideryImageUpload } from './photo-image.service';
import { CoverTypeDto, CoverUploadDto } from './photo.dto';
import { EmbroideryPhotoReadGuard } from './photo-read.guard';
import {
  EmbroideryCoverUploadInterceptor,
  EmbroideryProcessUploadInterceptor,
} from './photo-upload.interceptor';
import {
  UploadEmbroideryCoverCommand,
  UploadEmbroideryProcessPhotoCommand,
  ChangeEmbroideryCoverTypeCommand,
  RemoveEmbroideryCoverCommand,
  RemoveEmbroideryPhotoCommand,
  GetEmbroideryCoverQuery,
  GetEmbroideryPhotosQuery,
} from './photo.cqrs';

type PhotoRequest = Request & { user?: { id: string } };
@ApiTags('embroidery/photos')
@Controller('embroidery/projects/:id')
export class EmbroideryPhotoController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @Post('cover')
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(EmbroideryCoverUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        type: { type: 'string', enum: ['manufacturer', 'personal'] },
      },
    },
  })
  async uploadCover(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: EmbroideryImageUpload,
    @Body() input: CoverUploadDto,
  ) {
    return (
      await this.commands.execute(
        new UploadEmbroideryCoverCommand(userId, id, file, input),
      )
    ).unwrap();
  }
  @Patch('cover')
  @ApiBearerAuth()
  async changeCover(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CoverTypeDto,
  ) {
    return (
      await this.commands.execute(
        new ChangeEmbroideryCoverTypeCommand(userId, id, input.type),
      )
    ).unwrap();
  }
  @Delete('cover')
  @ApiBearerAuth()
  @HttpCode(204)
  async removeCover(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    (
      await this.commands.execute(new RemoveEmbroideryCoverCommand(userId, id))
    ).unwrap();
  }
  @Public()
  @UseGuards(EmbroideryPhotoReadGuard)
  @Get('cover')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async cover(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: PhotoRequest,
  ) {
    return (
      await this.queries.execute(
        new GetEmbroideryCoverQuery(id, request.user?.id),
      )
    ).unwrap();
  }
  @Post('photos')
  @ApiBearerAuth()
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(EmbroideryProcessUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  async uploadPhoto(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: EmbroideryImageUpload,
  ) {
    return (
      await this.commands.execute(
        new UploadEmbroideryProcessPhotoCommand(userId, id, file),
      )
    ).unwrap();
  }
  @Public()
  @UseGuards(EmbroideryPhotoReadGuard)
  @Get('photos')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async photos(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: PhotoRequest,
  ) {
    return (
      await this.queries.execute(
        new GetEmbroideryPhotosQuery(id, request.user?.id),
      )
    ).unwrap();
  }
  @Delete('photos/:photoId')
  @ApiBearerAuth()
  @HttpCode(204)
  async removePhoto(
    @MyId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    (
      await this.commands.execute(
        new RemoveEmbroideryPhotoCommand(userId, id, photoId),
      )
    ).unwrap();
  }
}
