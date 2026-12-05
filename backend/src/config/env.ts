export const DEFAULT_TEST_JWT_SECRET =
  'nityaayu-test-only-ephemeral-jwt-secret-do-not-use-in-prod';

export const PLACEHOLDER_JWT_SECRETS = new Set([
  DEFAULT_TEST_JWT_SECRET,
  'replace_with_32_byte_minimum_random_secret_in_production',
  'changeme',
  'secret',
]);

export const MIN_JWT_SECRET_BYTES = 32;

export function isStagingOrProductionEnv(nodeEnv: string = env.NODE_ENV): boolean {
  const normalized = nodeEnv.trim().toLowerCase();
  return normalized === 'production' || normalized === 'staging';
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
    MARKETPLACE_FIELD_ENCRYPTION_KEY: string;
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

  // Staging and production database traffic must use TLS. Keep this explicit
  // so a syntactically valid but plaintext PostgreSQL URL cannot pass startup.
  const databaseUrl = new URL(rawDbUrl.trim());
  if ((databaseUrl.searchParams.get('sslmode') ?? '').trim().toLowerCase() !== 'require') {
    throw new Error(
      `Unsafe DATABASE_URL for ${currentEnv} environment: sslmode=require is required.`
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

  const rawFieldEncryptionKey = (
    overrides?.MARKETPLACE_FIELD_ENCRYPTION_KEY ??
    process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY ??
    ''
  ).trim();
  if (
    Buffer.byteLength(rawFieldEncryptionKey, 'utf8') < MIN_JWT_SECRET_BYTES ||
    /^(replace_with|changeme|placeholder|example)/i.test(rawFieldEncryptionKey)
  ) {
    throw new Error(
      `Invalid or missing MARKETPLACE_FIELD_ENCRYPTION_KEY for ${currentEnv} environment: a dedicated secret of at least ${MIN_JWT_SECRET_BYTES} bytes is required.`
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
};
