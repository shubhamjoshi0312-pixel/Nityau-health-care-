import { isValidPostgresDatabaseUrl } from '../../src/config/env.js';

export const DISPOSABLE_DB_CONFIRMATION_TOKEN = 'I_CONFIRM_DISPOSABLE_DATABASE';

export type PostgresTestGateDecision =
  | { status: 'SKIP'; reason: string }
  | { status: 'REJECT'; reason: string }
  | { status: 'ALLOW'; connectionUrl: string };

const FORBIDDEN_DB_IDENTIFIERS = /(?:^|[-_./])(prod|production|staging|stage|live|primary|master|replica)(?:$|[-_./])/i;

function isLoopbackDatabaseHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

/**
 * Evaluates whether live PostgreSQL integration tests are permitted to execute.
 *
 * Security & Safety Invariants:
 * 1. Ordinary `npm test` NEVER auto-connects to `DATABASE_URL`. Live PostgreSQL tests require
 *    `RUN_LIVE_POSTGRES_TESTS=true`.
 * 2. Fails closed (`REJECT`) if `NODE_ENV` is `staging` or `production`.
 * 3. Never treats the substring `"test"` in a URL as proof that a database is disposable.
 *    Requires `CONFIRM_DISPOSABLE_TEST_DATABASE=I_CONFIRM_DISPOSABLE_DATABASE` and a dedicated
 *    `DISPOSABLE_TEST_DATABASE_URL`.
 * 4. Rejects `DISPOSABLE_TEST_DATABASE_URL` if it matches `DATABASE_URL`, contains staging/prod
 *    identifiers, or points to a non-loopback host unless `ALLOW_REMOTE_DISPOSABLE_POSTGRES_HOST=true`.
 * 5. Never includes credentials or raw connection URIs in skip/reject messages.
 */
export function evaluateDisposablePostgresTestGate(
  envVars: Record<string, string | undefined> = process.env
): PostgresTestGateDecision {
  const optIn = (envVars.RUN_LIVE_POSTGRES_TESTS || '').trim().toLowerCase();
  if (optIn !== 'true') {
    return {
      status: 'SKIP',
      reason:
        'Live PostgreSQL integration test is opt-in only (set RUN_LIVE_POSTGRES_TESTS=true, CONFIRM_DISPOSABLE_TEST_DATABASE=I_CONFIRM_DISPOSABLE_DATABASE, and DISPOSABLE_TEST_DATABASE_URL). Ordinary npm test never auto-connects to a database.',
    };
  }

  const nodeEnv = (envVars.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv === 'production' || nodeEnv === 'staging') {
    return {
      status: 'REJECT',
      reason: `Refusing to run disposable PostgreSQL tests when NODE_ENV is '${nodeEnv}'.`,
    };
  }

  const confirmation = (envVars.CONFIRM_DISPOSABLE_TEST_DATABASE || '').trim();
  if (confirmation !== DISPOSABLE_DB_CONFIRMATION_TOKEN) {
    return {
      status: 'REJECT',
      reason:
        'Missing explicit disposable database confirmation token (CONFIRM_DISPOSABLE_TEST_DATABASE=I_CONFIRM_DISPOSABLE_DATABASE). A database URL containing "test" is not sufficient proof of safety.',
    };
  }

  const candidateUrl = (envVars.DISPOSABLE_TEST_DATABASE_URL || '').trim();
  if (!candidateUrl || !isValidPostgresDatabaseUrl(candidateUrl)) {
    return {
      status: 'REJECT',
      reason:
        'DISPOSABLE_TEST_DATABASE_URL is missing or is not a valid PostgreSQL connection URI.',
    };
  }

  const primaryDbUrl = (envVars.DATABASE_URL || '').trim();
  if (primaryDbUrl && candidateUrl === primaryDbUrl) {
    return {
      status: 'REJECT',
      reason:
        'DISPOSABLE_TEST_DATABASE_URL must not be identical to the primary DATABASE_URL.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return {
      status: 'REJECT',
      reason: 'DISPOSABLE_TEST_DATABASE_URL could not be parsed as a valid URL.',
    };
  }

  const dbName = parsed.pathname.replace(/^\//, '');
  if (
    FORBIDDEN_DB_IDENTIFIERS.test(parsed.hostname) ||
    FORBIDDEN_DB_IDENTIFIERS.test(dbName)
  ) {
    return {
      status: 'REJECT',
      reason:
        'Refusing to run disposable PostgreSQL tests against a host or database name containing production/staging/live markers.',
    };
  }

  const allowRemote =
    (envVars.ALLOW_REMOTE_DISPOSABLE_POSTGRES_HOST || '').trim().toLowerCase() === 'true';
  if (!isLoopbackDatabaseHost(parsed.hostname) && !allowRemote) {
    return {
      status: 'REJECT',
      reason:
        'Refusing to connect to a non-loopback PostgreSQL host without ALLOW_REMOTE_DISPOSABLE_POSTGRES_HOST=true.',
    };
  }

  return {
    status: 'ALLOW',
    connectionUrl: candidateUrl,
  };
}
