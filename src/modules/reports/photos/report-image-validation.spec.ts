const sharp: typeof import('sharp').default = require('sharp');
import { validateReportImage } from './report-image';
jest.mock('sharp', () => jest.fn());
const buffer = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
describe('New image decoding boundary', () => {
  let pipeline: any;
  beforeEach(() => {
    pipeline = {
      metadata: jest.fn(async () => ({ format: 'png' })),
      toBuffer: jest.fn(async () => Buffer.from('pixel')),
    };
    pipeline.resize = jest.fn(() => pipeline);
    pipeline.raw = jest.fn(() => pipeline);
    jest.mocked(sharp).mockReturnValue(pipeline);
  });
  it('decodes before upload with a pixel limit without mutating the original', async () => {
    const copy = Buffer.from(buffer);
    expect(
      await validateReportImage(
        { buffer, size: buffer.length, mimetype: 'image/png' },
        5 * 1024 * 1024,
      ),
    ).toEqual({ extension: 'png', contentType: 'image/png' });
    expect(sharp).toHaveBeenCalledWith(buffer, {
      limitInputPixels: 40_000_000,
      failOn: 'warning',
      animated: false,
    });
    expect(pipeline.toBuffer).toHaveBeenCalled();
    expect(buffer).toEqual(copy);
  });
  it('rejects damaged or excessive-resolution images', async () => {
    pipeline.toBuffer.mockRejectedValue(new Error('decoder failure'));
    await expect(
      validateReportImage({ buffer, size: buffer.length }, 5 * 1024 * 1024),
    ).rejects.toMatchObject({ status: 400 });
  });
  it.each(['heic', 'heif', 'gif', 'svg', 'bmp', 'tiff', 'avif'])(
    'rejects %s bytes disguised as PNG',
    async (format) => {
      const bytes = Buffer.from(format);
      await expect(
        validateReportImage(
          {
            buffer: bytes,
            size: bytes.length,
            mimetype: 'image/png',
            originalname: 'photo.png',
          },
          5 * 1024 * 1024,
        ),
      ).rejects.toMatchObject({ status: 415 });
    },
  );
  it('retains the 5 MB report input limit before decoding', async () => {
    jest.mocked(sharp).mockClear();
    await expect(
      validateReportImage(
        { buffer: Buffer.alloc(5 * 1024 * 1024 + 1), size: 1 },
        5 * 1024 * 1024,
      ),
    ).rejects.toMatchObject({ status: 413 });
    expect(sharp).not.toHaveBeenCalled();
  });
});
