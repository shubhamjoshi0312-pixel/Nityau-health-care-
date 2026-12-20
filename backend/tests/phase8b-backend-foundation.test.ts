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

  test('Auth 2: Duplicate mobile registration returns 409 and blocks self-registration of admin and provider roles', async () => {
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

    // Provider and staff accounts must be provisioned by the AYUVDWAR SUPER_ADMIN.
    const providerRoles = [
      UserRole.DOCTOR,
      UserRole.LAB,
      UserRole.STAFF_NURSE,
      UserRole.CRITICAL_CARE_NURSE,
      UserRole.ICU_NURSE,
      UserRole.GDA,
      UserRole.PHYSIOTHERAPIST,
      UserRole.PHLEBOTOMIST,
      UserRole.PHARMACY,
      UserRole.DELIVERY,
      UserRole.HOSPITAL,
    ];
    for (const [index, providerRole] of providerRoles.entries()) {
      const providerAttempt = await request(app).post('/api/v1/auth/register').send({
        mobile: String(9123456790 + index),
        password: 'ProviderPassword123',
        fullName: `Unprovisioned ${providerRole}`,
        role: providerRole,
      });
      assert.strictEqual(providerAttempt.status, 403, `Expected ${providerRole} self-registration to be blocked`);
      assert.strictEqual(providerAttempt.body.error.code, 'INSUFFICIENT_PERMISSIONS');
    }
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
    const nurseA = testPrismaAdapter.seedTestUser({
      id: 'phase8b-staff-nurse-a',
      mobile: '9333344442',
      role: UserRole.STAFF_NURSE,
      fullName: 'NurseKavita',
    });
    const nurseB = testPrismaAdapter.seedTestUser({
      id: 'phase8b-staff-nurse-b',
      mobile: '9333344443',
      role: UserRole.STAFF_NURSE,
      fullName: 'NurseSunita',
    });

    for (const nurse of [nurseA, nurseB]) {
      testPrismaAdapter.seedNursingStaffProfile({
        id: `profile-${nurse.id}`,
        userId: nurse.id,
        gender: 'FEMALE',
        qualification: 'GNM',
        registrationAuthority: 'Rajasthan Nursing Council',
        registrationNumberHash: `hash-${nurse.id}`,
        registrationNumberMasked: '****1234',
        registrationExpiryDate: new Date('2036-01-01T00:00:00.000Z'),
        governmentIdStatus: 'VERIFIED',
        governmentIdReference: `gov-id-${nurse.id}`,
        policeVerificationStatus: 'VERIFIED',
        policeVerificationReference: `police-${nurse.id}`,
        verificationStatus: 'VERIFIED',
      });
    }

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
    const nurseAToken = cryptoUtil.signAccessToken({
      userId: nurseA.id,
      mobile: nurseA.mobile,
      role: UserRole.STAFF_NURSE,
    });
    const nurseBToken = cryptoUtil.signAccessToken({
      userId: nurseB.id,
      mobile: nurseB.mobile,
      role: UserRole.STAFF_NURSE,
    });
    const nurseAId = nurseA.id;

    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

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

    // 6. Legacy SMS configuration must not gate in-app OTP verification.
    // Even when SMS is explicitly disabled, the test adapter can issue its test OTP.
    process.env.SMS_OTP_PROVIDER = 'DISABLED';
    const disabledOtpRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(disabledOtpRes.status, 200);
    assert.strictEqual(disabledOtpRes.body.data.otpProviderStatus, 'TEST_HARNESS');
    assert.ok(disabledOtpRes.body.data.testOtp);

    // Legacy SMS provider configuration is deliberately ignored.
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

  test('FIND-CP4-004: IST (+05:30) shift windows across HomeCareService & StaffAvailabilityService, midnight-crossing NIGHT shift (leap year/month-end/year-end), invalid/past date rejection (422), and duplicate active booking protection (409 DUPLICATE_BOOKING)', async () => {
    const patRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9888877771',
      password: 'IstBookingPassword1',
      fullName: 'IST Booking Patient A',
    });
    assert.strictEqual(patRes.status, 201);
    const patToken = patRes.body.data.accessToken as string;

    const patBRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9888877772',
      password: 'IstBookingPassword2',
      fullName: 'IST Booking Patient B',
    });
    assert.strictEqual(patBRes.status, 201);
    const patBToken = patBRes.body.data.accessToken as string;

    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patBToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

    const nurse = testPrismaAdapter.seedTestUser({
      id: 'phase8b-ist-staff-nurse',
      mobile: '9888877773',
      role: UserRole.STAFF_NURSE,
      fullName: 'IST Staff Nurse',
    });
    const nurseToken = cryptoUtil.signAccessToken({
      userId: nurse.id,
      mobile: nurse.mobile,
      role: UserRole.STAFF_NURSE,
    });

    // 5. Invalid calendar dates (2027-02-31, non-leap 2026-02-29, 2026-13-01, 2026-00-10) -> HTTP 422 VALIDATION_ERROR in both HomeCareService and StaffAvailabilityService
    for (const invalidDate of ['2027-02-31', '2026-02-29', '2026-13-01', '2026-00-10']) {
      const invalidBookingRes = await request(app)
        .post('/api/v1/patient/home-care/bookings')
        .set('Authorization', `Bearer ${patToken}`)
        .send({
          serviceType: 'STAFF_NURSE',
          shiftType: 'MORNING',
          serviceDate: invalidDate,
          address: '10 MI Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
        });
      assert.strictEqual(invalidBookingRes.status, 422, `Expected 422 in HomeCareService for invalid date ${invalidDate}`);
      assert.strictEqual(invalidBookingRes.body.error.code, 'VALIDATION_ERROR');

      const invalidAvailRes = await request(app)
        .post('/api/v1/staff/home-care/availability')
        .set('Authorization', `Bearer ${nurseToken}`)
        .send({
          serviceType: 'STAFF_NURSE',
          serviceDate: invalidDate,
          shiftType: 'MORNING',
        });
      assert.strictEqual(invalidAvailRes.status, 422, `Expected 422 in StaffAvailabilityService for invalid date ${invalidDate}`);
      assert.strictEqual(invalidAvailRes.body.error.code, 'VALIDATION_ERROR');
    }

    // 6. Past date in Asia/Kolkata -> HTTP 422 VALIDATION_ERROR in both HomeCareService and StaffAvailabilityService
    const pastDateRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2020-01-15',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(pastDateRes.status, 422);
    assert.strictEqual(pastDateRes.body.error.code, 'VALIDATION_ERROR');

    const pastAvailRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        serviceDate: '2020-01-15',
        shiftType: 'MORNING',
      });
    assert.strictEqual(pastAvailRes.status, 422);
    assert.strictEqual(pastAvailRes.body.error.code, 'VALIDATION_ERROR');

    // 1, 2, 3, 4. Verify IST (+05:30) timestamps and exact equality between HomeCareService & StaffAvailabilityService for MORNING, AFTERNOON, and NIGHT
    const morningRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-10-20',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(morningRes.status, 201);
    assert.strictEqual(morningRes.body.data.startDateTime, '2027-10-20T02:30:00.000Z');
    assert.strictEqual(morningRes.body.data.endDateTime, '2027-10-20T08:30:00.000Z');

    const morningAvailRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        serviceDate: '2027-10-20',
        shiftType: 'MORNING',
      });
    assert.strictEqual(morningAvailRes.status, 201);
    assert.strictEqual(morningAvailRes.body.data.startDateTime, morningRes.body.data.startDateTime);
    assert.strictEqual(morningAvailRes.body.data.endDateTime, morningRes.body.data.endDateTime);

    const afternoonRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'GDA',
        shiftType: 'AFTERNOON',
        serviceDate: '2027-10-20',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(afternoonRes.status, 201);
    assert.strictEqual(afternoonRes.body.data.startDateTime, '2027-10-20T08:30:00.000Z');
    assert.strictEqual(afternoonRes.body.data.endDateTime, '2027-10-20T14:30:00.000Z');

    const afternoonAvailRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        serviceDate: '2027-10-20',
        shiftType: 'AFTERNOON',
      });
    assert.strictEqual(afternoonAvailRes.status, 201);
    assert.strictEqual(afternoonAvailRes.body.data.startDateTime, afternoonRes.body.data.startDateTime);
    assert.strictEqual(afternoonAvailRes.body.data.endDateTime, afternoonRes.body.data.endDateTime);

    const nightMissingFamilyRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'CRITICAL_CARE_NURSE',
        shiftType: 'NIGHT',
        serviceDate: '2027-10-20',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(nightMissingFamilyRes.status, 422);

    const nightRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'CRITICAL_CARE_NURSE',
        shiftType: 'NIGHT',
        familyMemberPresentAtNight: true,
        genderPreference: 'FEMALE',
        serviceDate: '2027-10-20',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(nightRes.status, 201);
    assert.strictEqual(nightRes.body.data.genderPreference, 'FEMALE');
    assert.strictEqual(nightRes.body.data.familyMemberPresentAtNight, true);
    assert.strictEqual(nightRes.body.data.startDateTime, '2027-10-20T14:30:00.000Z');
    assert.strictEqual(nightRes.body.data.endDateTime, '2027-10-21T02:30:00.000Z');
    assert.strictEqual(nightRes.body.data.shiftDisplay.durationHours, 12);

    const nightAvailRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        serviceDate: '2027-10-20',
        shiftType: 'NIGHT',
      });
    assert.strictEqual(nightAvailRes.status, 201);
    assert.strictEqual(nightAvailRes.body.data.startDateTime, nightRes.body.data.startDateTime);
    assert.strictEqual(nightAvailRes.body.data.endDateTime, nightRes.body.data.endDateTime);

    // 4b. NIGHT shift boundary dates: leap year (2028-02-28 -> 2028-02-29), month-end (2027-01-31 -> 2027-02-01), year-end (2027-12-31 -> 2028-01-01)
    for (const [dateStr, expectedStartUtc, expectedEndUtc] of [
      ['2028-02-28', '2028-02-28T14:30:00.000Z', '2028-02-29T02:30:00.000Z'],
      ['2028-02-29', '2028-02-29T14:30:00.000Z', '2028-03-01T02:30:00.000Z'],
      ['2027-01-31', '2027-01-31T14:30:00.000Z', '2027-02-01T02:30:00.000Z'],
      ['2027-12-31', '2027-12-31T14:30:00.000Z', '2028-01-01T02:30:00.000Z'],
    ]) {
      const boundaryBooking = await request(app)
        .post('/api/v1/patient/home-care/bookings')
        .set('Authorization', `Bearer ${patToken}`)
        .send({
          serviceType: 'STAFF_NURSE',
          shiftType: 'NIGHT',
          familyMemberPresentAtNight: true,
          serviceDate: dateStr,
          address: '10 MI Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
        });
      assert.strictEqual(boundaryBooking.status, 201, `Boundary NIGHT booking for ${dateStr} must succeed`);
      assert.strictEqual(boundaryBooking.body.data.startDateTime, expectedStartUtc);
      assert.strictEqual(boundaryBooking.body.data.endDateTime, expectedEndUtc);

      const boundaryAvail = await request(app)
        .post('/api/v1/staff/home-care/availability')
        .set('Authorization', `Bearer ${nurseToken}`)
        .send({
          serviceType: 'STAFF_NURSE',
          serviceDate: dateStr,
          shiftType: 'NIGHT',
        });
      assert.strictEqual(boundaryAvail.status, 201);
      assert.strictEqual(boundaryAvail.body.data.startDateTime, expectedStartUtc);
      assert.strictEqual(boundaryAvail.body.data.endDateTime, expectedEndUtc);
    }

    // 7. Sequential and concurrent duplicate active booking for same (patientUserId, serviceDate, shiftType, serviceType) -> HTTP 409 DUPLICATE_BOOKING
    const dupSequentialRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-10-20',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(dupSequentialRes.status, 409);
    assert.strictEqual(dupSequentialRes.body.error.code, 'DUPLICATE_BOOKING');

    // 10. Different patient (Patient B) booking the exact same date + shift + serviceType succeeds (201)
    const diffPatientRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patBToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-10-20',
        address: '20 Tonk Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(diffPatientRes.status, 201, 'Different patient on same date/shift/serviceType must succeed');

    // Concurrent duplicate booking requests for Patient A -> exactly one 201 Created and one 409 DUPLICATE_BOOKING
    const [conc1, conc2] = await Promise.all([
      request(app)
        .post('/api/v1/patient/home-care/bookings')
        .set('Authorization', `Bearer ${patToken}`)
        .send({
          serviceType: 'STAFF_NURSE',
          shiftType: 'MORNING',
          serviceDate: '2027-10-25',
          address: '10 MI Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
        }),
      request(app)
        .post('/api/v1/patient/home-care/bookings')
        .set('Authorization', `Bearer ${patToken}`)
        .send({
          serviceType: 'STAFF_NURSE',
          shiftType: 'MORNING',
          serviceDate: '2027-10-25',
          address: '10 MI Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
        }),
    ]);
    const statuses = [conc1.status, conc2.status].sort();
    assert.deepStrictEqual(statuses, [201, 409]);
    const conflictRes = conc1.status === 409 ? conc1 : conc2;
    assert.strictEqual(conflictRes.body.error.code, 'DUPLICATE_BOOKING');

    // 8. Cancelling the active booking allows the patient to re-book the same slot (201)
    const createdBookingId = (conc1.status === 201 ? conc1 : conc2).body.data.id as string;
    const cancelRes = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${createdBookingId}/cancel`)
      .set('Authorization', `Bearer ${patToken}`)
      .send({ reason: 'Rescheduling slot' });
    assert.strictEqual(cancelRes.status, 200);

    const rebookAfterCancel = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-10-25',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(rebookAfterCancel.status, 201);

    // 9. COMPLETED booking allows the patient to re-book the same slot (201)
    const completedSlotBookingId = rebookAfterCancel.body.data.id as string;
    await prisma.homeCareBooking.update({
      where: { id: completedSlotBookingId },
      data: { status: 'COMPLETED' },
    });

    const rebookAfterCompleted = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-10-25',
        address: '10 MI Road',
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      });
    assert.strictEqual(rebookAfterCompleted.status, 201, 'Rebooking after COMPLETED status must succeed');
  });
});
