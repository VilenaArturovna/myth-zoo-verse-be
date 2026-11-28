import * as Joi from 'joi';
import { validationSchema } from './validation.schema';
import { storageConfiguration } from './storage-configuration';
const keys = [
  'S3_ENABLED',
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_BUCKET',
  'S3_FORCE_PATH_STYLE',
  'REPORT_PHOTO_MAX_BYTES',
  'S3_SIGNED_URL_SECONDS',
];
const schema = Joi.object(
  Object.fromEntries(keys.map((key) => [key, validationSchema.extract(key)])),
);
describe('Storage environment configuration', () => {
  it('defaults to disabled, a bounded 10 MiB file and a 15-minute URL', () => {
    const { value, error } = schema.validate({});
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      S3_ENABLED: false,
      REPORT_PHOTO_MAX_BYTES: 10485760,
      S3_SIGNED_URL_SECONDS: 900,
    });
  });
  it('requires explicit credentials, region and bucket when enabled', () => {
    expect(schema.validate({ S3_ENABLED: true }).error).toBeDefined();
    expect(
      schema.validate({
        S3_ENABLED: true,
        S3_ENDPOINT: 'https://s3.example.test',
        S3_REGION: 'region',
        S3_ACCESS_KEY_ID: 'id',
        S3_SECRET_ACCESS_KEY: 'secret',
        S3_BUCKET: 'private',
      }).error,
    ).toBeUndefined();
  });
  it.each([
    { S3_ENDPOINT: 'file:///tmp' },
    { REPORT_PHOTO_MAX_BYTES: 0 },
    { REPORT_PHOTO_MAX_BYTES: 1.5 },
    { REPORT_PHOTO_MAX_BYTES: 100000000 },
    { S3_SIGNED_URL_SECONDS: 0 },
    { S3_SIGNED_URL_SECONDS: 604801 },
    { S3_FORCE_PATH_STYLE: 'maybe' },
  ])('rejects invalid settings %o', (value) => {
    expect(schema.validate(value).error).toBeDefined();
  });
  it('maps endpoint, credentials and path style without a provider-specific assumption', () => {
    const previous = Object.fromEntries(
      keys.map((key) => [key, process.env[key]]),
    );
    try {
      for (const key of keys) delete process.env[key];
      Object.assign(process.env, {
        S3_ENABLED: 'true',
        S3_ENDPOINT: 'https://s3.example.test',
        S3_REGION: 'custom',
        S3_ACCESS_KEY_ID: 'id',
        S3_SECRET_ACCESS_KEY: 'secret',
        S3_BUCKET: 'private',
        S3_FORCE_PATH_STYLE: 'true',
      });
      expect(storageConfiguration()).toEqual({
        enabled: true,
        endpoint: 'https://s3.example.test',
        region: 'custom',
        accessKeyId: 'id',
        secretAccessKey: 'secret',
        bucket: 'private',
        forcePathStyle: true,
        maxFileBytes: 10485760,
        signedUrlSeconds: 900,
      });
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });
});
