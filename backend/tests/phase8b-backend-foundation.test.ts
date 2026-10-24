import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { authRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import { auditService } from '../src/common/services/audit.service.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Phase 8B: Real Backend Foundation (Injectable Test Adapter Suite)', () => {
  const app = createApp();

  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    authRateLimiter.resetForTests();
    auditService.clearTestStore();
    delete process.env.SMS_OTP_PROVIDER;
  });

  // ==========================================================================
  // 1. SECURE AUTHENTICATION (scrypt, timingSafeEqual, JWT, Logout, Rate Limit)
  // ==========================================================================

  test('Auth 1: Registration hashes password with crypto.scrypt, creates Patient profile, and never returns password hashes', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        mobile: '9123456780',
        password: 'SecurePassword123',
        fullName: 'Kiran Deshmukh',
        role: UserRole.PATIENT,
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.user.mobile, '9123456780');
    assert.strictEqual(res.body.data.user.role, UserRole.PATIENT);
    assert.strictEqual(res.body.data.user.fullName, 'Kiran Deshmukh');
    assert.ok(res.body.data.accessToken);
    assert.strictEqual(res.body.data.user.passwordHash, undefined);
    assert.strictEqual(res.body.data.user.passwordSalt, undefined);
    assert.strictEqual(res.body.data.user.password, undefined);

    // Verify stored user in repository has non-plaintext scrypt hash & unique salt
    const dbUser = await prisma.user.findUnique({ where: { mobile: '9123456780' } });
    assert.ok(dbUser);
    assert.notStrictEqual(dbUser.passwordHash, 'SecurePassword123');
    assert.strictEqual(dbUser.passwordHash.length, 128); // 64 bytes hex = 128 chars
    assert.strictEqual(dbUser.passwordSalt.length, 32); // 16 bytes hex = 32 chars

    // Verify patient profile was created in transaction
    const dbPatient = await prisma.patient.findUnique({ where: { userId: dbUser.id } });
    assert.ok(dbPatient);
    assert.match(dbPatient.patientId, /^NA-P-[2-9A-HJ-NP-Z]{8}$/);
  });

  test('Auth 2: Duplicate mobile registration returns 409 CONFLICT and blocks self-registration of admin roles', async () => {
    await request(app).post('/api/v1/auth/register').send({
      mobile: '9123456781',
      password: 'SecurePassword123',
      fullName: 'First User',
    });

    const dupRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9123456781',
      password: 'AnotherPassword123',
      fullName: 'Second User',
    });
    assert.strictEqual(dupRes.status, 409);
    assert.strictEqual(dupRes.body.error.code, 'CONFLICT');

    // Attempt to self-register as SUPER_ADMIN must fail with 403
    const adminAttempt = await request(app).post('/api/v1/auth/register').send({
      mobile: '9123456782',
      password: 'AdminPassword123',
      fullName: 'Unauthorized Admin',
      role: UserRole.SUPER_ADMIN,
    });
    assert.strictEqual(adminAttempt.status, 403);
    assert.strictEqual(adminAttempt.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('Auth 3: Password login succeeds with correct password and rejects wrong password with 401', async () => {
    await request(app).post('/api/v1/auth/register').send({
      mobile: '9123456783',
      password: 'CorrectPassword99',
      fullName: 'Meera Nair',
    });

    // Wrong password attempt
    const wrongRes = await request(app).post('/api/v1/auth/login').send({
      mobile: '9123456783',
      password: 'WrongPassword00',
    });
    assert.strictEqual(wrongRes.status, 401);
    assert.strictEqual(wrongRes.body.error.code, 'UNAUTHORIZED');

    // Correct password attempt
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      mobile: '9123456783',
      password: 'CorrectPassword99',
    });
    assert.strictEqual(loginRes.status, 200);
    assert.strictEqual(loginRes.body.success, true);
    assert.ok(loginRes.body.data.accessToken);
    assert.strictEqual(loginRes.body.data.user.passwordHash, undefined);
    assert.ok(loginRes.body.data.user.lastLoginAt);
  });

  test('Auth 4: Session /me returns sanitized user and /logout revokes JWT jti immediately', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9123456784',
      password: 'SessionPassword123',
      fullName: 'Vikram Singh',
    });
    const token = regRes.body.data.accessToken;

    // GET /api/v1/auth/me works before logout
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(meRes.body.data.mobile, '9123456784');
    assert.strictEqual(meRes.body.data.passwordHash, undefined);

    // POST /api/v1/auth/logout revokes token jti
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    assert.strictEqual(logoutRes.status, 200);
    assert.strictEqual(logoutRes.body.data.loggedOut, true);

    // Reusing the revoked token must fail with 401 INVALID_TOKEN
    const afterLogoutRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    assert.strictEqual(afterLogoutRes.status, 401);
    assert.strictEqual(afterLogoutRes.body.error.code, 'INVALID_TOKEN');
    assert.ok(afterLogoutRes.body.error.message.includes('revoked'));
  });

  test('Auth 5: Rate limiting boundary blocks excessive authentication attempts with 429', async () => {
    authRateLimiter.configureForTests({ windowMs: 60000, maxAttempts: 3 });

    for (let i = 0; i < 3; i++) {
      const attempt = await request(app).post('/api/v1/auth/login').send({
        mobile: '9123456785',
        password: 'WrongPassword123',
      });
      assert.strictEqual(attempt.status, 401);
    }

    const blocked = await request(app).post('/api/v1/auth/login').send({
      mobile: '9123456785',
      password: 'WrongPassword123',
    });
    assert.strictEqual(blocked.status, 429);
    assert.strictEqual(blocked.body.error.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(blocked.headers['retry-after']);
  });

  // ==========================================================================
  // 2. PATIENT ISOLATION, CONSENT PERSISTENCE & BOOKING LIFECYCLE
  // ==========================================================================

  test('Isolation & Consent: Patient B cannot read or cancel Patient A bookings, and patient consent is persisted & audited', async () => {
    const patARes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9222233331',
      password: 'PatientAPassword1',
      fullName: 'Patient Alpha',
    });
    const patBRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9222233332',
      password: 'PatientBPassword1',
      fullName: 'Patient Beta',
    });

    const tokenA = patARes.body.data.accessToken;
    const tokenB = patBRes.body.data.accessToken;

    // Patient A grants HOME_CARE_CLINICAL_DELIVERY consent
    const consentRes = await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.1',
      });
    assert.strictEqual(consentRes.status, 200);
    assert.strictEqual(consentRes.body.data.isGranted, true);

    const listConsentsA = await request(app)
      .get('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${tokenA}`);
    assert.strictEqual(listConsentsA.status, 200);
    assert.strictEqual(listConsentsA.body.data.length, 1);

    // Patient B sees 0 consents
    const listConsentsB = await request(app)
      .get('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${tokenB}`);
    assert.strictEqual(listConsentsB.body.data.length, 0);

    // Patient A creates a home-care booking
    const createBookingRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-05-12',
        address: '12 Residency Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560025',
      });
    assert.strictEqual(createBookingRes.status, 201);
    const bookingId = createBookingRes.body.data.id;

    // Patient B attempts to read Patient A's booking -> 403 Forbidden
    const crossReadRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    assert.strictEqual(crossReadRes.status, 403);
    assert.strictEqual(crossReadRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // Patient B attempts to cancel Patient A's booking -> 403 Forbidden
    const crossCancelRes = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ reason: 'Unauthorized cancellation attempt' });
    assert.strictEqual(crossCancelRes.status, 403);

    // Patient A can list and cancel their own booking
    const listA = await request(app)
      .get('/api/v1/patient/home-care/bookings?limit=10&offset=0')
      .set('Authorization', `Bearer ${tokenA}`);
    assert.strictEqual(listA.status, 200);
    assert.strictEqual(listA.body.data.items.length, 1);
    assert.strictEqual(listA.body.data.pagination.total, 1);

    const cancelA = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'Patient schedule changed' });
    assert.strictEqual(cancelA.status, 200);
    assert.strictEqual(cancelA.body.data.status, 'CANCELLED');
  });

  // ==========================================================================
  // 3. ASSIGNMENT, ATTENDANCE STATE TRANSITIONS & OTP PROVIDER SECURITY
  // ==========================================================================

  test('State Transitions & OTP Security: Full booking -> availability -> assignment -> attendance flow and unconfigured SMS provider guard', async () => {
    const patRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9333344441',
      password: 'PatientPassword1',
      fullName: 'Ramesh Iyer',
    });
    const nurseARes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9333344442',
      password: 'NurseAPassword1',
      fullName: 'NurseKavita',
      role: UserRole.STAFF_NURSE,
    });
    const nurseBRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9333344443',
      password: 'NurseBPassword1',
      fullName: 'NurseSunita',
      role: UserRole.STAFF_NURSE,
    });

    const opsAdmin = testPrismaAdapter.seedTestUser({
      id: 'ops-admin-1',
      mobile: '9333344449',
      role: UserRole.OPERATIONS_ADMIN,
      fullName: 'Ops Admin',
    });
    const opsToken = cryptoUtil.signAccessToken({
      userId: opsAdmin.id,
      mobile: opsAdmin.mobile,
      role: UserRole.OPERATIONS_ADMIN,
    });

    const patToken = patRes.body.data.accessToken;
    const nurseAToken = nurseARes.body.data.accessToken;
    const nurseBToken = nurseBRes.body.data.accessToken;
    const nurseAId = nurseARes.body.data.user.id;

    // 1. Create booking
    const bookingRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-06-15',
        address: '45 Civil Lines',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302006',
      });
    const bookingId = bookingRes.body.data.id;

    // 2. Nurse A registers availability (duplicate slot rejected with 409)
    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-06-15',
      });
    assert.strictEqual(availRes.status, 201);
    const availabilityId = availRes.body.data.id;

    const dupAvailRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-06-15',
      });
    assert.strictEqual(dupAvailRes.status, 409);

    // 3. Ops Admin creates assignment for Nurse A
    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        bookingId,
        staffUserId: nurseAId,
        availabilityId,
      });
    assert.strictEqual(assignRes.status, 201);
    const assignmentId = assignRes.body.data.id;

    // 4. Nurse B cannot accept Nurse A's assignment (403 Forbidden)
    const crossAccept = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({});
    assert.strictEqual(crossAccept.status, 403);

    // 5. Nurse A accepts assignment -> updates booking & availability to ASSIGNED
    const acceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});
    assert.strictEqual(acceptRes.status, 200);
    assert.strictEqual(acceptRes.body.data.status, 'ACCEPTED');

    // Accepting again or rejecting after accepting fails with 409 CONFLICT
    const rejectAfterAccept = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/reject`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ rejectionReason: 'Changed mind' });
    assert.strictEqual(rejectAfterAccept.status, 409);

    // 6. Verify SMS_OTP_PROVIDER=DISABLED blocks live OTP requests with 503 SERVICE_UNAVAILABLE
    process.env.SMS_OTP_PROVIDER = 'DISABLED';
    const disabledOtpRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(disabledOtpRes.status, 503);
    assert.strictEqual(disabledOtpRes.body.error.code, 'SERVICE_UNAVAILABLE');

    // Re-enable test harness for OTP flow verification
    delete process.env.SMS_OTP_PROVIDER;
    const startOtpRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(startOtpRes.status, 200);
    const startOtp = startOtpRes.body.data.testOtp;

    // Verify raw OTP is NOT stored in database (only HMAC-SHA256 hash)
    const dbAttendance = await prisma.homeCareAttendance.findUnique({ where: { assignmentId } });
    assert.ok(dbAttendance);
    assert.ok(dbAttendance.startOtpHash);
    assert.notStrictEqual(dbAttendance.startOtpHash, startOtp);

    // Verify Start OTP transitions attendance, assignment, and booking to IN_PROGRESS
    const verifyStartRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: startOtp });
    assert.strictEqual(verifyStartRes.status, 200);
    assert.strictEqual(verifyStartRes.body.data.status, 'IN_PROGRESS');

    const bookingInProgress = await prisma.homeCareBooking.findUnique({ where: { id: bookingId } });
    assert.strictEqual(bookingInProgress?.status, 'IN_PROGRESS');
  });

  test('Security & Integrity: Production adapter injection guard, AuditLog secret sanitization, and bounded pagination', async () => {
    // 1. Verify production environment blocks test adapter injection
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      assert.throws(() => {
        injectTestDatabaseAdapter(testPrismaAdapter);
      }, /Cannot inject test database adapter in production environment/);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }

    // 2. Verify AuditService strips password, token, and otp keys before persisting to AuditLog
    await auditService.record({
      actorId: 'test-actor-1',
      action: 'USER_LOGIN_SUCCESS',
      resourceType: 'User',
      resourceId: 'test-actor-1',
      details: {
        role: 'PATIENT',
        password: 'LeakedPlaintextPassword!',
        passwordHash: 'leaked_hash_value',
        accessToken: 'leaked_jwt_token',
        otp: '123456',
      },
    });

    const auditLogs = await prisma.auditLog.findMany({
      where: { actorId: 'test-actor-1' },
    });
    assert.strictEqual(auditLogs.length, 1);
    const detailsObj = JSON.parse(auditLogs[0].detailsJson || '{}');
    assert.strictEqual(detailsObj.role, 'PATIENT');
    assert.strictEqual(detailsObj.password, undefined);
    assert.strictEqual(detailsObj.passwordHash, undefined);
    assert.strictEqual(detailsObj.accessToken, undefined);
    assert.strictEqual(detailsObj.otp, undefined);

    // 3. Verify bounded pagination caps limit at 50 even when ?limit=5000 is requested
    const patRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9444455551',
      password: 'PaginatePassword1',
      fullName: 'Pagination Patient',
    });
    const listRes = await request(app)
      .get('/api/v1/patient/home-care/bookings?limit=5000&offset=-10')
      .set('Authorization', `Bearer ${patRes.body.data.accessToken}`);
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.body.data.pagination.limit, 50);
    assert.strictEqual(listRes.body.data.pagination.offset, 0);
  });
});
