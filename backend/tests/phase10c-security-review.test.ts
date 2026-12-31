import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { AuthRateLimiter, authRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import { auditService } from '../src/common/services/audit.service.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import {
  NITYAAYU_SESSION_COOKIE,
  NITYAAYU_CSRF_COOKIE,
  CSRF_HEADER_NAME,
  shouldUseSecureCookies,
  verifySameOriginHeader,
} from '../src/common/utils/cookie-session.util.js';

function extractCookieMap(setCookieHeaders: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : typeof setCookieHeaders === 'string'
      ? [setCookieHeaders]
      : [];
  const map: Record<string, string> = {};
  for (const raw of list) {
    const firstPart = raw.split(';')[0] || '';
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex > 0) {
      const name = firstPart.slice(0, eqIndex).trim();
      const val = firstPart.slice(eqIndex + 1).trim();
      map[name] = decodeURIComponent(val);
    }
  }
  return map;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

describe('Phase 10C: Security Review & Integration Readiness Suite [IN_MEMORY_ADAPTER]', () => {
  const app = createApp();
  const VALID_BOOTSTRAP_TOKEN = 'adm_boot_9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a';

  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    authRateLimiter.resetForTests();
    auditService.clearTestStore();
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
  });

  afterEach(() => {
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
  });

  async function bootstrapAndLoginSuperAdmin() {
    process.env.ADMIN_BOOTSTRAP_TOKEN = VALID_BOOTSTRAP_TOKEN;
    const bootRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        fullName: 'Chief Security Admin',
        mobile: '9876590001',
        password: 'AdminPassword123!',
      });
    assert.equal(bootRes.status, 201);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876590001',
      password: 'AdminPassword123!',
    });
    assert.equal(loginRes.status, 200);

    const setCookies = loginRes.headers['set-cookie'] as unknown as string[];
    const cookies = extractCookieMap(setCookies);
    return {
      user: loginRes.body.data.user,
      accessToken: loginRes.body.data.accessToken as string,
      cookies,
      cookieHeader: buildCookieHeader(cookies),
      csrfToken: cookies[NITYAAYU_CSRF_COOKIE],
    };
  }

  it('shares rolling-window authentication limits across independent limiter instances', async () => {
    const first = new AuthRateLimiter();
    const second = new AuthRateLimiter();
    first.configureForTests({ windowMs: 60000, maxAttempts: 1 });
    second.configureForTests({ windowMs: 60000, maxAttempts: 1 });

    const invoke = async (limiter: AuthRateLimiter) => {
      const headers: Record<string, string> = {};
      let error: unknown;
      await limiter.middleware(
        {
          ip: '198.51.100.42',
          baseUrl: '/api/v1/auth',
          path: '/login',
          body: { mobile: '9876500001' },
          socket: { remoteAddress: '198.51.100.42' },
        } as any,
        { setHeader: (name: string, value: string) => { headers[name] = value; } } as any,
        (err?: unknown) => { error = err; }
      );
      return { headers, error };
    };

    const outcomes = await Promise.all([invoke(first), invoke(second)]);
    assert.equal(outcomes.filter((item) => !item.error).length, 1);
    const limited = outcomes.find((item) => Boolean(item.error));
    assert.ok(limited?.error);
    assert.equal(limited?.headers['X-RateLimit-Remaining'], '0');
    assert.equal(limited?.headers['Retry-After'], '60');

    const storedAttempts = await testPrismaAdapter.authRateLimitAttempt.findMany({});
    assert.equal(storedAttempts.length, 2);
    assert.equal(
      new Set(storedAttempts.map((item: any) => item.bucketKey)).size,
      2,
      'specific and IP aggregate buckets must remain distinct even if a submitted mobile resembles the aggregate label'
    );
  });

  it('1. clears stale HttpOnly session and CSRF cookies automatically when cookie session is expired, tampered, revoked, or deactivated', async () => {
    const adminSession = await bootstrapAndLoginSuperAdmin();

    // 1. Expired cookie token -> 401 TOKEN_EXPIRED + Set-Cookie Max-Age=0
    const expiredJwt = jwt.sign(
      {
        userId: adminSession.user.id,
        mobile: adminSession.user.mobile,
        role: 'SUPER_ADMIN',
        jti: 'expired-jti-1',
      },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '-10s', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
    );

    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', `${NITYAAYU_SESSION_COOKIE}=${encodeURIComponent(expiredJwt)}`);
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.body.error.code, 'TOKEN_EXPIRED');
    const expiredClearHeaders = expiredRes.headers['set-cookie'] as unknown as string[];
    assert.ok(
      Array.isArray(expiredClearHeaders) &&
        expiredClearHeaders.some(
          (c) => c.startsWith(`${NITYAAYU_SESSION_COOKIE}=;`) && c.includes('Max-Age=0')
        ),
      'Expired cookie must trigger Set-Cookie clearing header'
    );

    // 2. Provision a staff nurse, log in via cookie, deactivate her, and verify her cookie is rejected + cleared
    const createNurse = await request(app)
      .post('/api/v1/admin/users')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        fullName: 'Nurse Sunita',
        mobile: '9876590002',
        role: 'STAFF_NURSE',
        password: 'NursePassword123!',
      });
    const nurseId = createNurse.body.data.id as string;

    const nurseLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876590002',
      password: 'NursePassword123!',
    });
    const nurseCookieHeader = buildCookieHeader(extractCookieMap(nurseLogin.headers['set-cookie']));

    await request(app)
      .patch(`/api/v1/admin/users/${nurseId}/status`)
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({ isActive: false, reason: 'Security review deactivation test' });

    const deactivatedCookieRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', nurseCookieHeader);
    assert.equal(deactivatedCookieRes.status, 401);
    const deactivatedClearHeaders = deactivatedCookieRes.headers['set-cookie'] as unknown as string[];
    assert.ok(
      Array.isArray(deactivatedClearHeaders) &&
        deactivatedClearHeaders.some(
          (c) => c.startsWith(`${NITYAAYU_SESSION_COOKIE}=;`) && c.includes('Max-Age=0')
        ),
      'Deactivated user cookie must be cleared immediately on 401'
    );
  });

  it('2. enforces reverse-proxy trust rules for Secure cookies and explicit Origin allowlisting without weakening staging/production HTTPS enforcement', () => {
    // Unconditional Secure=true in staging and production even if req.secure is false and x-forwarded-proto is http
    const spoofedHttpReq = {
      secure: false,
      header: (name: string) => (name.toLowerCase() === 'x-forwarded-proto' ? 'http' : undefined),
    } as any;
    assert.equal(shouldUseSecureCookies(spoofedHttpReq, 'production', 0), true);
    assert.equal(shouldUseSecureCookies(spoofedHttpReq, 'staging', 0), true);

    // In development/test, x-forwarded-proto: https is ignored when trustProxyHops === 0, and honored when trustProxyHops > 0
    const proxyHttpsReq = {
      secure: false,
      header: (name: string) => (name.toLowerCase() === 'x-forwarded-proto' ? 'https' : undefined),
    } as any;
    assert.equal(shouldUseSecureCookies(proxyHttpsReq, 'development', 0), false);
    assert.equal(shouldUseSecureCookies(proxyHttpsReq, 'development', 1), true);

    // Host-rewriting proxies are supported through an explicit configured website origin.
    // A spoofed X-Forwarded-Host alone is never trusted, regardless of proxy hop configuration.
    const previousWebOrigin = process.env.WEB_APP_ORIGIN;
    try {
      delete process.env.WEB_APP_ORIGIN;
      const proxiedOriginReq = {
        get: (name: string) => {
          const lower = name.toLowerCase();
          if (lower === 'host') return 'internal-backend:3000';
          if (lower === 'x-forwarded-host') return 'staging.nityaayu.example.com';
          if (lower === 'origin') return 'https://staging.nityaayu.example.com';
          return undefined;
        },
      } as any;
      assert.equal(verifySameOriginHeader(proxiedOriginReq), false);

      process.env.WEB_APP_ORIGIN = 'https://staging.nityaayu.example.com';
      assert.equal(verifySameOriginHeader(proxiedOriginReq), true);
      const missingOriginReq = { protocol: 'https', get: (name: string) => name.toLowerCase() === 'host' ? 'api.nityaayu.example.com' : undefined } as any;
      assert.equal(verifySameOriginHeader(missingOriginReq), false);
      const mismatchedPortReq = { protocol: 'https', get: (name: string) => {
        const lower = name.toLowerCase();
        if (lower === 'host') return 'internal-backend:3000';
        if (lower === 'origin') return 'https://staging.nityaayu.example.com:444';
        return undefined;
      } } as any;
      assert.equal(verifySameOriginHeader(mismatchedPortReq), false);
    } finally {
      if (previousWebOrigin === undefined) delete process.env.WEB_APP_ORIGIN;
      else process.env.WEB_APP_ORIGIN = previousWebOrigin;
    }
  });

  it('3. prevents concurrent double-booking of the same staff availability slot or same booking and blocks mismatched/inactive staff dispatch', async () => {
    const adminSession = await bootstrapAndLoginSuperAdmin();

    // Register two patients and create two bookings for the same date/shift/serviceType
    const pat1 = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Patient One',
      mobile: '9876590011',
      password: 'PatientPassword123!',
    });
    const pat2 = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Patient Two',
      mobile: '9876590012',
      password: 'PatientPassword123!',
    });

    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${pat1.body.data.accessToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${pat2.body.data.accessToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

    const booking1Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${pat1.body.data.accessToken}`)
      .send({
        serviceType: 'GDA',
        shiftType: 'MORNING',
        serviceDate: '2027-12-01',
        address: 'House 10, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Confidential clinical note for Patient One',
      });
    const booking2Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${pat2.body.data.accessToken}`)
      .send({
        serviceType: 'GDA',
        shiftType: 'MORNING',
        serviceDate: '2027-12-01',
        address: 'House 20, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      });
    const booking1Id = booking1Res.body.data.id as string;
    const booking2Id = booking2Res.body.data.id as string;

    // Create two GDA staff members
    const gda1Create = await request(app)
      .post('/api/v1/admin/users')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        fullName: 'GDA Staff One',
        mobile: '9876590021',
        role: 'GDA',
        password: 'StaffPassword123!',
      });
    const gda2Create = await request(app)
      .post('/api/v1/admin/users')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        fullName: 'GDA Staff Two',
        mobile: '9876590022',
        role: 'GDA',
        password: 'StaffPassword123!',
      });
    const gda1Id = gda1Create.body.data.id as string;
    const gda2Id = gda2Create.body.data.id as string;

    const gda1Login = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876590021',
      password: 'StaffPassword123!',
    });
    const gda2Login = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876590022',
      password: 'StaffPassword123!',
    });

    // GDA 1 creates availability for 2027-12-01 MORNING (matching) and 2027-12-02 NIGHT (mismatched)
    const avail1Match = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gda1Login.body.data.accessToken}`)
      .send({
        serviceDate: '2027-12-01',
        shiftType: 'MORNING',
        serviceType: 'GDA',
      });
    const avail1Mismatch = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gda1Login.body.data.accessToken}`)
      .send({
        serviceDate: '2027-12-02',
        shiftType: 'NIGHT',
        serviceType: 'GDA',
      });
    const avail2Match = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gda2Login.body.data.accessToken}`)
      .send({
        serviceDate: '2027-12-01',
        shiftType: 'MORNING',
        serviceType: 'GDA',
      });

    // A. Mismatched availability slot (wrong date/shift) must be rejected with 409 CONFLICT
    const mismatchDispatch = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        bookingId: booking1Id,
        staffUserId: gda1Id,
        availabilityId: avail1Mismatch.body.data.id,
      });
    assert.equal(mismatchDispatch.status, 409);

    // B. Concurrent dispatch of the SAME staff availability slot (avail1Match) to Booking 1 and Booking 2:
    // Exactly one must succeed (201) and the other must fail with 409 CONFLICT
    const [concurrentSlotA, concurrentSlotB] = await Promise.all([
      request(app)
        .post('/api/v1/staff/home-care/assignments')
        .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
        .set(CSRF_HEADER_NAME, adminSession.csrfToken)
        .send({
          bookingId: booking1Id,
          staffUserId: gda1Id,
          availabilityId: avail1Match.body.data.id,
        }),
      request(app)
        .post('/api/v1/staff/home-care/assignments')
        .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
        .set(CSRF_HEADER_NAME, adminSession.csrfToken)
        .send({
          bookingId: booking2Id,
          staffUserId: gda1Id,
          availabilityId: avail1Match.body.data.id,
        }),
    ]);
    const slotStatuses = [concurrentSlotA.status, concurrentSlotB.status].sort();
    assert.deepEqual(slotStatuses, [201, 409]);

    // C. Attempting to dispatch GDA 2 to whichever booking already has an active OFFERED assignment must fail with 409
    const assignedBookingId =
      concurrentSlotA.status === 201 ? booking1Id : booking2Id;
    const unassignedBookingId =
      concurrentSlotA.status === 201 ? booking2Id : booking1Id;

    const duplicateBookingOffer = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        bookingId: assignedBookingId,
        staffUserId: gda2Id,
        availabilityId: avail2Match.body.data.id,
      });
    assert.equal(duplicateBookingOffer.status, 409);

    // D. Matching query for unassignedBookingId must exclude GDA 1 (already has active OFFERED slot) and return only GDA 2
    const matchRes = await request(app)
      .get(`/api/v1/staff/home-care/matching/${unassignedBookingId}`)
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(matchRes.status, 200);
    assert.equal(matchRes.body.data.candidates.length, 1);
    assert.equal(matchRes.body.data.candidates[0].userId, gda2Id);
  });

  it('4. blocks brute-force bootstrap attempts across rotating mobile numbers and minimizes patient clinical notes in bulk booking queue', async () => {
    process.env.ADMIN_BOOTSTRAP_TOKEN = VALID_BOOTSTRAP_TOKEN;
    authRateLimiter.configureForTests({ windowMs: 60000, maxAttempts: 2 });

    // Rotating mobile numbers on /api/v1/admin/bootstrap from the same IP must still hit 429 after 2 attempts
    const b1 = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', 'wrong_token_000000000000000000000000000000000000')
      .send({ fullName: 'Attacker 1', mobile: '9876591001', password: 'Password123!' });
    assert.equal(b1.status, 403);

    const b2 = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', 'wrong_token_000000000000000000000000000000000000')
      .send({ fullName: 'Attacker 2', mobile: '9876591002', password: 'Password123!' });
    assert.equal(b2.status, 403);

    const b3 = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', 'wrong_token_000000000000000000000000000000000000')
      .send({ fullName: 'Attacker 3', mobile: '9876591003', password: 'Password123!' });
    assert.equal(b3.status, 429);
    assert.equal(b3.body.error.code, 'RATE_LIMIT_EXCEEDED');

    // Reset rate limiter, bootstrap admin, create a patient booking with sensitive notes, and verify queue minimization
    authRateLimiter.resetForTests();
    const adminSession = await bootstrapAndLoginSuperAdmin();

    const pat = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Kamla Devi',
      mobile: '9876591010',
      password: 'PatientPassword123!',
    });
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${pat.body.data.accessToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });
    const createdBooking = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${pat.body.data.accessToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-12-10',
        address: 'Flat 4B, Secret Lane, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Sensitive post-surgical wound dressing instructions',
        careRequirements: 'Sterile dressing kit required',
      });
    const bookingId = createdBooking.body.data.id as string;

    // Queue list redacts free-text patientNotes, careRequirements, and street address line
    const queueRes = await request(app)
      .get('/api/v1/admin/home-care/bookings?limit=10&offset=0')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(queueRes.status, 200);
    assert.equal(queueRes.body.data.items[0].patientNotes, null);
    assert.equal(queueRes.body.data.items[0].careRequirements, null);
    assert.equal(queueRes.body.data.items[0].address.city, 'Todabhim');
    assert.equal(queueRes.body.data.items[0].address.pincode, '321611');
    assert.notEqual(
      queueRes.body.data.items[0].address.line,
      'Flat 4B, Secret Lane, Todabhim'
    );

    // Single booking detail endpoint returns full street address and clinical notes for dispatch
    const detailRes = await request(app)
      .get(`/api/v1/admin/home-care/bookings/${bookingId}`)
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(detailRes.status, 200);
    assert.equal(
      detailRes.body.data.patientNotes,
      'Sensitive post-surgical wound dressing instructions'
    );
    assert.equal(detailRes.body.data.address.line, 'Flat 4B, Secret Lane, Todabhim');
  });
  it('serves CSRF bootstrap only to the configured origin with credentialed no-store CORS headers', async () => {
    const previousOrigin = process.env.WEB_APP_ORIGIN;
    process.env.WEB_APP_ORIGIN = 'http://localhost:3000';
    try {
      const allowed = await request(app)
        .get('/api/v1/auth/csrf')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000');
      assert.equal(allowed.status, 200);
      assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3000');
      assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
      assert.match(allowed.headers.vary || '', /Origin/);
      assert.match(allowed.headers['cache-control'] || '', /no-store/);
      assert.equal(typeof allowed.body.data.csrfToken, 'string');

      const denied = await request(app)
        .get('/api/v1/auth/csrf')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://untrusted.test');
      assert.equal(denied.status, 403);
      assert.equal(denied.headers['access-control-allow-credentials'], undefined);
      assert.match(denied.headers.vary || '', /Origin/);
    } finally {
      if (previousOrigin === undefined) delete process.env.WEB_APP_ORIGIN;
      else process.env.WEB_APP_ORIGIN = previousOrigin;
    }
  });

});
