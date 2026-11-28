const sharp: typeof import('sharp').default = require('sharp');
import { Logger } from '@nestjs/common';
import {
  EmbroideryImageService,
  EMBROIDERY_IMAGE_MAX_BYTES,
} from './photo-image.service';
jest.mock('sharp', () => jest.fn());
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
describe('Embroidery decoder protections and error distinctions', () => {
  let pipeline: any;
  const service = new EmbroideryImageService();
  beforeEach(() => {
    pipeline = {
      metadata: jest.fn(async () => ({ format: 'png', width: 1, height: 1 })),
      toBuffer: jest.fn(async (options) =>
        options?.resolveWithObject
          ? { data: Buffer.from('encoded'), info: { width: 1, height: 1 } }
          : Buffer.from('pixel'),
      ),
    };
    for (const method of ['resize', 'raw', 'rotate', 'webp'])
      pipeline[method] = jest.fn(() => pipeline);
    jest.mocked(sharp).mockReturnValue(pipeline);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  const file = (buffer = png) => ({
    buffer,
    size: buffer.length,
    mimetype: 'image/png',
  });
  it('keeps the existing 40-million-pixel, fail-on-warning and animation guards enabled', async () => {
    await service.prepare(file());
    expect(sharp).toHaveBeenCalledWith(png, {
      limitInputPixels: 40_000_000,
      failOn: 'warning',
      animated: false,
    });
    expect(pipeline.webp).toHaveBeenCalledWith(
      expect.objectContaining({ quality: 94, alphaQuality: 100 }),
    );
    expect(pipeline.webp).toHaveBeenCalledWith(
      expect.objectContaining({ quality: 78 }),
    );
  });
  it('rejects excessive pixel counts and animated/multipage files', async () => {
    pipeline.metadata.mockResolvedValue({
      format: 'png',
      width: 10000,
      height: 5000,
    });
    await expect(service.prepare(file())).rejects.toMatchObject({
      status: 400,
    });
    pipeline.metadata.mockResolvedValue({
      format: 'png',
      width: 1,
      height: 1,
      pages: 2,
    });
    await expect(service.prepare(file())).rejects.toMatchObject({
      status: 415,
    });
  });
  it('distinguishes decoder corruption from an internal programming/encoder failure', async () => {
    pipeline.toBuffer.mockRejectedValueOnce(
      new Error('pngload: corrupt image'),
    );
    await expect(service.prepare(file())).rejects.toMatchObject({
      status: 400,
    });
    pipeline.rotate.mockImplementation(() => {
      throw new TypeError('unexpected encoder failure');
    });
    await expect(service.prepare(file())).rejects.toMatchObject({
      status: 500,
    });
  });
  it('accepts the exact byte boundary and rejects the next byte before decoding', async () => {
    const atLimit = Buffer.alloc(EMBROIDERY_IMAGE_MAX_BYTES);
    png.copy(atLimit);
    await expect(service.prepare(file(atLimit))).resolves.toMatchObject({
      sourceSizeBytes: EMBROIDERY_IMAGE_MAX_BYTES,
    });
    jest.mocked(sharp).mockClear();
    await expect(
      service.prepare(file(Buffer.alloc(EMBROIDERY_IMAGE_MAX_BYTES + 1))),
    ).rejects.toMatchObject({ status: 413 });
    expect(sharp).not.toHaveBeenCalled();
  });
});
