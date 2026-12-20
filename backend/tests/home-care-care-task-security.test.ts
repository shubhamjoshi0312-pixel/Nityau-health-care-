import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { authRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Step 3.6.2: Home Care Care Task Security Hardening Regression Suite (Test Adapter)', () => {
  const app = createApp();

  const nurseToken = cryptoUtil.signAccessToken({
    userId: 'nurse-uuid-1111',
    mobile: '9811122233',
    role: UserRole.STAFF_NURSE,
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-5555',
    mobile: '9822233344',
    role: UserRole.PATIENT,
  });

  const opsAdminToken = cryptoUtil.signAccessToken({
    userId: 'admin-uuid-9999',
    mobile: '9899988877',
    role: UserRole.OPERATIONS_ADMIN,
  });

  const clinicalAdminToken = cryptoUtil.signAccessToken({
    userId: 'clinical-admin-uuid-8888',
    mobile: '9877766655',
    role: UserRole.CLINICAL_ADMIN,
  });

  const testDate = '2027-04-10';

  beforeEach(async () => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    authRateLimiter.resetForTests();
    testPrismaAdapter.seedTestUser({
      id: 'nurse-uuid-1111',
      mobile: '9811122233',
      role: UserRole.STAFF_NURSE,
    });
    testPrismaAdapter.seedTestUser({
      id: 'patient-uuid-5555',
      mobile: '9822233344',
      role: UserRole.PATIENT,
    });
    testPrismaAdapter.seedTestUser({
      id: 'admin-uuid-9999',
      mobile: '9899988877',
      role: UserRole.OPERATIONS_ADMIN,
    });
    testPrismaAdapter.seedTestUser({
      id: 'clinical-admin-uuid-8888',
      mobile: '9877766655',
      role: UserRole.CLINICAL_ADMIN,
    });
    await testPrismaAdapter.nursingStaffProfile.create({
      data: {
        userId: 'nurse-uuid-1111',
        gender: 'FEMALE',
        qualification: 'GNM',
        registrationAuthority: 'Rajasthan Nursing Council',
        registrationNumberHash: 'test-registration-hash-nurse-1111',
        registrationNumberMasked: '****1111',
        governmentIdStatus: 'VERIFIED',
        governmentIdReference: 'test-gov-id-ref-nurse-1111',
        policeVerificationStatus: 'VERIFIED',
        policeVerificationReference: 'test-police-check-ref-nurse-1111',
        verificationStatus: 'VERIFIED',
        reviewedByAdminUserId: 'admin-uuid-9999',
        reviewedAt: new Date(),
        registrationExpiryDate: new Date('2030-12-31T00:00:00.000Z'),
      },
    });
  });

  /**
   * Helper: Accepted booking and assignment without starting attendance
   */
  async function setupAcceptedAssignmentOnly(profileOverrides: Record<string, unknown> = {}) {
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

    const bookingRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
        address: '101 Lotus Towers, Indirapuram',
        city: 'Ghaziabad',
        state: 'Uttar Pradesh',
        pincode: '201014',
      });
    const bookingId = bookingRes.body.data.id;

    if (Object.keys(profileOverrides).length > 0) {
      await testPrismaAdapter.nursingStaffProfile.upsert({
        where: { userId: 'nurse-uuid-1111' },
        create: {
          userId: 'nurse-uuid-1111',
          gender: 'FEMALE',
          qualification: 'GNM',
          registrationAuthority: 'Rajasthan Nursing Council',
          registrationNumberHash: 'test-registration-hash-nurse-1111',
          registrationNumberMasked: '****1111',
          governmentIdStatus: 'VERIFIED',
          governmentIdReference: 'test-gov-id-ref-nurse-1111',
          policeVerificationStatus: 'VERIFIED',
          policeVerificationReference: 'test-police-check-ref-nurse-1111',
          verificationStatus: 'VERIFIED',
          registrationExpiryDate: new Date('2030-12-31T00:00:00.000Z'),
        },
        update: profileOverrides,
      });
    }

    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });
    const availabilityId = availRes.body.data.id;

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
        availabilityId,
      });
    if (assignRes.status !== 201) {
      return { bookingId, assignmentId: null, assignmentResponse: assignRes };
    }
    const assignmentId = assignRes.body.data.id;

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({});

    return { bookingId, assignmentId, assignmentResponse: assignRes };
  }

  /**
   * Helper: Accepted booking, assignment, and verified start OTP (attendance.status === IN_PROGRESS)
   */
  async function setupActiveShiftAssignment() {
    const { bookingId, assignmentId } = await setupAcceptedAssignmentOnly();

    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseToken}`);
    const validOtp = startReq.body.data.testOtp;

    const verifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: validOtp });
    assert.strictEqual(verifyRes.body.data.status, 'IN_PROGRESS');

    return { bookingId, assignmentId };
  }

  // ==========================================================================
  test('Nursing safety: assignment rejects a nurse whose clinical verification is pending', async () => {
    const result = await setupAcceptedAssignmentOnly({
      verificationStatus: 'PENDING_REVIEW',
    });

    assert.strictEqual(result.assignmentResponse.status, 409);
    assert.strictEqual(result.assignmentResponse.body.success, false);
    assert.strictEqual(result.assignmentResponse.body.error.code, 'CONFLICT');
    assert.ok(result.assignmentResponse.body.error.message.includes('Only nurses with approved credentials'));
  });


  test('Nursing admin review: VERIFIED decision requires both document checks', async () => {
    await testPrismaAdapter.nursingStaffProfile.update({
      where: { userId: 'nurse-uuid-1111' },
      data: { governmentIdStatus: 'PENDING', verificationStatus: 'PENDING_REVIEW' },
    });

    const blocked = await request(app)
      .patch('/api/v1/admin/nursing-profiles/nurse-uuid-1111/review')
      .set('Authorization', `Bearer ${clinicalAdminToken}`)
      .send({ decision: 'VERIFIED' });
    assert.strictEqual(blocked.status, 409);
    assert.strictEqual(blocked.body.error.code, 'CONFLICT');

    const approved = await request(app)
      .patch('/api/v1/admin/nursing-profiles/nurse-uuid-1111/review')
      .set('Authorization', `Bearer ${clinicalAdminToken}`)
      .send({
        decision: 'VERIFIED',
        governmentIdStatus: 'VERIFIED',
        policeVerificationStatus: 'VERIFIED',
      });
    assert.strictEqual(approved.status, 200);
    assert.strictEqual(approved.body.data.verificationStatus, 'VERIFIED');
  });

  test('Nursing admin queue: returns masked registration details only', async () => {
    const res = await request(app)
      .get('/api/v1/admin/nursing-profiles?status=VERIFIED')
      .set('Authorization', `Bearer ${clinicalAdminToken}`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.items.length, 1);
    assert.strictEqual(res.body.data.items[0].registrationNumberMasked, '****1111');
    assert.strictEqual('registrationNumberHash' in res.body.data.items[0], false);
    assert.strictEqual('governmentIdReference' in res.body.data.items[0], false);
  });

  test('Home Care OTP verification: rate limit blocks repeated invalid codes', async () => {
    authRateLimiter.configureForTests({ windowMs: 60_000, maxAttempts: 2 });
    const { assignmentId } = await setupAcceptedAssignmentOnly();

    const otpRequest = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseToken}`);
    assert.strictEqual(otpRequest.status, 200);

    const first = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: '000000' });
    const second = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: '000001' });
    const blocked = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: '000002' });

    assert.strictEqual(first.status, 400);
    assert.strictEqual(second.status, 400);
    assert.strictEqual(blocked.status, 429);
    assert.strictEqual(blocked.body.error.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(blocked.headers['retry-after']);
  });

  test('Home Care End OTP verification: rate limit blocks repeated invalid codes', async () => {
    authRateLimiter.configureForTests({ windowMs: 60_000, maxAttempts: 2 });
    const { assignmentId } = await setupActiveShiftAssignment();

    const otpRequest = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/request`)
      .set('Authorization', `Bearer ${nurseToken}`);
    assert.strictEqual(otpRequest.status, 200);

    const first = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: '000000' });
    const second = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: '000001' });
    const blocked = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: '000002' });

    assert.strictEqual(first.status, 400);
    assert.strictEqual(second.status, 400);
    assert.strictEqual(blocked.status, 429);
    assert.strictEqual(blocked.body.error.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(blocked.headers['retry-after']);
  });

  // OBJECTIVE 1, 2 & 3: ATTENDANCE COUPLING (IN_PROGRESS REQUIRED)
  // ==========================================================================

  test('Security Hardening 1: Reject task creation before Start OTP verification (No attendance)', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        title: 'Check Morning Blood Pressure',
        category: 'VITAL_SIGNS',
      });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'BAD_REQUEST');
    assert.ok(res.body.error.message.includes('requires an active shift attendance'));
  });

  test('Security Hardening 2: Reject task initialize before Start OTP verification', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/initialize`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({});

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'BAD_REQUEST');
  });

  test('Security Hardening 3: Reject task mutation after shift is completed', async () => {
    const { assignmentId } = await setupActiveShiftAssignment();

    // Create a task while shift is active
    const createRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        title: 'Bedside Sponge Bath',
        category: 'HYGIENE_CARE',
      });
    assert.strictEqual(createRes.status, 201);
    const taskId = createRes.body.data.id;

    // Complete shift via End OTP
    const endReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/request`)
      .set('Authorization', `Bearer ${nurseToken}`);
    const validEndOtp = endReq.body.data.testOtp;

    const endVerifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ otp: validEndOtp });
    assert.strictEqual(endVerifyRes.body.data.status, 'COMPLETED');

    // Attempting task mutation after shift ended must fail (attendance is COMPLETED, not IN_PROGRESS)
    const mutateRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ status: 'IN_PROGRESS' });

    assert.strictEqual(mutateRes.status, 400);
    assert.strictEqual(mutateRes.body.success, false);
    assert.strictEqual(mutateRes.body.error.code, 'BAD_REQUEST');
    assert.ok(
      mutateRes.body.error.message.includes('Active shift attendance (IN_PROGRESS) is required')
    );
  });

  // ==========================================================================
  // OBJECTIVE 5 & 6: STATE-MACHINE HARDENING (SKIPPED -> COMPLETED BLOCKED)
  // ==========================================================================

  test('Security Hardening 4: Strictly prohibit SKIPPED -> COMPLETED state transition (409 Conflict)', async () => {
    const { assignmentId } = await setupActiveShiftAssignment();

    // Create a task
    const createRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        title: 'Morning Walk in Balcony',
        category: 'MOBILITY',
      });
    const taskId = createRes.body.data.id;

    // Skip the task with valid reason
    const skipRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskId}/skip`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ skippedReason: 'Patient feeling dizzy; doctor advised bed rest.' });
    assert.strictEqual(skipRes.status, 200);
    assert.strictEqual(skipRes.body.data.status, 'SKIPPED');

    // Attempt SKIPPED -> COMPLETED via convenience endpoint
    const compConvenienceRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskId}/complete`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ completionNotes: 'Trying to complete skipped task' });
    assert.strictEqual(compConvenienceRes.status, 409);
    assert.strictEqual(compConvenienceRes.body.error.code, 'CONFLICT');

    // Attempt SKIPPED -> COMPLETED via PATCH status endpoint
    const compPatchRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ status: 'COMPLETED', completionNotes: 'Patching skipped to completed' });
    assert.strictEqual(compPatchRes.status, 409);
    assert.strictEqual(compPatchRes.body.error.code, 'CONFLICT');
  });

  test('Security Hardening 5: Strictly prohibit SKIPPED -> IN_PROGRESS transition (409 Conflict)', async () => {
    const { assignmentId } = await setupActiveShiftAssignment();

    const createRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        title: 'Physiotherapy limb exercises',
        category: 'MOBILITY',
      });
    const taskId = createRes.body.data.id;

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskId}/skip`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ skippedReason: 'Patient declined exercises due to pain.' });

    const patchRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ status: 'IN_PROGRESS' });

    assert.strictEqual(patchRes.status, 409);
    assert.strictEqual(patchRes.body.error.code, 'CONFLICT');
  });

  // ==========================================================================
  // OBJECTIVE 7: STRICT ZOD VALIDATION & STRIPPING OF UNTRUSTED FIELDS
  // ==========================================================================

  test('Security Hardening 6: Strict Zod validation rejects client-supplied timestamps and ids', async () => {
    const { assignmentId } = await setupActiveShiftAssignment();

    // Attempting to supply unpermitted fields (strict Zod schema rejection)
    const badInputRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({
        title: 'Valid Task Title',
        category: 'HYGIENE_CARE',
        completedByUserId: 'hacker-id',
        startedAt: '2026-01-01T00:00:00Z',
      });

    assert.strictEqual(badInputRes.status, 422);
    assert.strictEqual(badInputRes.body.success, false);
    assert.strictEqual(badInputRes.body.error.code, 'VALIDATION_ERROR');
  });
});
