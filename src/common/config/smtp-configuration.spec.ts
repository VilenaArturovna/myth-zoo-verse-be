import { smtpConfiguration, assertSmtpSettings } from './smtp-configuration';
import { validationSchema } from './validation.schema';
const base = {
  NODE_ENV: 'test',
  TELEGRAM_CLIENT_ID: '123456789',
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: 5432,
  POSTGRES_USER: 'test',
  POSTGRES_PASSWORD: 'test',
  POSTGRES_DB: 'test',
  REDIS_HOST: 'localhost',
  REDIS_PORT: 6379,
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'test',
  JWT_ACCESS_TTL: 15,
  JWT_REFRESH_TTL: 30,
  COOKIE_SECURE: false,
};
const local = {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: 1025,
  SMTP_SECURE: false,
  SMTP_USER: '',
  SMTP_PASSWORD: '',
  SMTP_FROM_ADDRESS: 'noreply@example.test',
};
describe('SMTP environment policy', () => {
  it.each(['127.0.0.1', 'localhost', '::1', 'mailpit'])(
    'permits explicitly local Mailpit without authentication on %s',
    (host) => {
      const env = { ...base, ...local, SMTP_HOST: host };
      expect(validationSchema.validate(env).error).toBeUndefined();
      expect(smtpConfiguration(env)).toMatchObject({
        host,
        port: 1025,
        secure: false,
        local: true,
      });
      expect(() => assertSmtpSettings(smtpConfiguration(env))).not.toThrow();
    },
  );
  it.each([
    { SMTP_PORT: 587, SMTP_SECURE: false },
    { SMTP_PORT: 465, SMTP_SECURE: true },
    { SMTP_PORT: 465 },
  ])('permits authenticated production TLS: %o', (port) => {
    const env = {
      ...base,
      NODE_ENV: 'production',
      SMTP_HOST: 'postbox.cloud.yandex.net',
      SMTP_USER: 'test-id',
      SMTP_PASSWORD: 'test-secret',
      SMTP_FROM_ADDRESS: 'verified@example.org',
      ...port,
    };
    expect(validationSchema.validate(env).error).toBeUndefined();
    expect(smtpConfiguration(env).secure).toBe(port.SMTP_PORT === 465);
    expect(smtpConfiguration(env).local).toBe(false);
  });
  it.each([
    { NODE_ENV: 'production' },
    { NODE_ENV: 'staging' },
    { NODE_ENV: undefined },
    { SMTP_HOST: 'external.example.org' },
    { SMTP_PORT: 587 },
    { SMTP_SECURE: true },
    { SMTP_USER: 'user' },
    { SMTP_PASSWORD: 'password' },
  ])(
    'rejects insecure/ambiguous or partially authenticated configuration (%o)',
    (changes) => {
      expect(
        validationSchema.validate({ ...base, ...local, ...changes }).error,
      ).toBeDefined();
    },
  );
  it('does not fall back to anonymous SMTP when production credentials are absent', () => {
    expect(
      validationSchema.validate({
        ...base,
        NODE_ENV: 'production',
        SMTP_FROM_ADDRESS: 'verified@example.org',
      }).error,
    ).toBeDefined();
    expect(() =>
      assertSmtpSettings(smtpConfiguration({ NODE_ENV: 'production' })),
    ).toThrow('Authenticated SMTP');
  });
  it('requires an explicit production sender and consistent TLS port settings', () => {
    const env = {
      ...base,
      NODE_ENV: 'production',
      SMTP_HOST: 'postbox.cloud.yandex.net',
      SMTP_USER: 'user',
      SMTP_PASSWORD: 'secret',
    };
    expect(validationSchema.validate(env).error).toBeDefined();
    expect(
      validationSchema.validate({
        ...env,
        SMTP_FROM_ADDRESS: 'verified@example.org',
        SMTP_PORT: 465,
        SMTP_SECURE: false,
      }).error,
    ).toBeDefined();
    expect(
      validationSchema.validate({
        ...env,
        SMTP_FROM_ADDRESS: 'verified@example.org',
        SMTP_PORT: 587,
        SMTP_SECURE: true,
      }).error,
    ).toBeDefined();
  });
});
