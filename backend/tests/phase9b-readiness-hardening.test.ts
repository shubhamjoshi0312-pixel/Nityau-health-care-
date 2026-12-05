import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { cryptoUtil, decryptFieldAes256Gcm, getWebhookSigningSecret } from '../src/common/utils/crypto.util.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import {
  DEFAULT_TEST_JWT_SECRET,
  env,
  isValidPostgresDatabaseUrl,
  validateRuntimeEnvironment,
} from '../src/config/env.js';
import {
  checkDatabaseReadiness,
  injectTestDatabaseAdapter,
  prisma,
} from '../src/database/prisma.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { homeCareAttendanceService } from '../src/modules/home-care-attendance/home-care-attendance.service.js';
import { startServer } from '../src/server.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import {
  DISPOSABLE_DB_CONFIRMATION_TOKEN,
  evaluateDisposablePostgresTestGate,
} from './helpers/postgres-test-gate.ts';

describe('Phase 9B & 9C: Backend Entrypoint, Static Migration Audit & Readiness Hardening [IN_MEMORY_ADAPTER]', () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    MARKETPLACE_FIELD_ENCRYPTION_KEY: process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY,
    SMS_OTP_PROVIDER: process.env.SMS_OTP_PROVIDER,
    TRUST_PROXY_HOPS: process.env.TRUST_PROXY_HOPS,
    MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG: process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG,
    MARKETPLACE_WEBHOOK_SECRET: process.env.MARKETPLACE_WEBHOOK_SECRET,
  };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.DATABASE_URL;
    delete process.env.JWT_ACCESS_SECRET;
    delete process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY;
    delete process.env.SMS_OTP_PROVIDER;
    delete process.env.TRUST_PROXY_HOPS;
    delete process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG;
    delete process.env.MARKETPLACE_WEBHOOK_SECRET;
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.reset();
    authService.resetCleanupCooldownForTests();
  });

  afterEach(() => {
    if (originalEnv.NODE_ENV === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalEnv.NODE_ENV;
    }
    if (originalEnv.DATABASE_URL === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalEnv.DATABASE_URL;
    }
    if (originalEnv.JWT_ACCESS_SECRET === undefined) {
      delete process.env.JWT_ACCESS_SECRET;
    } else {
      process.env.JWT_ACCESS_SECRET = originalEnv.JWT_ACCESS_SECRET;
    }
    if (originalEnv.MARKETPLACE_FIELD_ENCRYPTION_KEY === undefined) {
      delete process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY;
    } else {
      process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY = originalEnv.MARKETPLACE_FIELD_ENCRYPTION_KEY;
    }
    if (originalEnv.SMS_OTP_PROVIDER === undefined) {
      delete process.env.SMS_OTP_PROVIDER;
    } else {
      process.env.SMS_OTP_PROVIDER = originalEnv.SMS_OTP_PROVIDER;
    }
    if (originalEnv.TRUST_PROXY_HOPS === undefined) {
      delete process.env.TRUST_PROXY_HOPS;
    } else {
      process.env.TRUST_PROXY_HOPS = originalEnv.TRUST_PROXY_HOPS;
    }
    if (originalEnv.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG === undefined) {
      delete process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG;
    } else {
      process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG = originalEnv.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG;
    }
    if (originalEnv.MARKETPLACE_WEBHOOK_SECRET === undefined) {
      delete process.env.MARKETPLACE_WEBHOOK_SECRET;
    } else {
      process.env.MARKETPLACE_WEBHOOK_SECRET = originalEnv.MARKETPLACE_WEBHOOK_SECRET;
    }
    injectTestDatabaseAdapter(testPrismaAdapter);
  });

  it('rejects missing, short, or known test JWT secrets in staging and production without leaking secret values', () => {
    const validDbUrl = 'postgresql://dbuser:supersecretpass@db.example.internal:5432/nityaayu?sslmode=require';
    const shortSecret = 'too-short-secret-12345';

    for (const targetEnv of ['staging', 'production']) {
      // 1. Missing JWT_ACCESS_SECRET
      assert.throws(
        () =>
          validateRuntimeEnvironment({
            NODE_ENV: targetEnv,
            DATABASE_URL: validDbUrl,
            JWT_ACCESS_SECRET: '',
            SMS_OTP_PROVIDER: 'DISABLED',
          }),
        (err: Error) => {
          assert.match(err.message, /Invalid or missing JWT_ACCESS_SECRET/);
          assert.ok(!err.message.includes('supersecretpass'));
          return true;
        }
      );

      // 2. Known test default secret
      assert.throws(
        () =>
          validateRuntimeEnvironment({
            NODE_ENV: targetEnv,
            DATABASE_URL: validDbUrl,
            JWT_ACCESS_SECRET: DEFAULT_TEST_JWT_SECRET,
            SMS_OTP_PROVIDER: 'DISABLED',
          }),
        (err: Error) => {
          assert.match(err.message, /Invalid or missing JWT_ACCESS_SECRET/);
          assert.ok(!err.message.includes(DEFAULT_TEST_JWT_SECRET));
          return true;
        }
      );

      // 3. Secret shorter than 32 bytes
      assert.throws(
        () =>
          validateRuntimeEnvironment({
            NODE_ENV: targetEnv,
            DATABASE_URL: validDbUrl,
            JWT_ACCESS_SECRET: shortSecret,
            SMS_OTP_PROVIDER: 'DISABLED',
          }),
        (err: Error) => {
          assert.match(err.message, /at least 32 bytes/);
          assert.ok(!err.message.includes(shortSecret));
          return true;
        }
      );

      // 4. Direct getter enforcement on env.JWT_ACCESS_SECRET
      process.env.NODE_ENV = targetEnv;
      process.env.JWT_ACCESS_SECRET = DEFAULT_TEST_JWT_SECRET;
      assert.throws(() => env.JWT_ACCESS_SECRET, /Invalid or missing JWT_ACCESS_SECRET/);
    }
  });

  it('requires a dedicated field-encryption secret in staging and production', () => {
    const validDbUrl = 'postgresql://dbuser:supersecretpass@db.example.internal:5432/nityaayu?sslmode=require';
    const validJwtSecret = 'staging-and-prod-safe-jwt-secret-with-at-least-32-bytes!';
    for (const targetEnv of ['staging', 'production']) {
      for (const fieldKey of ['', 'too-short', 'replace_with_a_separate_32_byte_minimum_random_secret']) {
        assert.throws(
          () => validateRuntimeEnvironment({
            NODE_ENV: targetEnv,
            DATABASE_URL: validDbUrl,
            JWT_ACCESS_SECRET: validJwtSecret,
            MARKETPLACE_FIELD_ENCRYPTION_KEY: fieldKey,
            SMS_OTP_PROVIDER: 'DISABLED',
          }),
          /Invalid or missing MARKETPLACE_FIELD_ENCRYPTION_KEY/
        );
      }
      assert.doesNotThrow(() => validateRuntimeEnvironment({
        NODE_ENV: targetEnv,
        DATABASE_URL: validDbUrl,
        JWT_ACCESS_SECRET: validJwtSecret,
        MARKETPLACE_FIELD_ENCRYPTION_KEY: 'dedicated-field-encryption-secret-at-least-32-bytes!',
        SMS_OTP_PROVIDER: 'DISABLED',
      }));
    }
  });

  it('rejects malformed stored password and OTP hash encodings before comparison', async () => {
    assert.equal(await cryptoUtil.verifyPassword('Password123!', 'g'.repeat(128), 'a'.repeat(32)), false);
    assert.equal(await cryptoUtil.verifyPassword('Password123!', 'a'.repeat(128), 'g'.repeat(32)), false);
    assert.equal(cryptoUtil.verifyOtpHash('123456', 'test-context', 'g'.repeat(64)), false);
    assert.equal(cryptoUtil.verifyOtpHash('123456', 'test-context', 'a'.repeat(63)), false);

    const validOtpHash = cryptoUtil.hashOtp('123456', 'test-context');
    assert.equal(cryptoUtil.verifyOtpHash('123456', 'test-context', validOtpHash), true);
    assert.equal(cryptoUtil.verifyOtpHash('654321', 'test-context', validOtpHash), false);
  });

  it('rejects malformed AES-256-GCM ciphertext envelopes before decoding', () => {
    const malformedEnvelopes = [
      'v1:abcd:' + 'a'.repeat(32) + ':00',
      'v1:' + 'a'.repeat(24) + ':abcd:00',
      'v1:' + 'a'.repeat(24) + ':' + 'a'.repeat(32) + ':0g',
      'v1:' + 'a'.repeat(24) + ':' + 'a'.repeat(32) + ':0',
    ];

    for (const envelope of malformedEnvelopes) {
      assert.throws(
        () => decryptFieldAes256Gcm(envelope),
        /Invalid AES-256-GCM serialized ciphertext envelope/
      );
    }
  });

  it('requires a dedicated provider-specific webhook secret in staging and production', () => {
    const validSecret = 'provider-specific-webhook-signing-secret-at-least-32-bytes!';
    for (const targetEnv of ['staging', 'production']) {
      process.env.NODE_ENV = targetEnv;
      delete process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG;
      process.env.MARKETPLACE_WEBHOOK_SECRET = 'legacy-shared-secret-that-must-never-be-used-in-production';
      assert.throws(
        () => getWebhookSigningSecret('NITYAAYU_PG'),
        /MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG must be explicitly configured/
      );

      for (const invalidSecret of ['too-short', 'replace_with_webhook_secret_at_least_32_bytes']) {
        process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG = invalidSecret;
        assert.throws(
          () => getWebhookSigningSecret('NITYAAYU_PG'),
          /MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG must be explicitly configured/
        );
      }

      process.env.MARKETPLACE_WEBHOOK_SECRET_NITYAAYU_PG = validSecret;
      assert.equal(getWebhookSigningSecret('NITYAAYU_PG'), validSecret);
      assert.throws(() => getWebhookSigningSecret('../INVALID'), /Invalid marketplace webhook provider code/);
    }
  });

  it('rejects TEST_HARNESS OTP delivery in both staging and production environments', async () => {
    const validDbUrl = 'postgresql://dbuser:supersecretpass@db.example.internal:5432/nityaayu?sslmode=require';
    const validSecret = 'staging-and-prod-safe-jwt-secret-with-at-least-32-bytes!';

    for (const targetEnv of ['staging', 'production']) {
      assert.throws(
        () =>
          validateRuntimeEnvironment({
            NODE_ENV: targetEnv,
            DATABASE_URL: validDbUrl,
            JWT_ACCESS_SECRET: validSecret,
            MARKETPLACE_FIELD_ENCRYPTION_KEY: 'dedicated-field-encryption-secret-at-least-32-bytes!',
            SMS_OTP_PROVIDER: 'TEST_HARNESS',
          }),
        /Unsafe SMS_OTP_PROVIDER configuration: TEST_HARNESS is strictly prohibited/
      );

      process.env.NODE_ENV = targetEnv;
      process.env.SMS_OTP_PROVIDER = 'TEST_HARNESS';
      assert.throws(
        () => env.SMS_OTP_PROVIDER,
        /Unsafe SMS_OTP_PROVIDER configuration: TEST_HARNESS is strictly prohibited/
      );

      await assert.rejects(
        () => homeCareAttendanceService.requestStartOtp('staff-1', 'assignment-1'),
        /SMS OTP provider is not configured/
      );
    }
  });

  it('rejects missing or non-PostgreSQL DATABASE_URL in staging and production without leaking credentials', () => {
    const validSecret = 'staging-and-prod-safe-jwt-secret-with-at-least-32-bytes!';

    assert.equal(isValidPostgresDatabaseUrl(''), false);
    assert.equal(isValidPostgresDatabaseUrl('mysql://user:pass@localhost:3306/db'), false);
    assert.equal(isValidPostgresDatabaseUrl('postgresql://localhost'), false);
    assert.equal(
      isValidPostgresDatabaseUrl('postgresql://nityaayu:secret@db.internal:5432/nityaayu_staging'),
      true
    );

    for (const targetEnv of ['staging', 'production']) {
      assert.throws(
        () =>
          validateRuntimeEnvironment({
            NODE_ENV: targetEnv,
            DATABASE_URL: 'mysql://admin:my_db_pass_123@localhost:3306/nityaayu',
            JWT_ACCESS_SECRET: validSecret,
            SMS_OTP_PROVIDER: 'DISABLED',
          }),
        (err: Error) => {
          assert.match(err.message, /Invalid or missing DATABASE_URL/);
          assert.ok(!err.message.includes('my_db_pass_123'));
          return true;
        }
      );
    }
  });

  it('keeps GET /api/v1/health as lightweight liveness and returns 200 or 503 on GET /api/v1/health/ready based on DB connectivity', async () => {
    const app = createApp();

    // 1. When test adapter is connected, both /health and /health/ready return 200
    const liveRes = await request(app).get('/api/v1/health');
    assert.equal(liveRes.status, 200);
    assert.equal(liveRes.body.success, true);
    assert.equal(liveRes.body.data.status, 'ok');

    const readyRes = await request(app).get('/api/v1/health/ready');
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.body.success, true);
    assert.equal(readyRes.body.data.status, 'ready');
    assert.equal(readyRes.body.data.database, 'connected');

    // 2. When no database adapter is injected and DATABASE_URL is unset, liveness stays 200 but readiness returns 503
    injectTestDatabaseAdapter(null);
    delete process.env.DATABASE_URL;

    const liveWhenDbDown = await request(app).get('/api/v1/health');
    assert.equal(liveWhenDbDown.status, 200);

    const notReadyRes = await request(app).get('/api/v1/health/ready');
    assert.equal(notReadyRes.status, 503);
    assert.equal(notReadyRes.body.success, false);
    assert.equal(notReadyRes.body.error.code, 'SERVICE_UNAVAILABLE');
    assert.ok(!JSON.stringify(notReadyRes.body).includes('postgresql://'));

    // 3. When database query throws an internal SQL error, /health/ready returns 503 without exposing SQL details
    const failingAdapter = Object.create(testPrismaAdapter);
    failingAdapter.user = {
      ...testPrismaAdapter.user,
      async findUnique() {
        throw new Error(
          'FATAL: password authentication failed for user "nityaayu_admin" at host "10.0.4.12"'
        );
      },
    };
    injectTestDatabaseAdapter(failingAdapter);

    const isReady = await checkDatabaseReadiness();
    assert.equal(isReady, false);

    const failingReadyRes = await request(app).get('/api/v1/health/ready');
    assert.equal(failingReadyRes.status, 503);
    assert.equal(failingReadyRes.body.error.code, 'SERVICE_UNAVAILABLE');
    const serializedBody = JSON.stringify(failingReadyRes.body);
    assert.ok(!serializedBody.includes('nityaayu_admin'));
    assert.ok(!serializedBody.includes('10.0.4.12'));
  });

  it('prunes expired RevokedToken records with a bounded cooldown interval', async () => {
    const now = new Date();
    const expiredDate = new Date(now.getTime() - 60_000);
    const activeDate = new Date(now.getTime() + 60 * 60_000);

    await prisma.revokedToken.create({
      data: {
        jti: 'expired-jti-1',
        userId: 'user-1',
        expiresAt: expiredDate,
        reason: 'USER_LOGOUT',
      },
    });
    await prisma.revokedToken.create({
      data: {
        jti: 'active-jti-2',
        userId: 'user-1',
        expiresAt: activeDate,
        reason: 'USER_LOGOUT',
      },
    });

    // First cleanup prunes the expired token
    const deletedCountFirst = await authService.pruneExpiredRevokedTokens(now, false);
    assert.equal(deletedCountFirst, 1);
    assert.equal(await prisma.revokedToken.findUnique({ where: { jti: 'expired-jti-1' } }), null);
    assert.notEqual(
      await prisma.revokedToken.findUnique({ where: { jti: 'active-jti-2' } }),
      null
    );

    // Insert another expired token immediately; cooldown prevents redundant DB deleteMany call
    await prisma.revokedToken.create({
      data: {
        jti: 'expired-jti-3',
        userId: 'user-1',
        expiresAt: expiredDate,
        reason: 'USER_LOGOUT',
      },
    });

    const deletedWithinCooldown = await authService.pruneExpiredRevokedTokens(
      new Date(now.getTime() + 30_000),
      false
    );
    assert.equal(deletedWithinCooldown, 0);
    assert.notEqual(
      await prisma.revokedToken.findUnique({ where: { jti: 'expired-jti-3' } }),
      null
    );

    // After 15 minutes cooldown elapses, cleanup runs again and removes expired-jti-3
    const afterCooldown = new Date(now.getTime() + 16 * 60 * 1000);
    const deletedAfterCooldown = await authService.pruneExpiredRevokedTokens(
      afterCooldown,
      false
    );
    assert.equal(deletedAfterCooldown, 1);
    assert.equal(await prisma.revokedToken.findUnique({ where: { jti: 'expired-jti-3' } }), null);
  });

  it('configures Express trust proxy conservatively using bounded hop count', () => {
    delete process.env.TRUST_PROXY_HOPS;
    const defaultApp = createApp();
    assert.equal(defaultApp.get('trust proxy'), false);

    process.env.TRUST_PROXY_HOPS = '1';
    const singleHopApp = createApp();
    assert.equal(singleHopApp.get('trust proxy'), 1);

    process.env.TRUST_PROXY_HOPS = '99';
    const outOfBoundsApp = createApp();
    assert.equal(outOfBoundsApp.get('trust proxy'), false);
  });

  it('starts the HTTP server entrypoint and performs graceful shutdown cleanly', async () => {
    const handle = await startServer({
      port: 0,
      host: '127.0.0.1',
      skipSignalHandlers: true,
    });

    assert.ok(handle.port > 0);
    assert.equal(handle.host, '127.0.0.1');

    const statusCode = await new Promise<number>((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${handle.port}/api/v1/health`, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
    });

    assert.equal(statusCode, 200);
    await handle.shutdown('SIGTERM');
    assert.equal(handle.server.listening, false);
  });

  it('enforces strict opt-in and safety invariants in evaluateDisposablePostgresTestGate', () => {
    // 1. Default behavior: SKIP even if DATABASE_URL is present
    const skipDecision = evaluateDisposablePostgresTestGate({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/nityaayu_prod',
    });
    assert.equal(skipDecision.status, 'SKIP');

    // 2. Rejects staging/production NODE_ENV
    const prodDecision = evaluateDisposablePostgresTestGate({
      RUN_LIVE_POSTGRES_TESTS: 'true',
      NODE_ENV: 'production',
      CONFIRM_DISPOSABLE_TEST_DATABASE: DISPOSABLE_DB_CONFIRMATION_TOKEN,
      DISPOSABLE_TEST_DATABASE_URL: 'postgresql://user:pass@localhost:5432/nityaayu_disposable',
    });
    assert.equal(prodDecision.status, 'REJECT');

    // 3. Rejects missing confirmation token
    const missingTokenDecision = evaluateDisposablePostgresTestGate({
      RUN_LIVE_POSTGRES_TESTS: 'true',
      NODE_ENV: 'test',
      DISPOSABLE_TEST_DATABASE_URL: 'postgresql://user:pass@localhost:5432/nityaayu_test',
    });
    assert.equal(missingTokenDecision.status, 'REJECT');

    // 4. Rejects when DISPOSABLE_TEST_DATABASE_URL equals primary DATABASE_URL
    const sameUrlDecision = evaluateDisposablePostgresTestGate({
      RUN_LIVE_POSTGRES_TESTS: 'true',
      NODE_ENV: 'test',
      CONFIRM_DISPOSABLE_TEST_DATABASE: DISPOSABLE_DB_CONFIRMATION_TOKEN,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/nityaayu_disposable',
      DISPOSABLE_TEST_DATABASE_URL: 'postgresql://user:pass@localhost:5432/nityaayu_disposable',
    });
    assert.equal(sameUrlDecision.status, 'REJECT');

    // 5. Rejects database/host names containing prod/staging/live markers
    const prodMarkerDecision = evaluateDisposablePostgresTestGate({
      RUN_LIVE_POSTGRES_TESTS: 'true',
      NODE_ENV: 'test',
      CONFIRM_DISPOSABLE_TEST_DATABASE: DISPOSABLE_DB_CONFIRMATION_TOKEN,
      DISPOSABLE_TEST_DATABASE_URL: 'postgresql://user:pass@localhost:5432/nityaayu_staging_db',
    });
    assert.equal(prodMarkerDecision.status, 'REJECT');

    // 6. Rejects remote host unless ALLOW_REMOTE_DISPOSABLE_POSTGRES_HOST=true
    const remoteBlocked = evaluateDisposablePostgresTestGate({
      RUN_LIVE_POSTGRES_TESTS: 'true',
      NODE_ENV: 'test',
      CONFIRM_DISPOSABLE_TEST_DATABASE: DISPOSABLE_DB_CONFIRMATION_TOKEN,
      DISPOSABLE_TEST_DATABASE_URL: 'postgresql://user:pass@db.ci.internal:5432/nityaayu_ci_ephemeral',
    });
    assert.equal(remoteBlocked.status, 'REJECT');

    // 7. Allows verified loopback disposable test database
    const allowDecision = evaluateDisposablePostgresTestGate({
      RUN_LIVE_POSTGRES_TESTS: 'true',
      NODE_ENV: 'test',
      CONFIRM_DISPOSABLE_TEST_DATABASE: DISPOSABLE_DB_CONFIRMATION_TOKEN,
      DISPOSABLE_TEST_DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/nityaayu_ephemeral_ci',
    });
    assert.equal(allowDecision.status, 'ALLOW');
  });

  it('handles Prisma P2002 unique constraint race conditions idempotently on logout and maps uncaught P2002 to 409 CONFLICT', async () => {
    // 1. Simulate PostgreSQL P2002 duplicate jti error on concurrent logout
    const p2002LogoutAdapter = Object.create(testPrismaAdapter);
    p2002LogoutAdapter.revokedToken = {
      ...testPrismaAdapter.revokedToken,
      async create() {
        const err: any = new Error('Unique constraint failed on the fields: (`jti`)');
        err.code = 'P2002';
        throw err;
      },
    };
    injectTestDatabaseAdapter(p2002LogoutAdapter);

    const logoutResult = await authService.logout({
      id: 'user-p2002-test',
      jti: 'duplicate-jti-123',
      exp: Math.floor(Date.now() / 1000) + 900,
    });
    assert.equal(logoutResult.loggedOut, true);

    // 2. Simulate uncaught Prisma P2002 on concurrent user registration -> 409 CONFLICT without leaking SQL/table details
    const p2002UserAdapter = Object.create(testPrismaAdapter);
    p2002UserAdapter.user = {
      ...testPrismaAdapter.user,
      async create() {
        const err: any = new Error(
          'Invalid `prisma.user.create()` invocation: Unique constraint failed on the fields: (`mobile`)'
        );
        err.code = 'P2002';
        throw err;
      },
    };
    injectTestDatabaseAdapter(p2002UserAdapter);

    const app = createApp();
    const conflictRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9876543219',
      password: 'Password123!',
      fullName: 'Concurrent User',
      role: UserRole.PATIENT,
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.body.error.code, 'CONFLICT');
    assert.ok(!JSON.stringify(conflictRes.body).includes('prisma.user.create'));
  });
});
