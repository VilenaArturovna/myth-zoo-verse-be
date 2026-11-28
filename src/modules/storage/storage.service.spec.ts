import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { StorageService } from './storage.service';
jest.mock('@aws-sdk/client-s3', () => ({
  ...jest.requireActual('@aws-sdk/client-s3'),
  S3Client: jest.fn(),
}));
jest.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: jest.fn() }));
const settings = {
  enabled: true,
  endpoint: 'https://s3.example.test',
  region: 'test-region',
  bucket: 'private-bucket',
  accessKeyId: 'test-id',
  secretAccessKey: 'test-secret',
  forcePathStyle: true,
  signedUrlSeconds: 900,
};
describe('S3-compatible storage (SDK mocked)', () => {
  const send = jest.fn(),
    destroy = jest.fn();
  const config = (changes = {}) =>
    ({ get: () => ({ ...settings, ...changes }) }) as unknown as ConfigService;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(S3Client).mockImplementation(() => ({ send, destroy }) as any);
    send.mockResolvedValue({});
  });
  it('configures endpoint, region, path style and explicit credentials without default provider lookups', () => {
    new StorageService(config());
    expect(S3Client).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: settings.endpoint,
        region: settings.region,
        forcePathStyle: true,
        credentials: { accessKeyId: 'test-id', secretAccessKey: 'test-secret' },
      }),
    );
  });
  it('uploads bytes using a detected ContentType and never requests public access', async () => {
    const body = Buffer.from('bytes');
    await new StorageService(config()).upload('server/key', body, 'image/png');
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'private-bucket',
      Key: 'server/key',
      Body: body,
      ContentType: 'image/png',
      ContentLength: 5,
    });
    expect(command.input.ACL).toBeUndefined();
  });
  it('generates only a temporary GET URL with the configured lifetime', async () => {
    jest.mocked(getSignedUrl).mockResolvedValue('https://signed.example.test');
    const service = new StorageService(config());
    expect(await service.signedGetUrl('server/key')).toBe(
      'https://signed.example.test',
    );
    const [, command, options] = jest.mocked(getSignedUrl).mock.calls[0];
    expect(command).toBeInstanceOf(GetObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'private-bucket',
      Key: 'server/key',
      ResponseCacheControl: 'private, no-cache, must-revalidate',
    });
    expect(options).toEqual({ expiresIn: 900, signingDate: expect.any(Date) });
  });
  it('deletes unused objects and destroys the client on shutdown', async () => {
    const service = new StorageService(config());
    await service.delete('unused');
    service.onModuleDestroy();
    expect(send.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(destroy).toHaveBeenCalled();
  });
  it('sanitizes provider errors and credentials', async () => {
    send.mockRejectedValue(new Error('test-secret https://internal-endpoint'));
    const service = new StorageService(config());
    await expect(
      service.upload('key', Buffer.from('x'), 'image/png'),
    ).rejects.toThrow('Не удалось загрузить фотографию');
    await expect(service.delete('key')).rejects.toThrow(
      'Не удалось удалить неиспользуемый файл',
    );
    jest.mocked(getSignedUrl).mockRejectedValue(new Error('test-secret'));
    await expect(service.signedGetUrl('key')).rejects.toThrow(
      'Не удалось получить фотографию',
    );
  });
  it.each([
    { name: 'NoSuchKey' },
    { name: 'NotFound', $metadata: { httpStatusCode: 404 } },
  ])(
    'treats an already absent object as successful deletion (%o)',
    async (error) => {
      send.mockRejectedValue(error);
      await expect(
        new StorageService(config()).delete('missing-key'),
      ).resolves.toBeUndefined();
    },
  );
  it('does not mistake a missing bucket for a deleted object', async () => {
    send.mockRejectedValue({
      name: 'NoSuchBucket',
      $metadata: { httpStatusCode: 404 },
    });
    await expect(new StorageService(config()).delete('key')).rejects.toThrow();
  });
  it('anchors a gallery signature to PostgreSQL time', async () => {
    jest.mocked(getSignedUrl).mockResolvedValue('temporary-url');
    const signingDate = new Date('2026-11-16T10:00:00Z');
    await new StorageService(config()).signedGetUrl('key', 42, signingDate);
    expect(jest.mocked(getSignedUrl).mock.calls[0][2]).toEqual({
      expiresIn: 42,
      signingDate,
    });
  });
  it('reuses valid URLs, regenerates expired ones and never extends a shorter authorization', async () => {
    const service = new StorageService(config());
    const now = new Date('2026-11-25T10:00:00Z');
    jest
      .mocked(getSignedUrl)
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('short')
      .mockResolvedValueOnce('new');
    expect(await service.signedGetUrl('key', 900, now)).toBe('first');
    expect(await service.signedGetUrl('key', 900, new Date(+now + 10000))).toBe(
      'first',
    );
    expect(getSignedUrl).toHaveBeenCalledTimes(1);
    expect(await service.signedGetUrl('key', 20, new Date(+now + 10000))).toBe(
      'short',
    );
    expect(
      await service.signedGetUrl('key', 900, new Date(+now + 901000)),
    ).toBe('new');
    expect(getSignedUrl).toHaveBeenCalledTimes(3);
  });
  it('caches distinct immutable objects separately and invalidates deleted object URLs', async () => {
    const service = new StorageService(config());
    jest.mocked(getSignedUrl).mockResolvedValue('signed');
    await service.signedGetUrl('original');
    await service.signedGetUrl('thumbnail');
    expect(getSignedUrl).toHaveBeenCalledTimes(2);
    await service.delete('original');
    await service.signedGetUrl('original');
    expect(getSignedUrl).toHaveBeenCalledTimes(3);
  });
  it('never claims success deleting an object while storage is disabled', async () => {
    await expect(
      new StorageService(config({ enabled: false })).delete('key'),
    ).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
  it('fails closed when storage is disabled', async () => {
    const service = new StorageService(config({ enabled: false }));
    await expect(
      service.upload('key', Buffer.from('x'), 'image/png'),
    ).rejects.toThrow();
    expect(S3Client).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
