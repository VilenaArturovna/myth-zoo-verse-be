const LOCAL_SMTP_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'mailpit']);
export const smtpConfiguration = (
  env: Record<string, unknown> = process.env,
) => {
  const host = String(env.SMTP_HOST ?? 'postbox.cloud.yandex.net');
  const port = Number(env.SMTP_PORT ?? 587);
  const secure =
    env.SMTP_SECURE === undefined
      ? port === 465
      : env.SMTP_SECURE === true || env.SMTP_SECURE === 'true';
  const local =
    ['development', 'test'].includes(String(env.NODE_ENV)) &&
    env.SMTP_HOST !== undefined &&
    env.SMTP_PORT !== undefined &&
    LOCAL_SMTP_HOSTS.has(host) &&
    port === 1025 &&
    !secure;
  return {
    host,
    port,
    secure,
    local,
    user: env.SMTP_USER === undefined ? undefined : String(env.SMTP_USER),
    password:
      env.SMTP_PASSWORD === undefined ? undefined : String(env.SMTP_PASSWORD),
    fromAddress: String(env.SMTP_FROM_ADDRESS ?? 'noreply@example.com'),
    fromName: String(env.SMTP_FROM_NAME ?? 'Игры для вышивальщиц'),
  };
};
export type SmtpSettings = ReturnType<typeof smtpConfiguration>;
export function assertSmtpSettings(smtp: SmtpSettings): void {
  if (!!smtp.user !== !!smtp.password)
    throw new Error('SMTP_USER and SMTP_PASSWORD must be provided together');
  if (smtp.local) {
    if (!LOCAL_SMTP_HOSTS.has(smtp.host) || smtp.port !== 1025 || smtp.secure)
      throw new Error('Invalid local SMTP configuration');
  } else {
    if (!smtp.user || !smtp.password)
      throw new Error(
        'Authenticated SMTP is required outside explicit local Mailpit configuration',
      );
    if (
      !(
        (smtp.port === 587 && !smtp.secure) ||
        (smtp.port === 465 && smtp.secure)
      )
    )
      throw new Error('SMTP must use STARTTLS on 587 or TLS on 465');
  }
}
