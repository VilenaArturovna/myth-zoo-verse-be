const sharp: typeof import('sharp').default = require('sharp');
import {
  Injectable,
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  ReportImageUpload,
  validateReportImage,
  imageProcessingError,
} from '@modules/reports/photos/report-image';

export const EMBROIDERY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const EMBROIDERY_IMAGE_MAX_PIXELS = 40_000_000;
export type EmbroideryImageUpload = ReportImageUpload;
export interface PreparedEmbroideryImage {
  main: Buffer;
  thumbnail: Buffer;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
  sourceSizeBytes: number;
}
@Injectable()
export class EmbroideryImageService {
  async prepare(file: EmbroideryImageUpload): Promise<PreparedEmbroideryImage> {
    if (
      file &&
      (file.size > EMBROIDERY_IMAGE_MAX_BYTES ||
        file.buffer?.length > EMBROIDERY_IMAGE_MAX_BYTES)
    )
      throw new PayloadTooLargeException(
        'Максимальный размер фотографии — 5 МБ.',
      );
    if (
      file &&
      !['image/jpeg', 'image/png', 'image/webp'].includes(
        file.mimetype?.split(';')[0].trim().toLowerCase(),
      )
    )
      throw new UnsupportedMediaTypeException(
        'Выберите изображение JPEG, PNG или WebP.',
      );
    await validateReportImage(file, EMBROIDERY_IMAGE_MAX_BYTES);
    if (file.size !== file.buffer.length)
      throw new BadRequestException('Некорректный размер файла');
    try {
      const options = {
        limitInputPixels: EMBROIDERY_IMAGE_MAX_PIXELS,
        failOn: 'warning' as const,
        animated: false,
      };
      // Re-encoding strips EXIF/GPS/other metadata and applies orientation without cropping.
      // Do not flatten alpha, blur, enlarge, or aim for a small byte-size target.
      const main = await sharp(file.buffer, options)
        .rotate()
        .resize({
          width: 8000,
          height: 8000,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({
          quality: 94,
          alphaQuality: 100,
          effort: 5,
          smartSubsample: true,
        })
        .toBuffer({ resolveWithObject: true });
      const thumbnail = await sharp(file.buffer, options)
        .rotate()
        .resize({
          width: 640,
          height: 640,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 78, alphaQuality: 100, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      return {
        main: main.data,
        thumbnail: thumbnail.data,
        width: main.info.width,
        height: main.info.height,
        thumbnailWidth: thumbnail.info.width,
        thumbnailHeight: thumbnail.info.height,
        sourceSizeBytes: file.buffer.length,
      };
    } catch (error) {
      imageProcessingError(error, 'validation');
    }
  }
}
