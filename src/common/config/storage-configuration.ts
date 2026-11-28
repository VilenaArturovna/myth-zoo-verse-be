export interface StorageSettings {
  enabled: boolean;
  endpoint?: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  bucket?: string;
  forcePathStyle: boolean;
  maxFileBytes: number;
  signedUrlSeconds: number;
}
export const storageConfiguration = (): StorageSettings => ({
  enabled: process.env.S3_ENABLED === 'true',
  endpoint: process.env.S3_ENDPOINT || undefined,
  region: process.env.S3_REGION,
  accessKeyId: process.env.S3_ACCESS_KEY_ID,
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  bucket: process.env.S3_BUCKET,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  maxFileBytes: Number(process.env.REPORT_PHOTO_MAX_BYTES || 10 * 1024 * 1024),
  signedUrlSeconds: Number(process.env.S3_SIGNED_URL_SECONDS || 900),
});
