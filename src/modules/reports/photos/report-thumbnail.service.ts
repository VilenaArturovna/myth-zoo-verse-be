import { Injectable } from '@nestjs/common';
const sharp: typeof import('sharp').default = require('sharp');

@Injectable()
export class ReportThumbnailService {
  async create(original: Buffer): Promise<Buffer> {
    // Sharp strips metadata by default. Rotate applies EXIF orientation before resize.
    return sharp(original, { limitInputPixels: 40_000_000, animated: false })
      .rotate()
      .resize({
        width: 640,
        height: 640,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 78 })
      .toBuffer();
  }
}
