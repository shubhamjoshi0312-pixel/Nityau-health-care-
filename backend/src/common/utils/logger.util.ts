const URI_CREDENTIAL_REGEX = /(?:postgres(?:ql)?|mysql|mongodb|redis):\/\/[^\s"',;)]+/gi;
const BEARER_OR_JWT_REGEX = /(?:Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;
const SENSITIVE_KEY_REGEX = /^(?:password|passwordhash|passwordsalt|secret|jwt_access_secret|database_url|token|accesstoken|otp|testotp)$/i;

export function redactSensitiveText(input: string): string {
  return input
    .replace(URI_CREDENTIAL_REGEX, '[REDACTED_DATABASE_URI]')
    .replace(BEARER_OR_JWT_REGEX, '[REDACTED_TOKEN]')
    .replace(/(password authentication failed for user\s+)"[^"]+"/gi, '$1"[REDACTED_USER]"')
    .replace(/(at host\s+)"[^"]+"/gi, '$1"[REDACTED_HOST]"');
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta) return {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (SENSITIVE_KEY_REGEX.test(key)) {
      result[key] = '[REDACTED]';
    } else if (typeof value === 'string') {
      result[key] = redactSensitiveText(value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = sanitizeMeta(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV !== 'test') {
      console.log(
        JSON.stringify({
          level: 'INFO',
          message: redactSensitiveText(message),
          ...sanitizeMeta(meta),
          timestamp: new Date().toISOString(),
        })
      );
    }
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(
        JSON.stringify({
          level: 'WARN',
          message: redactSensitiveText(message),
          ...sanitizeMeta(meta),
          timestamp: new Date().toISOString(),
        })
      );
    }
  },
  error(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV !== 'test') {
      console.error(
        JSON.stringify({
          level: 'ERROR',
          message: redactSensitiveText(message),
          ...sanitizeMeta(meta),
          timestamp: new Date().toISOString(),
        })
      );
    }
  },
};
