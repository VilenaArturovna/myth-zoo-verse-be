import { detectReportImage } from './report-image';
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);
const jpeg = Buffer.concat([
  Buffer.from([255, 216, 255, 224, 0, 16]),
  Buffer.from('JFIF\0'),
  Buffer.alloc(10),
  Buffer.from([255, 217]),
]);
const webp = Buffer.alloc(30);
webp.write('RIFF');
webp.writeUInt32LE(22, 4);
webp.write('WEBPVP8L', 8);
webp.writeUInt32LE(10, 16);
describe('Image content inspection', () => {
  it.each([
    [PNG, 'png', 'image/png'],
    [jpeg, 'jpg', 'image/jpeg'],
    [webp, 'webp', 'image/webp'],
  ])(
    'detects file bytes independently of name and MIME',
    (buffer: Buffer, extension: string, contentType: string) => {
      expect(
        detectReportImage(
          {
            buffer,
            size: buffer.length,
            mimetype: contentType,
            originalname: '../../evil.html',
          },
          1024,
        ),
      ).toEqual({ extension, contentType });
    },
  );
  it('rejects a MIME contradiction even with a supported signature', () => {
    expect(() =>
      detectReportImage(
        { buffer: PNG, size: PNG.length, mimetype: 'image/jpeg' },
        1024,
      ),
    ).toThrow('Формат фотографии');
  });
  it('rejects an oversized buffer even when the claimed size is small', () => {
    expect(() => detectReportImage({ buffer: PNG, size: 1 }, 10)).toThrow(
      'размер',
    );
  });
  it.each([
    Buffer.from('<svg></svg>'),
    Buffer.from('GIF89a'),
    Buffer.alloc(0),
    Buffer.from([255, 216, 255]),
  ])(
    'rejects unsupported or truncated data disguised as image/png',
    (buffer) => {
      expect(() =>
        detectReportImage(
          { buffer, size: buffer.length, mimetype: 'image/png' },
          1024,
        ),
      ).toThrow();
    },
  );
});
