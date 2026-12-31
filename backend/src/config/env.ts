export const DEFAULT_TEST_JWT_SECRET =
  'nityaayu-test-only-ephemeral-jwt-secret-do-not-use-in-prod';

export const PLACEHOLDER_JWT_SECRETS = new Set([
  DEFAULT_TEST_JWT_SECRET,
  'replace_with_32_byte_minimum_random_secret_in_production',
  'replace_with_a_different_32_byte_random_refresh_secret',
  'changeme',
  'secret',
]);

export const MIN_JWT_SECRET_BYTES = 32;

export function isStagingOrProductionEnv(nodeEnv: string = env.NODE_ENV): boolean {
  const normalized = nodeEnv.trim().toLowerCase();
  return normalized === 'production' || normalized === 'staging';
}

export function isSecurePostgresDatabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    return ['require', 'verify-ca', 'verify-full'].includes(sslMode);
  } catch {
    return false;
  }
}

export function isValidPostgresDatabaseUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
      return false;
    }
    if (!parsed.hostname || !parsed.pathname || parsed.pathname === '/') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates that runtime configuration is safe for staging or production execution.
 * Never includes secret values or database credentials in thrown error messages.
 */
export function validateRuntimeEnvironment(
  overrides?: Partial<{
    NODE_ENV: string;
    DATABASE_URL: string;
    JWT_ACCESS_SECRET: string;
    JWT_REFRESH_SECRET: string;
    SMS_OTP_PROVIDER: string;
    TRUST_PROXY_HOPS: string;
  }>
): void {
  const currentEnv = (overrides?.NODE_ENV ?? process.env.NODE_ENV ?? 'production')
    .trim()
    .toLowerCase();

  if (currentEnv !== 'production' && currentEnv !== 'staging') {
    return;
  }

  const rawDbUrl = overrides?.DATABASE_URL ?? process.env.DATABASE_URL ?? '';
  if (!isValidPostgresDatabaseUrl(rawDbUrl)) {
    throw new Error(
      `Invalid or missing DATABASE_URL for ${currentEnv} environment: a valid PostgreSQL connection URI is required.`
    );
  }
  if (!isSecurePostgresDatabaseUrl(rawDbUrl)) {
    throw new Error(
      `Insecure DATABASE_URL for ${currentEnv} environment: PostgreSQL TLS must be explicitly enabled with sslmode=require, verify-ca, or verify-full.`
    );
  }

  const rawJwtSecret = overrides?.JWT_ACCESS_SECRET ?? process.env.JWT_ACCESS_SECRET ?? '';
  const trimmedSecret = rawJwtSecret.trim();
  if (
    !trimmedSecret ||
    PLACEHOLDER_JWT_SECRETS.has(trimmedSecret) ||
    Buffer.byteLength(trimmedSecret, 'utf8') < MIN_JWT_SECRET_BYTES
  ) {
    throw new Error(
      `Invalid or missing JWT_ACCESS_SECRET for ${currentEnv} environment: an explicit secret of at least ${MIN_JWT_SECRET_BYTES} bytes is required.`
    );
  }

  const rawRefreshSecret = overrides?.JWT_REFRESH_SECRET ?? process.env.JWT_REFRESH_SECRET ?? '';
  const trimmedRefreshSecret = rawRefreshSecret.trim();
  if (
    !trimmedRefreshSecret ||
    PLACEHOLDER_JWT_SECRETS.has(trimmedRefreshSecret) ||
    Buffer.byteLength(trimmedRefreshSecret, 'utf8') < MIN_JWT_SECRET_BYTES
  ) {
    throw new Error(
      `Invalid or missing JWT_REFRESH_SECRET for ${currentEnv} environment: a dedicated secret of at least ${MIN_JWT_SECRET_BYTES} bytes is required.`
    );
  }

  if (trimmedRefreshSecret === trimmedSecret) {
    throw new Error(
      `JWT_REFRESH_SECRET must be different from JWT_ACCESS_SECRET in ${currentEnv} environment.`
    );
  }

  const rawOtpProvider = (
    overrides?.SMS_OTP_PROVIDER ??
    process.env.SMS_OTP_PROVIDER ??
    'DISABLED'
  )
    .trim()
    .toUpperCase();

  if (rawOtpProvider === 'TEST_HARNESS') {
    throw new Error(
      `Unsafe SMS_OTP_PROVIDER configuration: TEST_HARNESS is strictly prohibited in ${currentEnv} environment.`
    );
  }

  const rawProxyHops = overrides?.TRUST_PROXY_HOPS ?? process.env.TRUST_PROXY_HOPS;
  if (rawProxyHops !== undefined && rawProxyHops.trim() !== '') {
    const trimmedHops = rawProxyHops.trim();
    const parsedHops = /^\d+$/.test(trimmedHops) ? Number(trimmedHops) : Number.NaN;
    if (!Number.isInteger(parsedHops) || parsedHops < 0 || parsedHops > 2) {
      throw new Error(
        `Invalid TRUST_PROXY_HOPS configuration for ${currentEnv} environment: must be an integer between 0 and 2.`
      );
    }
  }
}

export const env = {
  get NODE_ENV(): string {
    return process.env.NODE_ENV || 'test';
  },
  get WEB_APP_ORIGIN(): string {
    return process.env.WEB_APP_ORIGIN?.trim().replace(/\/$/, '') || '';
  },
  get PORT(): number {
    const parsed = Number(process.env.PORT || 4000);
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 65535 ? parsed : 4000;
  },
  get DATABASE_URL(): string {
    return process.env.DATABASE_URL || '';
  },
  get JWT_ACCESS_SECRET(): string {
    const configured = process.env.JWT_ACCESS_SECRET?.trim() || '';
    if (isStagingOrProductionEnv(this.NODE_ENV)) {
      if (
        !configured ||
        PLACEHOLDER_JWT_SECRETS.has(configured) ||
        Buffer.byteLength(configured, 'utf8') < MIN_JWT_SECRET_BYTES
      ) {
        throw new Error(
          `Invalid or missing JWT_ACCESS_SECRET for ${this.NODE_ENV} environment: an explicit secret of at least ${MIN_JWT_SECRET_BYTES} bytes is required.`
        );
      }
      return configured;
    }
    return configured || DEFAULT_TEST_JWT_SECRET;
  },
  get JWT_ACCESS_EXPIRES_IN(): string {
    return process.env.JWT_ACCESS_EXPIRES_IN || '15m';
  },
  /**
   * Dedicated HMAC key for opaque refresh-token digests. Never reuse the access JWT key.
   * In staging/production this getter fails closed until an owner-managed secret is configured.
   */
  get JWT_REFRESH_SECRET(): string {
    const configured = process.env.JWT_REFRESH_SECRET?.trim() || '';
    if (isStagingOrProductionEnv(this.NODE_ENV)) {
      if (
        !configured ||
        PLACEHOLDER_JWT_SECRETS.has(configured) ||
        Buffer.byteLength(configured, 'utf8') < MIN_JWT_SECRET_BYTES
      ) {
        throw new Error(
          'JWT_REFRESH_SECRET must be explicitly configured with at least 32 bytes in staging and production.'
        );
      }
      if (configured === (process.env.JWT_ACCESS_SECRET?.trim() || '')) {
        throw new Error('JWT_REFRESH_SECRET must be different from JWT_ACCESS_SECRET in staging and production.');
      }
      return configured;
    }
    return configured || `${DEFAULT_TEST_JWT_SECRET}-refresh-only`;
  },
  /**
   * Dedicated application-layer key for privacy request payloads; independent from JWT and marketplace keys.
   * Required in staging/production and never silently falls back to another key.
   */
  get PRIVACY_DATA_ENCRYPTION_KEY(): string {
    const configured = process.env.PRIVACY_DATA_ENCRYPTION_KEY?.trim() || '';
    if (isStagingOrProductionEnv(this.NODE_ENV)) {
      if (
        !configured ||
        PLACEHOLDER_JWT_SECRETS.has(configured) ||
        Buffer.byteLength(configured, 'utf8') < MIN_JWT_SECRET_BYTES ||
        configured === (process.env.JWT_ACCESS_SECRET?.trim() || '') ||
        configured === (process.env.JWT_REFRESH_SECRET?.trim() || '') ||
        configured === (process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY?.trim() || '')
      ) {
        throw new Error('PRIVACY_DATA_ENCRYPTION_KEY must be a dedicated, independent secret of at least 32 bytes in staging and production.');
      }
      return configured;
    }
    return configured || `${DEFAULT_TEST_JWT_SECRET}-privacy-only`;
  },
  get JWT_REFRESH_EXPIRES_IN(): string {
    return process.env.JWT_REFRESH_EXPIRES_IN || '30d';
  },
  get JWT_ISSUER(): string {
    return process.env.JWT_ISSUER || 'nityaayu-healthcare-api';
  },
  get JWT_AUDIENCE(): string {
    return process.env.JWT_AUDIENCE || 'nityaayu-healthcare-client';
  },
  get AUTH_RATE_LIMIT_WINDOW_MS(): number {
    return Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
  },
  get AUTH_RATE_LIMIT_MAX_ATTEMPTS(): number {
    return Number(process.env.AUTH_RATE_LIMIT_MAX_ATTEMPTS || 10);
  },
  /**
   * Bounded reverse-proxy hop count for Express `trust proxy`.
   * Defaults to 0 (disabled) so direct connections cannot spoof X-Forwarded-For.
   * In single-load-balancer cloud deployments (e.g. Cloud Run / Render), set TRUST_PROXY_HOPS=1.
   */
  get TRUST_PROXY_HOPS(): number {
    const raw = process.env.TRUST_PROXY_HOPS;
    if (!raw) {
      return 0;
    }
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return 0;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2) {
      return 0;
    }
    return parsed;
  },
  get SMS_OTP_PROVIDER(): string {
    if (process.env.SMS_OTP_PROVIDER) {
      const configured = process.env.SMS_OTP_PROVIDER.trim();
      if (isStagingOrProductionEnv(this.NODE_ENV) && configured.toUpperCase() === 'TEST_HARNESS') {
        throw new Error(
          `Unsafe SMS_OTP_PROVIDER configuration: TEST_HARNESS is strictly prohibited in ${this.NODE_ENV} environment.`
        );
      }
      return configured;
    }
    return this.NODE_ENV === 'test' ? 'TEST_HARNESS' : 'DISABLED';
  },
  get ABDM_GATEWAY_ENV(): string {
    return process.env.ABDM_GATEWAY_ENV || 'SANDBOX_DISABLED';
  },
  get GEMINI_API_KEY(): string {
    return process.env.GEMINI_API_KEY?.trim() || '';
  },
  get GEMINI_MODEL(): string {
    return process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
  },
  get GOOGLE_DRIVE_CLIENT_ID(): string {
    if (process.env.GOOGLE_DRIVE_CLIENT_ID !== undefined) {
      return process.env.GOOGLE_DRIVE_CLIENT_ID.trim();
    }
    return ''; // Explicit owner-managed OAuth configuration is required in every environment.
  },
  get GOOGLE_DRIVE_CLIENT_SECRET(): string {
    return process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() || '';
  },
  get GOOGLE_DRIVE_REDIRECT_URI(): string {
    return process.env.GOOGLE_DRIVE_REDIRECT_URI?.trim() || '';
  },
  get GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY(): string {
    return process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY?.trim() || '';
  },
  get MEDICAL_RECORD_MAX_UPLOAD_BYTES(): number {
    const raw = Number(process.env.MEDICAL_RECORD_MAX_UPLOAD_BYTES || 10 * 1024 * 1024);
    if (!Number.isFinite(raw) || raw < 1024 || raw > 10 * 1024 * 1024) {
      return 10 * 1024 * 1024;
    }
    return Math.trunc(raw);
  },
};
