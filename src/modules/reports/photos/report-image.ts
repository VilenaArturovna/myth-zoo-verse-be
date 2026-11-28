const sharp: typeof import('sharp').default = require('sharp');
import {
  BadRequestException,
  HttpException,
  InternalServerErrorException,
  Logger,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
export interface ReportImageUpload {
  buffer: Buffer;
  size: number;
  mimetype?: string;
  originalname?: string;
}
function detectImageBytes(
  file: ReportImageUpload,
  maxBytes: number,
): { extension: string; contentType: string } {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length)
    throw new BadRequestException('Выберите изображение');
  const b = file.buffer;
  if (b.length > maxBytes || file.size > maxBytes)
    throw new PayloadTooLargeException(
      'Изображение превышает допустимый размер',
    );
  // Inspect bytes, never the supplied MIME or filename. No decoding/resizing/OCR.
  if (
    b.length >= 16 &&
    b[0] === 0xff &&
    b[1] === 0xd8 &&
    b[2] === 0xff &&
    b[b.length - 2] === 0xff &&
    b[b.length - 1] === 0xd9
  )
    return { extension: 'jpg', contentType: 'image/jpeg' };
  if (
    b.length >= 33 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    b.readUInt32BE(8) === 13 &&
    b.toString('ascii', 12, 16) === 'IHDR' &&
    b.readUInt32BE(16) > 0 &&
    b.readUInt32BE(20) > 0
  )
    return { extension: 'png', contentType: 'image/png' };
  if (
    b.length >= 20 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(b.toString('ascii', 12, 16)) &&
    b.readUInt32LE(4) + 8 === b.length
  )
    return { extension: 'webp', contentType: 'image/webp' };
  throw new UnsupportedMediaTypeException(
    'Формат фотографии не поддерживается. Выберите изображение JPG, PNG или WebP.',
  );
}

export function reportPhotoUploadOptions(maxFileBytes: number) {
  // Busboy counts the closing boundary toward its part limit. Allow that boundary,
  // while files:1 and fields:0 still permit exactly one file and no text fields.
  return { limits: { fileSize: maxFileBytes, files: 1, fields: 0, parts: 2 } };
}

export function detectReportImage(file: ReportImageUpload, maxBytes: number) {
  const image = detectImageBytes(file, maxBytes);
  if (
    file.mimetype &&
    file.mimetype.split(';')[0].trim().toLowerCase() !== image.contentType
  )
    throw new UnsupportedMediaTypeException(
      'Формат фотографии не поддерживается. Выберите изображение JPG, PNG или WebP.',
    );
  return image;
}
export async function validateReportImage(
  file: ReportImageUpload,
  maxBytes: number,
) {
  const image = detectReportImage(file, maxBytes);
  try {
    const decoder = sharp(file.buffer, {
      limitInputPixels: 40_000_000,
      failOn: 'warning',
      animated: false,
    });
    const metadata = await decoder.metadata();
    if (
      metadata.format !==
        (image.extension === 'jpg' ? 'jpeg' : image.extension) ||
      (metadata.pages ?? 1) > 1
    )
      throw new UnsupportedMediaTypeException(
        'Формат фотографии не поддерживается. Выберите изображение JPG, PNG или WebP.',
      );
    if (metadata.width * metadata.height > 40_000_000)
      throw new BadRequestException(
        'Слишком большое разрешение фотографии. Допустимо не более 40 миллионов пикселей.',
      );
    await decoder
      .resize({ width: 1, height: 1, fit: 'inside' })
      .raw()
      .toBuffer();
    return image;
  } catch (error) {
    imageProcessingError(error, 'validation');
  }
}

export function imageProcessingError(
  error: unknown,
  stage: 'validation' | 'avatar',
): never {
  if (error instanceof HttpException) throw error;
  const message = error instanceof Error ? error.message : '';
  if (/pixel limit|exceeds.*pixels/i.test(message))
    throw new BadRequestException(
      'Слишком большое разрешение фотографии. Допустимо не более 40 миллионов пикселей.',
    );
  if (/unsupported image format/i.test(message))
    throw new UnsupportedMediaTypeException(
      'Формат фотографии не поддерживается. Выберите изображение JPG, PNG или WebP.',
    );
  if (
    /pngload|jpegload|webpload|libspng|VipsJpeg|corrupt|invalid image|premature|unexpected end|Input buffer|decoder failure/i.test(
      message,
    )
  )
    throw new BadRequestException(
      'Не удалось декодировать фотографию. Файл повреждён.',
    );
  new Logger('ImageProcessing').error({
    event: 'image_processing_failed',
    stage,
    category: error instanceof TypeError ? 'type_error' : 'internal_error',
  });
  throw new InternalServerErrorException(
    'Не удалось обработать фотографию. Попробуйте позже.',
  );
}
