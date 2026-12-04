import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import { auditService } from '../src/common/services/audit.service.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import {
  NITYAAYU_SESSION_COOKIE,
  NITYAAYU_CSRF_COOKIE,
  CSRF_HEADER_NAME,
  shouldUseSecureCookies,
} from '../src/common/utils/cookie-session.util.js';
import {
  getAdminRoleCapabilities,
  escapeHtmlText,
  extractCsrfTokenFromCookieString,
  computePaginationState,
  validateBookingFilterInput,
  validateStatusReasonInput,
  mapHttpStatusToViewStatus,
} from '../src/web/admin/admin-dashboard.logic.js';
import { UserRole } from '../src/common/types/roles.enum.js';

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

describe('Phase 10B: Admin Web Dashboard Foundation & Cookie/CSRF Session Security [IN_MEMORY_ADAPTER]', () => {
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
        fullName: 'Super Admin Todabhim',
        mobile: '9876500001',
        password: 'AdminPassword123!',
      });
    assert.equal(bootRes.status, 201);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500001',
      password: 'AdminPassword123!',
    });
    assert.equal(loginRes.status, 200);

    const setCookies = loginRes.headers['set-cookie'] as unknown as string[];
    const cookies = extractCookieMap(setCookies);
    return {
      user: loginRes.body.data.user,
      accessToken: loginRes.body.data.accessToken as string,
      setCookies,
      cookies,
      cookieHeader: buildCookieHeader(cookies),
      csrfToken: cookies[NITYAAYU_CSRF_COOKIE],
    };
  }

  it('1. serves /admin, /admin/styles.css, and /admin/app.js with strict CSP, no-store headers, and zero localStorage/sessionStorage usage', async () => {
    const htmlRes = await request(app).get('/admin');
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers['content-type'] || '', /text\/html/);
    assert.match(htmlRes.headers['content-security-policy'] || '', /default-src 'self'/);
    assert.match(htmlRes.headers['content-security-policy'] || '', /script-src 'self'/);
    assert.match(htmlRes.headers['content-security-policy'] || '', /frame-ancestors 'none'/);
    assert.equal(htmlRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(htmlRes.headers['x-frame-options'], 'DENY');
    assert.match(htmlRes.headers['cache-control'] || '', /no-store/);
    assert.match(htmlRes.text, /NityaAyu Healthcare — Admin Operations Dashboard/);
    assert.match(htmlRes.text, /FINANCE_ADMIN/);
    assert.match(htmlRes.text, /option value="FINANCE_ADMIN">FINANCE_ADMIN/);
    assert.match(htmlRes.text, /change-password-toggle-btn/);
    assert.match(htmlRes.text, /change-password-form/);
    assert.match(htmlRes.text, /screen-qa-readiness/);
    assert.match(htmlRes.text, /Build &amp; QA Status/);
    assert.match(htmlRes.text, /\/actions/);

    const cssRes = await request(app).get('/admin/styles.css');
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers['content-type'] || '', /text\/css/);

    const jsRes = await request(app).get('/admin/app.js');
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers['content-type'] || '', /application\/javascript/);
    assert.match(jsRes.text, /\/api\/v1\/auth\/change-password/);
    assert.match(jsRes.text, /\/api\/v1\/health\/ready/);
    assert.match(jsRes.text, /loadQaReadiness/);
    // Verify client JS never stores tokens in localStorage or sessionStorage
    assert.equal(/localStorage\.setItem|sessionStorage\.setItem/.test(jsRes.text), false);
    assert.equal(/innerHTML\s*=/.test(jsRes.text), false);
    // Finance-only accounts must not trigger booking, patient or user-directory API requests.
    assert.match(jsRes.text, /if \(caps && caps\.canViewBookings\)[\s\S]*requestEntries\.push\(\['bookings'/);
    assert.match(jsRes.text, /if \(caps && caps\.canViewUsers\)[\s\S]*requestEntries\.push\(\['users'/);
    assert.match(jsRes.text, /Booking and patient details are restricted for this role/);
    // Financial confirmations must use real operator-entered references and backend schema actions.
    assert.match(jsRes.text, /action: 'CONFIRM_DISBURSED'/);
    assert.match(jsRes.text, /disbursementReferenceUtr: actualUtr\.trim\(\)/);
    assert.match(jsRes.text, /decision: 'SETTLE'/);
    assert.match(jsRes.text, /bankReferenceUtr: actualUtr\.trim\(\)/);
    assert.equal(/UTRREF['"]\s*\+\s*Date\.now\(\)|UTRSET['"]\s*\+\s*Date\.now\(\)/.test(jsRes.text), false);
  });

  it('2. issues HttpOnly SameSite=Strict session cookie and CSRF cookie on login and enforces Secure flag in staging/production', async () => {
    const session = await bootstrapAndLoginSuperAdmin();
    assert.ok(Array.isArray(session.setCookies));
    const sessionCookieLine = session.setCookies.find((c) =>
      c.startsWith(`${NITYAAYU_SESSION_COOKIE}=`)
    );
    const csrfCookieLine = session.setCookies.find((c) =>
      c.startsWith(`${NITYAAYU_CSRF_COOKIE}=`)
    );

    assert.ok(sessionCookieLine, 'Session cookie must be set on login');
    assert.ok(csrfCookieLine, 'CSRF cookie must be set on login');
    assert.match(sessionCookieLine, /HttpOnly/);
    assert.match(sessionCookieLine, /SameSite=Strict/);
    assert.match(sessionCookieLine, /Path=\/api\/v1/);
    assert.match(csrfCookieLine, /SameSite=Strict/);
    assert.match(csrfCookieLine, /Path=\//);
    assert.equal(sessionCookieLine.includes('HttpOnly'), true);
    assert.equal(csrfCookieLine.includes('HttpOnly'), false);

    // Verify staging & production unconditionally enforce Secure attribute
    const mockHttpReq = {
      secure: false,
      header: () => undefined,
    } as any;
    assert.equal(shouldUseSecureCookies(mockHttpReq, 'production'), true);
    assert.equal(shouldUseSecureCookies(mockHttpReq, 'staging'), true);
    assert.equal(shouldUseSecureCookies(mockHttpReq, 'test'), false);
  });

  it('3. allows an authenticated admin to change their own password with CSRF protection and rotated session', async () => {
    const session = await bootstrapAndLoginSuperAdmin();
    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', session.cookieHeader)
      .set(CSRF_HEADER_NAME, session.csrfToken)
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .send({
        currentPassword: 'AdminPassword123!',
        newPassword: 'NityaAyuOwner2026!',
      });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.user.role, 'SUPER_ADMIN');
    assert.ok(changed.headers['set-cookie'], 'Password change must rotate session cookies');

    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500001',
      password: 'AdminPassword123!',
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500001',
      password: 'NityaAyuOwner2026!',
    });
    assert.equal(newLogin.status, 200);
  });

  it('4. preserves 100% backward-compatible Authorization: Bearer authentication without requiring cookies or CSRF headers', async () => {
    const session = await bootstrapAndLoginSuperAdmin();

    // Create a user using Bearer token only (no Cookie, no X-CSRF-Token)
    const createRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({
        fullName: 'Android API Created Admin',
        mobile: '9876500002',
        role: 'OPERATIONS_ADMIN',
        password: 'OpsPassword123!',
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.role, 'OPERATIONS_ADMIN');
  });

  it('5. enforces CSRF double-submit and Origin validation on cookie-authenticated state-changing requests', async () => {
    const session = await bootstrapAndLoginSuperAdmin();

    // Safe GET request works with session cookie alone
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', session.cookieHeader);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.role, 'SUPER_ADMIN');

    // State-changing POST with cookie session but MISSING X-CSRF-Token must fail with 403
    const missingCsrfRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', session.cookieHeader)
      .send({
        fullName: 'Missing CSRF User',
        mobile: '9876500003',
        role: 'OPERATIONS_ADMIN',
        password: 'OpsPassword123!',
      });
    assert.equal(missingCsrfRes.status, 403);
    assert.equal(missingCsrfRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // State-changing POST with MISMATCHED X-CSRF-Token must fail with 403
    const wrongCsrfRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', session.cookieHeader)
      .set(CSRF_HEADER_NAME, 'wrong-csrf-token-value-123456')
      .send({
        fullName: 'Wrong CSRF User',
        mobile: '9876500003',
        role: 'OPERATIONS_ADMIN',
        password: 'OpsPassword123!',
      });
    assert.equal(wrongCsrfRes.status, 403);

    // State-changing POST with cross-site Origin header must fail with 403
    const crossOriginRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', session.cookieHeader)
      .set(CSRF_HEADER_NAME, session.csrfToken)
      .set('Host', 'localhost:3000')
      .set('Origin', 'https://evil-attacker.example.com')
      .send({
        fullName: 'Cross Origin User',
        mobile: '9876500003',
        role: 'OPERATIONS_ADMIN',
        password: 'OpsPassword123!',
      });
    assert.equal(crossOriginRes.status, 403);

    // State-changing POST with valid cookie + matching X-CSRF-Token + same-origin succeeds
    const validCsrfRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', session.cookieHeader)
      .set(CSRF_HEADER_NAME, session.csrfToken)
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .send({
        fullName: 'Valid Cookie Admin',
        mobile: '9876500003',
        role: 'OPERATIONS_ADMIN',
        password: 'OpsPassword123!',
      });
    assert.equal(validCsrfRes.status, 201);
  });

  it('6. blocks non-admin roles (PATIENT and STAFF_NURSE) from accessing admin APIs and dashboard capabilities', async () => {
    const adminSession = await bootstrapAndLoginSuperAdmin();

    // Register a patient
    const regPatient = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Patient User',
      mobile: '9876500010',
      password: 'PatientPassword123!',
    });
    assert.equal(regPatient.status, 201);
    const patientCookies = extractCookieMap(regPatient.headers['set-cookie']);

    // Create a staff nurse
    await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        fullName: 'Nurse Kaveri',
        mobile: '9876500011',
        role: 'STAFF_NURSE',
        password: 'NursePassword123!',
      });
    const loginNurse = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500011',
      password: 'NursePassword123!',
    });
    const nurseCookies = extractCookieMap(loginNurse.headers['set-cookie']);

    // Both PATIENT and STAFF_NURSE must receive 403 on admin endpoints
    const patientAdminRes = await request(app)
      .get('/api/v1/admin/users')
      .set('Cookie', buildCookieHeader(patientCookies));
    assert.equal(patientAdminRes.status, 403);

    const nurseAdminRes = await request(app)
      .get('/api/v1/admin/home-care/bookings')
      .set('Cookie', buildCookieHeader(nurseCookies));
    assert.equal(nurseAdminRes.status, 403);

    // Dashboard role capabilities must mark non-admin roles as not allowed
    const patientCaps = getAdminRoleCapabilities(UserRole.PATIENT);
    const nurseCaps = getAdminRoleCapabilities(UserRole.STAFF_NURSE);
    assert.equal(patientCaps.isAllowedAdminConsole, false);
    assert.equal(patientCaps.canViewBookingQueue, false);
    assert.equal(nurseCaps.isAllowedAdminConsole, false);
    assert.equal(nurseCaps.canViewUsers, false);
  });

  it('7. enforces role-based capabilities across SUPER_ADMIN, OPERATIONS_ADMIN, CLINICAL_ADMIN, and SUPPORT_ADMIN', async () => {
    const superSession = await bootstrapAndLoginSuperAdmin();

    // Provision OPERATIONS_ADMIN, CLINICAL_ADMIN, SUPPORT_ADMIN
    const rolesToProvision = [
      { fullName: 'Ops Admin', mobile: '9876500021', role: 'OPERATIONS_ADMIN' },
      { fullName: 'Clinical Admin', mobile: '9876500022', role: 'CLINICAL_ADMIN' },
      { fullName: 'Support Admin', mobile: '9876500023', role: 'SUPPORT_ADMIN' },
    ];

    for (const item of rolesToProvision) {
      const res = await request(app)
        .post('/api/v1/admin/users')
        .set('Cookie', superSession.cookieHeader)
        .set(CSRF_HEADER_NAME, superSession.csrfToken)
        .send({ ...item, password: 'RolePassword123!' });
      assert.equal(res.status, 201);
    }

    const supportLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500023',
      password: 'RolePassword123!',
    });
    const supportCookies = extractCookieMap(supportLogin.headers['set-cookie']);

    // SUPPORT_ADMIN can view bookings, but CANNOT view audit logs (403)
    const supportBookings = await request(app)
      .get('/api/v1/admin/home-care/bookings')
      .set('Cookie', buildCookieHeader(supportCookies));
    assert.equal(supportBookings.status, 200);

    const supportAudit = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', buildCookieHeader(supportCookies));
    assert.equal(supportAudit.status, 403);

    // Verify pure role capability matrix matches backend enforcement
    const superCaps = getAdminRoleCapabilities(UserRole.SUPER_ADMIN);
    const opsCaps = getAdminRoleCapabilities(UserRole.OPERATIONS_ADMIN);
    const clinicalCaps = getAdminRoleCapabilities(UserRole.CLINICAL_ADMIN);
    const supportCaps = getAdminRoleCapabilities(UserRole.SUPPORT_ADMIN);

    assert.equal(superCaps.isAllowedAdminConsole, true);
    assert.equal(superCaps.canCreateUsers, true);
    assert.equal(opsCaps.canCreateUsers, false);
    assert.equal(opsCaps.canDispatchBookings, true);
    assert.equal(clinicalCaps.canDispatchBookings, false);
    assert.equal(clinicalCaps.canViewAuditLogs, true);
    assert.equal(supportCaps.canViewAuditLogs, false);
  });

  it('7. supports full cookie-authenticated booking queue, booking detail, staff matching, and assignment dispatch workflow', async () => {
    const adminSession = await bootstrapAndLoginSuperAdmin();

    // Create a patient and booking
    const regPatient = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Ramesh Meena',
      mobile: '9876500031',
      password: 'PatientPassword123!',
    });
    const patientToken = regPatient.body.data.accessToken as string;

    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

    const createBookingRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceType: 'GDA',
        shiftType: 'MORNING',
        serviceDate: '2027-11-15',
        address: 'Near Bus Stand, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Post-discharge mobility assistance <script>alert(1)</script>',
      });
    assert.equal(createBookingRes.status, 201);
    const bookingId = createBookingRes.body.data.id as string;

    // Create a GDA staff member and register availability
    const createGdaRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        fullName: 'Mohan GDA',
        mobile: '9876500033',
        role: 'GDA',
        password: 'GdaPassword123!',
      });
    assert.equal(createGdaRes.status, 201);
    const gdaStaffId = createGdaRes.body.data.id as string;

    const gdaLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500033',
      password: 'GdaPassword123!',
    });
    const gdaToken = gdaLogin.body.data.accessToken as string;

    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        serviceDate: '2027-11-15',
        shiftType: 'MORNING',
        serviceType: 'GDA',
      });
    assert.equal(availRes.status, 201);
    const availabilityId = availRes.body.data.id as string;

    // 1. Admin lists booking queue with filter via cookie session
    const queueRes = await request(app)
      .get('/api/v1/admin/home-care/bookings?pincode=321611&status=PENDING_ASSIGNMENT&limit=10&offset=0')
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(queueRes.status, 200);
    assert.equal(queueRes.body.data.items.length, 1);
    assert.equal(queueRes.body.data.items[0].id, bookingId);

    // 2. Admin inspects booking detail via cookie session
    const detailRes = await request(app)
      .get(`/api/v1/admin/home-care/bookings/${bookingId}`)
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.patientSummary.fullName, 'Ramesh Meena');

    // 3. Admin queries matching candidates via cookie session
    const matchRes = await request(app)
      .get(`/api/v1/staff/home-care/matching/${bookingId}`)
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(matchRes.status, 200);
    assert.equal(matchRes.body.data.candidates.length, 1);
    assert.equal(matchRes.body.data.candidates[0].userId, gdaStaffId);

    // 4. Admin dispatches assignment via cookie + CSRF session
    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        bookingId,
        staffUserId: gdaStaffId,
        availabilityId,
      });
    assert.equal(assignRes.status, 201);
    assert.equal(assignRes.body.data.staffUserId, gdaStaffId);
  });

  it('8. enforces user status update audit reason, prevents self-deactivation, and records audit logs', async () => {
    const adminSession = await bootstrapAndLoginSuperAdmin();

    const createStaff = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        fullName: 'Deepak Nurse',
        mobile: '9876500041',
        role: 'STAFF_NURSE',
        password: 'StaffPassword123!',
      });
    const staffId = createStaff.body.data.id as string;

    // Self-deactivation must fail with 409 CONFLICT
    const selfDeactivate = await request(app)
      .patch(`/api/v1/admin/users/${adminSession.user.id}/status`)
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        isActive: false,
        reason: 'Attempting to deactivate own account',
      });
    assert.equal(selfDeactivate.status, 409);

    // Deactivating staff user with valid reason succeeds and writes audit log
    const statusRes = await request(app)
      .patch(`/api/v1/admin/users/${staffId}/status`)
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken)
      .send({
        isActive: false,
        reason: 'Leave of absence approved by clinical supervisor',
      });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.isActive, false);

    // Verify audit log query returns the status update record
    const auditRes = await request(app)
      .get(`/api/v1/admin/audit-logs?resourceType=User&resourceId=${staffId}`)
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.data.items.length >= 1);
    const statusAuditItem = auditRes.body.data.items.find(
      (i: any) => i.details && i.details.reason === 'Leave of absence approved by clinical supervisor'
    );
    assert.ok(statusAuditItem, 'Audit log must record the status change reason');
  });

  it('9. clears session/CSRF cookies on logout and revokes JWT jti against cookie replay', async () => {
    const adminSession = await bootstrapAndLoginSuperAdmin();

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', adminSession.cookieHeader)
      .set(CSRF_HEADER_NAME, adminSession.csrfToken);
    assert.equal(logoutRes.status, 200);

    const logoutSetCookies = logoutRes.headers['set-cookie'] as unknown as string[];
    assert.ok(
      logoutSetCookies.some(
        (c) => c.startsWith(`${NITYAAYU_SESSION_COOKIE}=;`) && c.includes('Max-Age=0')
      ),
      'Session cookie must be cleared with Max-Age=0'
    );
    assert.ok(
      logoutSetCookies.some(
        (c) => c.startsWith(`${NITYAAYU_CSRF_COOKIE}=;`) && c.includes('Max-Age=0')
      ),
      'CSRF cookie must be cleared with Max-Age=0'
    );

    // Replaying the old cookie after logout must fail with 401 INVALID_TOKEN
    const replayRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', adminSession.cookieHeader);
    assert.equal(replayRes.status, 401);
    assert.equal(replayRes.body.error.code, 'INVALID_TOKEN');
  });

  it('10. validates dashboard pure helpers for XSS escaping, pagination bounds, filter validation, and HTTP state mapping', () => {
    const untrusted = `<img src=x onerror="alert('xss')"> & 'quotes'`;
    const escaped = escapeHtmlText(untrusted);
    assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt; &amp; &#39;quotes&#39;');
    assert.equal(escaped.includes('<'), false);

    assert.equal(
      extractCsrfTokenFromCookieString('foo=bar; nityaayu_csrf=token_abc_123; theme=light'),
      'token_abc_123'
    );

    const pageState = computePaginationState(20, 20, 45);
    assert.equal(pageState.hasPrevious, true);
    assert.equal(pageState.hasNext, true);
    assert.equal(pageState.currentPage, 2);
    assert.equal(pageState.totalPages, 3);
    assert.equal(pageState.previousOffset, 0);
    assert.equal(pageState.nextOffset, 40);

    assert.equal(validateBookingFilterInput({ pincode: '321611', serviceDate: '2026-11-15' }).valid, true);
    assert.equal(validateBookingFilterInput({ pincode: '123' }).valid, false);
    assert.equal(validateStatusReasonInput('Valid reason').valid, true);
    assert.equal(validateStatusReasonInput('ab').valid, false);

    assert.equal(mapHttpStatusToViewStatus(401), 'UNAUTHORIZED');
    assert.equal(mapHttpStatusToViewStatus(403), 'FORBIDDEN');
    assert.equal(mapHttpStatusToViewStatus(409), 'CONFLICT');
    assert.equal(mapHttpStatusToViewStatus(422), 'VALIDATION_ERROR');
    assert.equal(mapHttpStatusToViewStatus(503), 'SERVER_ERROR');
  });
});
