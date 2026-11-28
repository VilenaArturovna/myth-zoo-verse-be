const sharp: typeof import('sharp').default = require('sharp');
import {
  EmbroideryImageService,
  EMBROIDERY_IMAGE_MAX_BYTES,
} from './photo-image.service';

const service = new EmbroideryImageService();
const file = (buffer: Buffer, mimetype: string) => ({
  buffer,
  mimetype,
  size: buffer.length,
  originalname: 'untrusted-name.heic',
});
describe('Embroidery image processing with real CommonJS Sharp', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'accepts %s content independent of filename and produces separate safe WebP derivatives',
    async (format) => {
      const source = sharp({
        create: { width: 300, height: 200, channels: 3, background: '#c08040' },
      });
      const input = await source[format]().toBuffer();
      const result = await service.prepare(file(input, `image/${format}`));
      expect(result.sourceSizeBytes).toBe(input.length);
      expect(await sharp(result.main).metadata()).toMatchObject({
        format: 'webp',
        width: 300,
        height: 200,
      });
      expect(await sharp(result.thumbnail).metadata()).toMatchObject({
        format: 'webp',
        width: 300,
        height: 200,
      });
      expect(result.main).not.toBe(result.thumbnail);
      expect(result.main).not.toBe(input);
    },
  );
  it('preserves transparency and proportions without flattening or enlarging the image', async () => {
    const input = await sharp({
      create: {
        width: 120,
        height: 300,
        channels: 4,
        background: { r: 100, g: 40, b: 120, alpha: 0.4 },
      },
    })
      .png()
      .toBuffer();
    const result = await service.prepare(file(input, 'image/png'));
    expect(await sharp(result.main).metadata()).toMatchObject({
      hasAlpha: true,
      width: 120,
      height: 300,
    });
    const raw = await sharp(result.main)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(raw.data[3]).toBe(102);
  });
  it('keeps detailed main images far above avatar resolution and makes only the preview small', async () => {
    const input = await sharp({
      create: { width: 5000, height: 2000, channels: 3, background: '#dedede' },
    })
      .jpeg()
      .toBuffer();
    const result = await service.prepare(file(input, 'image/jpeg'));
    expect([result.width, result.height]).toEqual([5000, 2000]);
    expect([result.thumbnailWidth, result.thumbnailHeight]).toEqual([640, 256]);
    expect(await sharp(result.main).metadata()).toMatchObject({
      width: 5000,
      height: 2000,
    });
  });
  it('limits excessive long edges without cropping or imposing a tiny output-byte target', async () => {
    const input = await sharp({
      create: { width: 9000, height: 900, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    const result = await service.prepare(file(input, 'image/png'));
    expect([result.width, result.height]).toEqual([8000, 800]);
    expect([result.thumbnailWidth, result.thumbnailHeight]).toEqual([640, 64]);
  });
  it('applies EXIF orientation and strips EXIF, GPS-capable metadata and ICC profiles', async () => {
    const input = await sharp({
      create: { width: 300, height: 100, channels: 3, background: '#aabbee' },
    })
      .withMetadata({
        orientation: 6,
        exif: {
          IFD0: { Artist: 'private', ImageDescription: 'private-location' },
        },
      })
      .jpeg()
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const result = await service.prepare(file(input, 'image/jpeg'));
    for (const buffer of [result.main, result.thumbnail]) {
      const metadata = await sharp(buffer).metadata();
      expect(metadata).toMatchObject({ width: 100, height: 300 });
      expect(metadata.orientation).toBeUndefined();
      expect(metadata.exif).toBeUndefined();
      expect(metadata.icc).toBeUndefined();
      expect(metadata.xmp).toBeUndefined();
    }
  });
  it.each([
    ['heic', 'image/heic', Buffer.from('0000ftypheic')],
    ['heif', 'image/heif', Buffer.from('0000ftypheif')],
    ['gif', 'image/gif', Buffer.from('GIF89a')],
    ['svg', 'image/svg+xml', Buffer.from('<svg/>')],
    ['disguised heic', 'image/png', Buffer.from('0000ftypheic')],
    ['disguised gif', 'image/jpeg', Buffer.from('GIF89a')],
  ])(
    'rejects unsupported %s without conversion',
    async (_format, mime, bytes) => {
      await expect(
        service.prepare(file(bytes as Buffer, mime as string)),
      ).rejects.toMatchObject({ status: 415 });
    },
  );
  it('checks the MIME against actual bytes and rejects corrupt content rather than trusting the extension', async () => {
    const input = await sharp({
      create: { width: 100, height: 100, channels: 3, background: '#888888' },
    })
      .png()
      .toBuffer();
    await expect(
      service.prepare(file(input, 'image/jpeg')),
    ).rejects.toMatchObject({ status: 415 });
    await expect(
      service.prepare(file(input.subarray(0, 45), 'image/png')),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.prepare({ ...file(input, 'image/png'), size: input.length - 1 }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('uses the explicit 5 MB source limit and a clear frontend error', async () => {
    const promise = service.prepare(
      file(Buffer.alloc(EMBROIDERY_IMAGE_MAX_BYTES + 1), 'image/png'),
    );
    await expect(promise).rejects.toMatchObject({
      status: 413,
      message: expect.stringContaining('5 МБ'),
    });
  });
});
