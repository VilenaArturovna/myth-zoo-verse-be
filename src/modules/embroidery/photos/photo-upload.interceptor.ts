import {
  CallHandler,
  ExecutionContext,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { reportPhotoUploadOptions } from '@modules/reports/photos/report-image';
import { EMBROIDERY_IMAGE_MAX_BYTES } from './photo-image.service';

export const processUploadOptions = reportPhotoUploadOptions(
  EMBROIDERY_IMAGE_MAX_BYTES + 1,
);
export const coverUploadOptions = {
  ...processUploadOptions,
  limits: {
    ...processUploadOptions.limits,
    fields: 1,
    fieldSize: 64,
    parts: 3,
  },
};
@Injectable()
export class EmbroideryCoverUploadInterceptor extends FileInterceptor(
  'file',
  coverUploadOptions,
) {
  async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error?.getStatus?.() === 413)
        throw new PayloadTooLargeException(
          'Максимальный размер фотографии — 5 МБ.',
        );
      throw error;
    }
  }
}
@Injectable()
export class EmbroideryProcessUploadInterceptor extends FileInterceptor(
  'file',
  processUploadOptions,
) {
  async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error?.getStatus?.() === 413)
        throw new PayloadTooLargeException(
          'Максимальный размер фотографии — 5 МБ.',
        );
      throw error;
    }
  }
}
