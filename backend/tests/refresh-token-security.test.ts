import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { adminService } from '../src/modules/admin/admin.service.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { buildRefreshSessionCookie, shouldUseSecureCookies, verifySameOriginHeader } from '../src/common/utils/cookie-session.util.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import { env, validateRuntimeEnvironment } from '../src/config/env.js';

describe('Secure refresh-token rotation', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.WEB_APP_ORIGIN = 'http://ayuvdwar.test';
    delete process.env.JWT_REFRESH_SECRET;
    delete process.env.TRUST_PROXY_HOPS;
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'refresh-user-001',
      mobile: '9000000001',
      role: UserRole.PATIENT,
      fullName: 'Refresh Test Patient',
    });
  });




  it('fails closed in the refresh-secret getter when staging reuses the access JWT key', () => {
    const sharedSecret = 'a-cryptographically-random-secret-that-is-at-least-32-bytes';
    const previousNodeEnv = process.env.NODE_ENV;
    const previousAccessSecret = process.env.JWT_ACCESS_SECRET;
    const previousRefreshSecret = process.env.JWT_REFRESH_SECRET;
    try {
      process.env.NODE_ENV = 'staging';
      process.env.JWT_ACCESS_SECRET = sharedSecret;
      process.env.JWT_REFRESH_SECRET = sharedSecret;
      assert.throws(
        () => env.JWT_REFRESH_SECRET,
        /JWT_REFRESH_SECRET must be different from JWT_ACCESS_SECRET/
      );
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousAccessSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
      else process.env.JWT_ACCESS_SECRET = previousAccessSecret;
      if (previousRefreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
      else process.env.JWT_REFRESH_SECRET = previousRefreshSecret;
    }
  });

  it('rejects using the access JWT secret as the refresh HMAC secret in staging', () => {
    const sharedSecret = 'a-cryptographically-random-secret-that-is-at-least-32-bytes';
    assert.throws(
      () => validateRuntimeEnvironment({
        NODE_ENV: 'staging',
        DATABASE_URL: 'postgresql://user:password@localhost:5432/ayuvdwar?sslmode=require',
        JWT_ACCESS_SECRET: sharedSecret,
        JWT_REFRESH_SECRET: sharedSecret,
        SMS_OTP_PROVIDER: 'DISABLED',
      }),
      /JWT_REFRESH_SECRET must be different from JWT_ACCESS_SECRET/
    );
  });

  it('enforces Secure refresh cookies in staging and production regardless of proxy headers', () => {
    assert.equal(shouldUseSecureCookies(undefined, 'staging', 0), true);
    assert.equal(shouldUseSecureCookies(undefined, 'production', 0), true);
    assert.equal(shouldUseSecureCookies(undefined, 'test', 0), false);
    const cookie = buildRefreshSessionCookie('opaque-refresh-secret', new Date(Date.now() + 60_000));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.ok(cookie.includes('Path=/api/v1/auth'));
    assert.ok(cookie.includes('opaque-refresh-secret'));
  });

  it('does not trust a spoofed X-Forwarded-Host when validating browser Origin', () => {
    const previousOrigin = process.env.WEB_APP_ORIGIN;
    try {
      delete process.env.WEB_APP_ORIGIN;
      const req = {
        get: (name: string) => ({
          host: 'backend.internal',
          'x-forwarded-host': 'attacker.example',
          origin: 'https://attacker.example',
        }[name.toLowerCase()]),
      } as unknown as import('express').Request;
      assert.equal(verifySameOriginHeader(req), false);
    } finally {
      if (previousOrigin === undefined) delete process.env.WEB_APP_ORIGIN;
      else process.env.WEB_APP_ORIGIN = previousOrigin;
    }
  });

  it('accepts only the explicitly configured website origin behind a host-rewriting proxy', () => {
    const previousOrigin = process.env.WEB_APP_ORIGIN;
    try {
      process.env.WEB_APP_ORIGIN = 'https://app.ayuvdwar.test';
      const req = {
        get: (name: string) => ({
          host: 'backend.internal',
          'x-forwarded-host': 'attacker.example',
          origin: 'https://app.ayuvdwar.test',
        }[name.toLowerCase()]),
      } as unknown as import('express').Request;
      assert.equal(verifySameOriginHeader(req), true);
    } finally {
      if (previousOrigin === undefined) delete process.env.WEB_APP_ORIGIN;
      else process.env.WEB_APP_ORIGIN = previousOrigin;
    }
  });

  it('honors valid refresh-session durations, defaults invalid values, and clamps boundaries', async () => {
    const previousExpiry = process.env.JWT_REFRESH_EXPIRES_IN;
    const cases = [
      { configured: '7d', expectedMs: 7 * 24 * 60 * 60 * 1000 },
      { configured: '12h', expectedMs: 12 * 60 * 60 * 1000 },
      { configured: '30m', expectedMs: 30 * 60 * 1000 },
      { configured: '60s', expectedMs: 60 * 1000 },
      { configured: 'invalid-duration', expectedMs: 30 * 24 * 60 * 60 * 1000 },
      { configured: '30s', expectedMs: 60 * 1000 },
      { configured: '120d', expectedMs: 90 * 24 * 60 * 60 * 1000 },
    ];
    try {
      for (const testCase of cases) {
        process.env.JWT_REFRESH_EXPIRES_IN = testCase.configured;
        const before = Date.now();
        const session = await authService.createRefreshSession('refresh-user-001');
        const actualDuration = session.expiresAt.getTime() - before;
        assert.ok(
          Math.abs(actualDuration - testCase.expectedMs) < 5_000,
          `expected ${testCase.configured} to resolve to ${testCase.expectedMs}ms, got ${actualDuration}ms`
        );
      }
    } finally {
      if (previousExpiry === undefined) delete process.env.JWT_REFRESH_EXPIRES_IN;
      else process.env.JWT_REFRESH_EXPIRES_IN = previousExpiry;
    }
  });

  it('issues browser-only HttpOnly refresh cookies and detects replay through the HTTP route', async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const app = createApp();
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .send({
        mobile: '9000000002',
        password: 'Password123!',
        fullName: 'Browser Refresh Patient',
        role: UserRole.PATIENT,
      });
    assert.equal(registration.status, 201);

    const initialCookies = registration.headers['set-cookie'] as string[];
    const csrfSetCookie = initialCookies.find((cookie) => cookie.startsWith('nityaayu_csrf='));
    const refreshSetCookie = initialCookies.find((cookie) => cookie.startsWith('nityaayu_refresh='));
    assert.ok(csrfSetCookie);
    assert.ok(refreshSetCookie);
    assert.match(refreshSetCookie, /HttpOnly/);
    assert.match(refreshSetCookie, /SameSite=Strict/);
    assert.ok(refreshSetCookie.includes('Path=/api/v1/auth'));
    const csrfPair = csrfSetCookie!.split(';')[0];
    const refreshPair = refreshSetCookie!.split(';')[0];
    const csrfValue = decodeURIComponent(csrfPair.slice('nityaayu_csrf='.length));

    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', [csrfPair, refreshPair].join('; '))
      .set('X-CSRF-Token', csrfValue);
    assert.equal(rotated.status, 200, JSON.stringify(rotated.body));
    assert.equal(rotated.body.data.accessToken, undefined);
    assert.equal(typeof rotated.body.data.csrfToken, 'string');
    assert.ok(!JSON.stringify(rotated.body).includes(refreshPair.split('=')[1]));
    const replacementCookie = (rotated.headers['set-cookie'] as string[]).find((cookie) =>
      cookie.startsWith('nityaayu_refresh=')
    );
    assert.ok(replacementCookie);
    assert.notEqual(replacementCookie!.split(';')[0], refreshPair);

    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', [csrfPair, refreshPair].join('; '))
      .set('X-CSRF-Token', csrfValue);
    assert.equal(replay.status, 401);
    assert.match(replay.body.error.message, /reuse detected/i);
  });

  it('does not issue refresh credentials to requests without browser-origin signals', async () => {
    const registration = await request(createApp())
      .post('/api/v1/auth/register')
      .send({
        mobile: '9000000003',
        password: 'Password123!',
        fullName: 'Mobile Contract Patient',
        role: UserRole.PATIENT,
      });
    assert.equal(registration.status, 201);
    const cookies = registration.headers['set-cookie'] as string[];
    assert.ok(!cookies.some((cookie) => cookie.startsWith('nityaayu_refresh=')));
  });

  it('keeps Android password-change responses on the Bearer contract without issuing a refresh credential', async () => {
    const credentials = await cryptoUtil.hashPassword('CurrentPassword123!');
    testPrismaAdapter.seedTestUser({
      id: 'refresh-user-001',
      mobile: '9000000001',
      role: UserRole.PATIENT,
      fullName: 'Refresh Test Patient',
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
    });
    const existing = await authService.createRefreshSession('refresh-user-001');
    const accessToken = cryptoUtil.signAccessToken({
      userId: 'refresh-user-001',
      mobile: '9000000001',
      role: UserRole.PATIENT,
    });
    const response = await request(createApp())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'CurrentPassword123!',
        newPassword: 'NewPassword456!',
      });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(response.body.data.accessToken);
    const refreshCookies = (response.headers['set-cookie'] as string[]).filter((cookie) =>
      cookie.startsWith('nityaayu_refresh=')
    );
    assert.equal(refreshCookies.length, 1);
    assert.match(refreshCookies[0], /Max-Age=0/);
    const existingRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(existing.rawToken) },
    });
    assert.ok(existingRow?.revokedAt);
  });

  it('persists only an HMAC digest and rotates a refresh credential exactly once', async () => {
    const initial = await authService.createRefreshSession('refresh-user-001');
    const initialHash = (await prisma.refreshToken.findUnique({
      where: { tokenHash: (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(initial.rawToken) },
    }))?.tokenHash;
    assert.ok(initialHash);
    assert.notEqual(initialHash, initial.rawToken);

    const rotated = await authService.rotateRefreshToken(initial.rawToken);
    assert.equal(rotated.user.id, 'refresh-user-001');
    assert.ok(rotated.accessToken);
    assert.notEqual(rotated.rawToken, initial.rawToken);

    const oldRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(initial.rawToken) },
    });
    assert.ok(oldRow?.consumedAt);
    assert.equal(oldRow?.replacedByTokenId !== null, true);
  });

  it('revokes the complete family when a consumed refresh credential is replayed', async () => {
    const initial = await authService.createRefreshSession('refresh-user-001');
    const rotated = await authService.rotateRefreshToken(initial.rawToken);

    await assert.rejects(
      () => authService.rotateRefreshToken(initial.rawToken),
      /reuse detected/i
    );

    const nextHash = (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(rotated.rawToken);
    const nextRow = await prisma.refreshToken.findUnique({ where: { tokenHash: nextHash } });
    assert.ok(nextRow?.revokedAt, 'replacement token must be revoked after replay');
  });

  it('allows only one concurrent rotation and revokes the family on the losing replay', async () => {
    const initial = await authService.createRefreshSession('refresh-user-001');
    const outcomes = await Promise.allSettled([
      authService.rotateRefreshToken(initial.rawToken),
      authService.rotateRefreshToken(initial.rawToken),
    ]);
    assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1);
    assert.equal(outcomes.filter((item) => item.status === 'rejected').length, 1);
    const success = outcomes.find((item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof authService.rotateRefreshToken>>> => item.status === 'fulfilled');
    assert.ok(success);
    const cryptoUtil = (await import('../src/common/utils/crypto.util.js')).cryptoUtil;
    const replacement = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(success.value.rawToken) },
    });
    assert.ok(replacement?.revokedAt, 'concurrent replay must revoke the winning replacement token');
  });

  it('rejects expired refresh credentials', async () => {
    const rawToken = (await import('../src/common/utils/crypto.util.js')).cryptoUtil.generateRefreshToken();
    await prisma.refreshToken.create({
      data: {
        familyId: '8e90a65e-4d0e-4f0c-9f4f-2f3cbf8c7d11',
        userId: 'refresh-user-001',
        tokenHash: (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(rawToken),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await assert.rejects(() => authService.rotateRefreshToken(rawToken), /invalid or expired/i);
  });

  it('revokes all refresh sessions when a user changes their password', async () => {
    const credentials = await cryptoUtil.hashPassword('CurrentPassword123!');
    testPrismaAdapter.seedTestUser({
      id: 'refresh-user-001',
      mobile: '9000000001',
      role: UserRole.PATIENT,
      fullName: 'Refresh Test Patient',
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
    });
    const first = await authService.createRefreshSession('refresh-user-001');
    const second = await authService.createRefreshSession('refresh-user-001');
    const changed = await authService.changePassword(
      { id: 'refresh-user-001', jti: 'refresh-password-change-jti' },
      { currentPassword: 'CurrentPassword123!', newPassword: 'NewPassword456!' }
    );
    assert.equal(changed.user.id, 'refresh-user-001');
    const rows = await Promise.all([
      prisma.refreshToken.findUnique({ where: { tokenHash: cryptoUtil.hashRefreshToken(first.rawToken) } }),
      prisma.refreshToken.findUnique({ where: { tokenHash: cryptoUtil.hashRefreshToken(second.rawToken) } }),
    ]);
    assert.ok(rows.every((row) => Boolean(row?.revokedAt)));
  });

  it('revokes all refresh sessions when an administrator deactivates an account', async () => {
    testPrismaAdapter.seedTestUser({
      id: 'refresh-super-admin',
      mobile: '9000000099',
      role: UserRole.SUPER_ADMIN,
      fullName: 'Refresh Test Admin',
    });
    const session = await authService.createRefreshSession('refresh-user-001');
    await adminService.updateUserStatus(
      { id: 'refresh-super-admin', role: UserRole.SUPER_ADMIN },
      'refresh-user-001',
      { isActive: false, reason: 'Security test account deactivation' }
    );
    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(session.rawToken) },
    });
    assert.ok(row?.revokedAt);
    await assert.rejects(
      () => authService.rotateRefreshToken(session.rawToken),
      /invalid or expired/i,
      'a deactivated account refresh credential must not be accepted'
    );
  });

  it('revokes every active refresh family after password change session revocation request', async () => {
    const first = await authService.createRefreshSession('refresh-user-001');
    const second = await authService.createRefreshSession('refresh-user-001');
    await authService.revokeRefreshSession(undefined, 'refresh-user-001');
    const cryptoUtil = (await import('../src/common/utils/crypto.util.js')).cryptoUtil;
    const rows = await Promise.all([
      prisma.refreshToken.findUnique({ where: { tokenHash: cryptoUtil.hashRefreshToken(first.rawToken) } }),
      prisma.refreshToken.findUnique({ where: { tokenHash: cryptoUtil.hashRefreshToken(second.rawToken) } }),
    ]);
    assert.ok(rows.every((row) => Boolean(row?.revokedAt)));
  });

  it('rejects refresh requests with missing CSRF proof or a cross-origin Origin', async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const app = createApp();
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .send({
        mobile: '9000000004',
        password: 'Password123!',
        fullName: 'CSRF Test Patient',
        role: UserRole.PATIENT,
      });
    assert.equal(registration.status, 201);
    const cookies = registration.headers['set-cookie'] as string[];
    const csrfPair = cookies.find((cookie) => cookie.startsWith('nityaayu_csrf='))!.split(';')[0];
    const refreshPair = cookies.find((cookie) => cookie.startsWith('nityaayu_refresh='))!.split(';')[0];
    const csrfValue = decodeURIComponent(csrfPair.slice('nityaayu_csrf='.length));

    const missingCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', [csrfPair, refreshPair].join('; '));
    assert.equal(missingCsrf.status, 403);

    const crossOrigin = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://attacker.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', [csrfPair, refreshPair].join('; '))
      .set('X-CSRF-Token', csrfValue);
    assert.equal(crossOrigin.status, 403);
  });

  it('revokes the browser refresh family on a successful logout', async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const app = createApp();
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .send({
        mobile: '9000000005',
        password: 'Password123!',
        fullName: 'Logout Test Patient',
        role: UserRole.PATIENT,
      });
    assert.equal(registration.status, 201);
    const cookies = registration.headers['set-cookie'] as string[];
    const sessionPair = cookies.find((cookie) => cookie.startsWith('nityaayu_session='))!.split(';')[0];
    const csrfPair = cookies.find((cookie) => cookie.startsWith('nityaayu_csrf='))!.split(';')[0];
    const refreshPair = cookies.find((cookie) => cookie.startsWith('nityaayu_refresh='))!.split(';')[0];
    const rawRefreshToken = decodeURIComponent(refreshPair.slice('nityaayu_refresh='.length));
    const csrfValue = decodeURIComponent(csrfPair.slice('nityaayu_csrf='.length));

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', [sessionPair, csrfPair, refreshPair].join('; '))
      .set('X-CSRF-Token', csrfValue);
    assert.equal(logout.status, 200, JSON.stringify(logout.body));

    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(rawRefreshToken) },
    });
    assert.ok(row?.revokedAt);
    const clearCookies = logout.headers['set-cookie'] as string[];
    assert.ok(clearCookies.some((cookie) => cookie.startsWith('nityaayu_refresh=') && /Max-Age=0/.test(cookie)));
  });


  it('retains expired refresh rows for seven days so consumed-token replay can still be detected', async () => {
    const recentlyExpiredRaw = cryptoUtil.generateRefreshToken();
    const oldExpiredRaw = cryptoUtil.generateRefreshToken();
    await prisma.refreshToken.create({
      data: {
        familyId: '8e90a65e-4d0e-4f0c-9f4f-2f3cbf8c7d12',
        userId: 'refresh-user-001',
        tokenHash: cryptoUtil.hashRefreshToken(recentlyExpiredRaw),
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        consumedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      },
    });
    await prisma.refreshToken.create({
      data: {
        familyId: '8e90a65e-4d0e-4f4f-2f3cbf8c7d13',
        userId: 'refresh-user-001',
        tokenHash: cryptoUtil.hashRefreshToken(oldExpiredRaw),
        expiresAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
      },
    });

    await authService.pruneExpiredRefreshTokens(new Date(), true);

    const retained = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(recentlyExpiredRaw) },
    });
    const pruned = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(oldExpiredRaw) },
    });
    assert.ok(retained, 'recently expired token must remain as a replay marker');
    assert.equal(pruned, null, 'old expired token should be cleaned up');
  });


  it('allows browser logout through the refresh cookie when the access cookie is unavailable', async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const app = createApp();
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .send({
        mobile: '9000000006',
        password: 'Password123!',
        fullName: 'Expired Access Logout Patient',
        role: UserRole.PATIENT,
      });
    assert.equal(registration.status, 201);
    const cookies = registration.headers['set-cookie'] as string[];
    const csrfPair = cookies.find((cookie) => cookie.startsWith('nityaayu_csrf='))!.split(';')[0];
    const refreshPair = cookies.find((cookie) => cookie.startsWith('nityaayu_refresh='))!.split(';')[0];
    const rawRefreshToken = decodeURIComponent(refreshPair.slice('nityaayu_refresh='.length));
    const csrfValue = decodeURIComponent(csrfPair.slice('nityaayu_csrf='.length));
    const cookieHeader = [csrfPair, refreshPair].join('; ');

    const normalLogout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfValue);
    assert.equal(normalLogout.status, 401);

    const fallbackLogout = await request(app)
      .post('/api/v1/auth/logout/refresh-session')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfValue);
    assert.equal(fallbackLogout.status, 200, JSON.stringify(fallbackLogout.body));

    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(rawRefreshToken) },
    });
    assert.ok(row?.revokedAt);
    const clearCookies = fallbackLogout.headers['set-cookie'] as string[];
    assert.ok(clearCookies.some((cookie) => cookie.startsWith('nityaayu_refresh=') && /Max-Age=0/.test(cookie)));
  });

  it('rejects expired-access logout fallback without CSRF proof or from another origin', async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const app = createApp();
    const registration = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .send({
        mobile: '9000000007',
        password: 'Password123!',
        fullName: 'Logout CSRF Test Patient',
        role: UserRole.PATIENT,
      });
    assert.equal(registration.status, 201);
    const cookies = registration.headers['set-cookie'] as string[];
    const csrfPair = cookies.find((cookie) => cookie.startsWith('nityaayu_csrf='))!.split(';')[0];
    const refreshPair = cookies.find((cookie) => cookie.startsWith('nityaayu_refresh='))!.split(';')[0];
    const csrfValue = decodeURIComponent(csrfPair.slice('nityaayu_csrf='.length));
    const cookieHeader = [csrfPair, refreshPair].join('; ');

    const missingCsrf = await request(app)
      .post('/api/v1/auth/logout/refresh-session')
      .set('Origin', 'http://ayuvdwar.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', cookieHeader);
    assert.equal(missingCsrf.status, 403);

    const crossOrigin = await request(app)
      .post('/api/v1/auth/logout/refresh-session')
      .set('Origin', 'http://attacker.test')
      .set('X-Forwarded-Host', 'ayuvdwar.test')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfValue);
    assert.equal(crossOrigin.status, 403);

    const rawRefreshToken = decodeURIComponent(refreshPair.slice('nityaayu_refresh='.length));
    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: cryptoUtil.hashRefreshToken(rawRefreshToken) },
    });
    assert.equal(row?.revokedAt, null, 'rejected logout attempts must not revoke a valid session');
  });

});
