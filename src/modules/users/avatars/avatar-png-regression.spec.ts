const sharp: typeof import('sharp').default = require('sharp');
import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { UserAvatarService } from './user-avatar.service';
import {
  imageProcessingError,
  validateReportImage,
} from '@modules/reports/photos/report-image';
const ID = '00000000-0000-4000-8000-000000000001';
const MAX = 10 * 1024 * 1024;
function fixture() {
  const repository = {
    avatarState: jest.fn(async () => ({
      id: ID,
      avatarVersion: 'v1',
      avatarKey: null,
    })),
    swapAvatar: jest.fn(async () => true),
    cleanupKeys: jest.fn(async () => []),
  };
  const storage = { upload: jest.fn(async (..._args: any[]) => undefined) };
  return {
    storage,
    service: new UserAvatarService(
      repository as any,
      storage as any,
      { get: () => ({ enabled: true }) } as any,
    ),
  };
}
describe('Real Sharp PNG avatar regression (only S3/DB mocked)', () => {
  it('processes the actual user PNG through metadata, decoding and WebP encoding', async () => {
    const buffer = readFileSync(
      join(__dirname, 'fixtures/avatar-regression.png'),
    );
    expect(await sharp(buffer).metadata()).toMatchObject({
      width: 1199,
      height: 1312,
      format: 'png',
    });
    const f = fixture();
    await f.service.upload(ID, {
      buffer,
      size: buffer.length,
      mimetype: 'image/png',
    });
    const [key, output, mime] = f.storage.upload.mock.calls[0];
    expect(key).toMatch(/\.webp$/);
    expect(mime).toBe('image/webp');
    expect(await sharp(output).metadata()).toMatchObject({
      format: 'webp',
      width: 468,
      height: 512,
    });
  });
  it('preserves transparency and aspect ratio in RGBA 1199x1312, removing metadata', async () => {
    const buffer = await sharp({
      create: {
        width: 1199,
        height: 1312,
        channels: 4,
        background: { r: 80, g: 40, b: 120, alpha: 0.5 },
      },
    })
      .withMetadata()
      .png()
      .toBuffer();
    const f = fixture();
    await f.service.upload(ID, {
      buffer,
      size: buffer.length,
      mimetype: 'image/png',
    });
    const metadata = await sharp(f.storage.upload.mock.calls[0][1]).metadata();
    expect(metadata).toMatchObject({
      format: 'webp',
      width: 468,
      height: 512,
      hasAlpha: true,
    });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
  });
  it('rejects truncated PNG bytes before S3', async () => {
    const full = readFileSync(
      join(__dirname, 'fixtures/avatar-regression.png'),
    );
    const buffer = full.subarray(0, 1000);
    const f = fixture();
    await expect(
      f.service.upload(ID, {
        buffer,
        size: buffer.length,
        mimetype: 'image/png',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.storage.upload).not.toHaveBeenCalled();
  });
  it('retains the 40-million-pixel guard', async () => {
    const buffer = await sharp({
      create: { width: 6400, height: 6400, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    await expect(
      validateReportImage({ buffer, size: buffer.length }, MAX),
    ).rejects.toThrow('разрешение');
  });
  it.each([
    ['Input image exceeds pixel limit', 400, 'разрешение'],
    ['pngload: unexpected end', 400, 'декодировать'],
    ['Input buffer contains unsupported image format', 415, 'Формат'],
  ])('classifies Sharp error %s', (message, status, text) => {
    try {
      imageProcessingError(new Error(message), 'validation');
    } catch (error) {
      expect(error.getStatus()).toBe(status);
      expect(error.message).toContain(text);
    }
  });
  it('logs internal failures without treating them as corrupted files or leaking details', () => {
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    try {
      expect(() =>
        imageProcessingError(new TypeError('private-path secret'), 'avatar'),
      ).toThrow('Попробуйте позже');
      expect(log).toHaveBeenCalledWith({
        event: 'image_processing_failed',
        stage: 'avatar',
        category: 'type_error',
      });
    } finally {
      log.mockRestore();
    }
  });
});
