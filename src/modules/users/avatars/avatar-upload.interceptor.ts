import {
  CallHandler,
  ExecutionContext,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { reportPhotoUploadOptions } from '@modules/reports/photos/report-image';
import { AVATAR_MAX_BYTES } from './user-avatar.service';

@Injectable()
export class AvatarUploadInterceptor extends FileInterceptor(
  'file',
  reportPhotoUploadOptions(AVATAR_MAX_BYTES + 1),
) {
  async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error?.getStatus?.() === 413)
        throw new PayloadTooLargeException(
          'Максимальный размер фотографии — 10 МБ.',
        );
      throw error;
    }
  }
}
