import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { StorageSettings } from '@src/common/config/storage-configuration';

@Injectable()
export class StorageService implements OnModuleDestroy {
  private readonly client?: S3Client;
  private readonly signedUrls = new Map<
    string,
    { url: string; expiresAt: number }
  >();
  private readonly settings: StorageSettings;
  constructor(config: ConfigService) {
    this.settings = config.get<StorageSettings>('storage');
    if (this.settings.enabled)
      this.client = new S3Client({
        endpoint: this.settings.endpoint,
        region: this.settings.region,
        forcePathStyle: this.settings.forcePathStyle,
        credentials: {
          accessKeyId: this.settings.accessKeyId,
          secretAccessKey: this.settings.secretAccessKey,
        },
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        maxAttempts: 2,
        requestHandler: {
          connectionTimeout: 3000,
          requestTimeout: 30000,
          throwOnRequestTimeout: true,
        },
      });
  }
  private ready(): S3Client {
    if (!this.client)
      throw new ServiceUnavailableException(
        'Хранилище фотографий не настроено',
      );
    return this.client;
  }
  async upload(key: string, body: Buffer, contentType: string): Promise<void> {
    try {
      await this.ready().send(
        new PutObjectCommand({
          Bucket: this.settings.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          ContentLength: body.length,
          CacheControl: 'private, no-cache, must-revalidate',
        }),
      );
    } catch {
      throw new ServiceUnavailableException('Не удалось загрузить фотографию');
    }
  }
  async signedGetUrl(
    key: string,
    expiresIn = this.settings.signedUrlSeconds,
    signingDate?: Date,
  ): Promise<string> {
    try {
      const date = signingDate ?? new Date();
      const now = +date;
      const deadline = Math.floor(now / 1000) * 1000 + expiresIn * 1000;
      // Reuse only an unexpired capability that does not exceed this caller's access deadline.
      this.ready();
      for (const [cachedKey, entry] of this.signedUrls)
        if (entry.expiresAt <= now) this.signedUrls.delete(cachedKey);
      const cached = this.signedUrls.get(key);
      if (
        cached &&
        cached.expiresAt > now + 5000 &&
        cached.expiresAt <= deadline
      )
        return cached.url;
      const url = await getSignedUrl(
        this.ready(),
        new GetObjectCommand({
          Bucket: this.settings.bucket,
          Key: key,
          ResponseCacheControl: 'private, no-cache, must-revalidate',
          ResponseContentDisposition: 'inline',
        }),
        { expiresIn, signingDate: date },
      );
      if (this.signedUrls.size >= 1000)
        this.signedUrls.delete(this.signedUrls.keys().next().value);
      this.signedUrls.set(key, { url, expiresAt: deadline });
      return url;
    } catch {
      throw new ServiceUnavailableException('Не удалось получить фотографию');
    }
  }
  async delete(key: string): Promise<void> {
    this.signedUrls.delete(key);
    try {
      await this.ready().send(
        new DeleteObjectCommand({ Bucket: this.settings.bucket, Key: key }),
      );
    } catch (error) {
      if (
        error?.name === 'NoSuchKey' ||
        error?.Code === 'NoSuchKey' ||
        (error?.name === 'NotFound' && error?.$metadata?.httpStatusCode === 404)
      )
        return;
      throw new ServiceUnavailableException(
        'Не удалось удалить неиспользуемый файл',
      );
    }
  }
  onModuleDestroy() {
    this.signedUrls.clear();
    this.client?.destroy();
  }
}
