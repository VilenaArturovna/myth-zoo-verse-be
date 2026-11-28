const sharp: typeof import('sharp').default = require('sharp');
import { ReportThumbnailService } from './report-thumbnail.service';
jest.mock('sharp', () => jest.fn());

describe('Report thumbnails (Sharp mocked)', () => {
  const pipeline = {
    rotate: jest.fn(),
    resize: jest.fn(),
    webp: jest.fn(),
    toBuffer: jest.fn(),
  };
  beforeEach(() => {
    jest.clearAllMocks();
    pipeline.rotate.mockReturnValue(pipeline);
    pipeline.resize.mockReturnValue(pipeline);
    pipeline.webp.mockReturnValue(pipeline);
    pipeline.toBuffer.mockResolvedValue(Buffer.from('webp'));
    jest.mocked(sharp).mockReturnValue(pipeline as any);
  });
  it('applies orientation then fits inside 640px without stretching/upscaling, and emits metadata-free WebP', async () => {
    const original = Buffer.from('unchanged original');
    const copy = Buffer.from(original);
    expect(await new ReportThumbnailService().create(original)).toEqual(
      Buffer.from('webp'),
    );
    expect(sharp).toHaveBeenCalledWith(original, {
      limitInputPixels: 40_000_000,
      animated: false,
    });
    expect(pipeline.rotate).toHaveBeenCalledWith();
    expect(pipeline.resize).toHaveBeenCalledWith({
      width: 640,
      height: 640,
      fit: 'inside',
      withoutEnlargement: true,
    });
    expect(pipeline.rotate.mock.invocationCallOrder[0]).toBeLessThan(
      pipeline.resize.mock.invocationCallOrder[0],
    );
    expect(pipeline.webp).toHaveBeenCalledWith({ quality: 78 });
    expect(original).toEqual(copy);
    expect(pipeline).not.toHaveProperty('keepMetadata');
  });
  it('propagates decoding errors to the optional thumbnail boundary', async () => {
    pipeline.toBuffer.mockRejectedValue(new Error('invalid image'));
    await expect(
      new ReportThumbnailService().create(Buffer.from('bad')),
    ).rejects.toThrow('invalid image');
  });
});
