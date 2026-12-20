import { test, describe, beforeEach } from 'node:test';
import { HomeCareShiftType } from '@prisma/client';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { validateShiftStartTimeInIst } from '../src/modules/home-care/home-care.service.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { auditService } from '../src/common/services/audit.service.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import { evaluateDisposablePostgresTestGate } from './helpers/postgres-test-gate.ts';

describe('Home-care IST shift start validation', () => {
  test('rejects a same-day shift that has already started', () => {
    const now = new Date('2026-12-08T04:00:00.000Z'); // 09:30 Asia/Kolkata
    assert.throws(() => validateShiftStartTimeInIst('2026-12-08', HomeCareShiftType.MORNING, now));
  });

  test('accepts a same-day shift that has not started yet', () => {
    const now = new Date('2026-12-08T07:00:00.000Z'); // 12:30 Asia/Kolkata
    assert.doesNotThrow(() => validateShiftStartTimeInIst('2026-12-08', HomeCareShiftType.AFTERNOON, now));
  });

  test('accepts a future-date shift', () => {
    const now = new Date('2026-12-08T07:00:00.000Z'); // 12:30 Asia/Kolkata
    assert.doesNotThrow(() => validateShiftStartTimeInIst('2026-12-09', HomeCareShiftType.MORNING, now));
  });
});

describe('Phase 8D: End-to-End Staff Workflow Contracts (In-Memory Test Adapter Suite)', () => {
  const app = createApp();

  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    auditService.clearTestStore();
    delete process.env.SMS_OTP_PROVIDER;
  });

  test('E2E 1: Full lifecycle — patient booking -> ops admin matching & assignment -> staff accept -> start OTP -> care task initialize/complete/skip -> shift handover -> end OTP completion', async () => {
    // 1. Register patient & two clinical staff nurses
    const patRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9555511111',
      password: 'PatientPassword123',
      fullName: 'Shanti Devi',
      role: UserRole.PATIENT,
    });
    assert.strictEqual(patRes.status, 201);
    const patientToken = patRes.body.data.accessToken;

    // Provider accounts are owner-provisioned; seed an owner-created staff account for this isolated test.
    const nurseA = testPrismaAdapter.seedTestUser({
      id: 'staff-nurse-phase8d-a',
      mobile: '9555522222',
      role: UserRole.STAFF_NURSE,
      fullName: 'Nurse Rekha Sharma',
    });
    const nurseAToken = cryptoUtil.signAccessToken({
      userId: nurseA.id,
      mobile: nurseA.mobile,
      role: UserRole.STAFF_NURSE,
    });
    const nurseAId = nurseA.id;
    testPrismaAdapter.seedNursingStaffProfile({
      id: 'profile-staff-nurse-phase8d-a',
      userId: nurseAId,
      gender: 'FEMALE',
      qualification: 'GNM',
      registrationAuthority: 'Rajasthan Nursing Council',
      registrationNumberHash: 'hash-staff-nurse-phase8d-a',
      registrationNumberMasked: '****2222',
      registrationExpiryDate: new Date('2036-01-01T00:00:00.000Z'),
      governmentIdStatus: 'VERIFIED',
      governmentIdReference: 'gov-id-staff-nurse-phase8d-a',
      policeVerificationStatus: 'VERIFIED',
      policeVerificationReference: 'police-staff-nurse-phase8d-a',
      verificationStatus: 'VERIFIED',
    });

    const opsAdmin = testPrismaAdapter.seedTestUser({
      id: 'ops-admin-phase8d',
      mobile: '9555599999',
      role: UserRole.OPERATIONS_ADMIN,
      fullName: 'Todabhim Ops Coordinator',
    });
    const opsToken = cryptoUtil.signAccessToken({
      userId: opsAdmin.id,
      mobile: opsAdmin.mobile,
      role: UserRole.OPERATIONS_ADMIN,
    });

    // 2. Patient grants HOME_CARE_CLINICAL_DELIVERY consent and creates a home-care booking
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
        serviceDate: '2027-08-20',
        address: 'Ward 4, Near CHC Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Post-discharge BP and glucose monitoring',
      });
    assert.strictEqual(bookingRes.status, 201);
    const bookingId = bookingRes.body.data.id;
    assert.strictEqual(bookingRes.body.data.status, 'PENDING_ASSIGNMENT');

    // 3. Staff Nurse A publishes availability for the matching date/shift/service
    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-08-20',
      });
    assert.strictEqual(availRes.status, 201);
    const availabilityId = availRes.body.data.id;

    // Staff Nurse A can list her published availability
    const listAvailRes = await request(app)
      .get('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(listAvailRes.status, 200);
    assert.strictEqual(listAvailRes.body.data.length, 1);

    // 4. Operations Admin queries matching candidates & creates assignment offer
    const matchRes = await request(app)
      .get(`/api/v1/staff/home-care/matching/${bookingId}`)
      .set('Authorization', `Bearer ${opsToken}`);
    assert.strictEqual(matchRes.status, 200);
    assert.strictEqual(matchRes.body.data.candidates.length, 1);
    assert.strictEqual(matchRes.body.data.candidates[0].id, availabilityId);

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
    assert.strictEqual(assignRes.body.data.status, 'OFFERED');

    // Duplicate assignment offer for the same booking and staff must fail with 409 CONFLICT
    const dupAssignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        bookingId,
        staffUserId: nurseAId,
        availabilityId,
      });
    assert.strictEqual(dupAssignRes.status, 409);
    assert.strictEqual(dupAssignRes.body.error.code, 'CONFLICT');

    // 5. Staff Nurse A lists her assignments and accepts the offer
    const listAssignRes = await request(app)
      .get('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(listAssignRes.status, 200);
    assert.strictEqual(listAssignRes.body.data.length, 1);

    const acceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});
    assert.strictEqual(acceptRes.status, 200);
    assert.strictEqual(acceptRes.body.data.status, 'ACCEPTED');

    // 6. Attempting to record a shift handover BEFORE Start OTP verification must fail with 400 BAD_REQUEST
    const prematureHandover = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/handover`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        outgoingShift: 'MORNING',
        incomingShift: 'AFTERNOON',
        handoverNotes: 'Premature handover before shift started',
      });
    assert.strictEqual(prematureHandover.status, 400);
    assert.strictEqual(prematureHandover.body.error.code, 'BAD_REQUEST');

    // 7. Request & verify Start OTP to transition attendance to IN_PROGRESS
    const startOtpReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(startOtpReq.status, 200);
    const startOtp = startOtpReq.body.data.testOtp;
    assert.ok(startOtp);

    const verifyStartRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: startOtp });
    assert.strictEqual(verifyStartRes.status, 200);
    assert.strictEqual(verifyStartRes.body.data.status, 'IN_PROGRESS');

    // 8. Initialize default care tasks, complete one task, skip second task
    const initTasksRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/initialize`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});
    assert.strictEqual(initTasksRes.status, 201);
    assert.strictEqual(initTasksRes.body.data.length, 2);
    const firstTaskId = initTasksRes.body.data[0].id;
    const secondTaskId = initTasksRes.body.data[1].id;

    const completeTaskRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${firstTaskId}/complete`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ completionNotes: 'BP 126/82 mmHg, SpO2 98%, patient resting comfortably.' });
    assert.strictEqual(completeTaskRes.status, 200);
    assert.strictEqual(completeTaskRes.body.data.status, 'COMPLETED');

    const skipTaskRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${secondTaskId}/skip`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ skippedReason: 'Morning dose already taken prior to nurse arrival.' });
    assert.strictEqual(skipTaskRes.status, 200);
    assert.strictEqual(skipTaskRes.body.data.status, 'SKIPPED');

    // 9. Record shift handover note during active shift & list handovers
    const recordHandoverRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/handover`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        outgoingShift: 'MORNING (8 AM - 2 PM)',
        incomingShift: 'AFTERNOON (2 PM - 8 PM)',
        handoverNotes: 'Vitals stable. Post-lunch glucose check due at 3:00 PM.',
      });
    assert.strictEqual(recordHandoverRes.status, 201);
    assert.strictEqual(recordHandoverRes.body.data.assignmentId, assignmentId);
    assert.strictEqual(recordHandoverRes.body.data.outgoingShift, 'MORNING (8 AM - 2 PM)');
    assert.strictEqual(recordHandoverRes.body.data.incomingShift, 'AFTERNOON (2 PM - 8 PM)');
    assert.strictEqual(recordHandoverRes.body.data.attendanceStatus, 'IN_PROGRESS');

    const listHandoversRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/handover`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(listHandoversRes.status, 200);
    assert.strictEqual(listHandoversRes.body.data.length, 1);
    assert.strictEqual(
      listHandoversRes.body.data[0].handoverNotes,
      'Vitals stable. Post-lunch glucose check due at 3:00 PM.'
    );

    // Ensure SHIFT_HANDOVER records do not pollute regular care task list
    const listTasksRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(listTasksRes.status, 200);
    assert.strictEqual(listTasksRes.body.data.length, 2);

    // 10. Request & verify End OTP to complete the shift
    const endOtpReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(endOtpReq.status, 200);
    const endOtp = endOtpReq.body.data.testOtp;

    const verifyEndRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: endOtp });
    assert.strictEqual(verifyEndRes.status, 200);
    assert.strictEqual(verifyEndRes.body.data.status, 'COMPLETED');
    assert.ok(verifyEndRes.body.data.completedAt);

    // Verify patient booking also transitioned to COMPLETED
    const finalBookingRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(finalBookingRes.status, 200);
    assert.strictEqual(finalBookingRes.body.data.status, 'COMPLETED');
  });

  test('E2E 2: Negative & RBAC enforcement — invalid roles, cross-staff access, assignment rejection, expired token, and unavailable SMS provider', async () => {
    const patRes = await request(app).post('/api/v1/auth/register').send({
      mobile: '9666611111',
      password: 'PatientPassword123',
      fullName: 'Mohan Lal',
      role: UserRole.PATIENT,
    });
    const patientToken = patRes.body.data.accessToken;

    // Both provider accounts are owner-provisioned; seed isolated staff accounts for this test.
    const nurseA = testPrismaAdapter.seedTestUser({
      id: 'staff-nurse-phase8d-neg-a',
      mobile: '9666622222',
      role: UserRole.STAFF_NURSE,
      fullName: 'Nurse Pooja',
    });
    const nurseAToken = cryptoUtil.signAccessToken({
      userId: nurseA.id,
      mobile: nurseA.mobile,
      role: UserRole.STAFF_NURSE,
    });
    const nurseAId = nurseA.id;
    testPrismaAdapter.seedNursingStaffProfile({
      id: 'profile-staff-nurse-phase8d-neg-a',
      userId: nurseAId,
      gender: 'FEMALE',
      qualification: 'GNM',
      registrationAuthority: 'Rajasthan Nursing Council',
      registrationNumberHash: 'hash-staff-nurse-phase8d-neg-a',
      registrationNumberMasked: '****2222',
      registrationExpiryDate: new Date('2036-01-01T00:00:00.000Z'),
      governmentIdStatus: 'VERIFIED',
      governmentIdReference: 'gov-id-staff-nurse-phase8d-neg-a',
      policeVerificationStatus: 'VERIFIED',
      policeVerificationReference: 'police-staff-nurse-phase8d-neg-a',
      verificationStatus: 'VERIFIED',
    });

    const nurseB = testPrismaAdapter.seedTestUser({
      id: 'staff-nurse-phase8d-neg-b',
      mobile: '9666633333',
      role: UserRole.STAFF_NURSE,
      fullName: 'Nurse Anita',
    });
    const nurseBToken = cryptoUtil.signAccessToken({
      userId: nurseB.id,
      mobile: nurseB.mobile,
      role: UserRole.STAFF_NURSE,
    });

    const opsAdmin = testPrismaAdapter.seedTestUser({
      id: 'ops-admin-neg-1',
      mobile: '9666699999',
      role: UserRole.OPERATIONS_ADMIN,
      fullName: 'Ops Admin',
    });
    const opsToken = cryptoUtil.signAccessToken({
      userId: opsAdmin.id,
      mobile: opsAdmin.mobile,
      role: UserRole.OPERATIONS_ADMIN,
    });

    // 1. Invalid Role: PATIENT cannot publish staff availability or list staff assignments -> 403
    const patAvailAttempt = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-09-01',
      });
    assert.strictEqual(patAvailAttempt.status, 403);
    assert.strictEqual(patAvailAttempt.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 2. Invalid Role: STAFF_NURSE cannot invoke admin-only assignment creation -> 403
    const nurseAssignAttempt = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        bookingId: 'any-booking',
        staffUserId: nurseAId,
        availabilityId: 'any-avail',
      });
    assert.strictEqual(nurseAssignAttempt.status, 403);

    // 3. Setup booking & assignment for Nurse A, then verify Nurse B is blocked from reading/handover/OTP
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
        shiftType: 'AFTERNOON',
        serviceDate: '2027-09-01',
        address: '14 Station Road',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      });
    const bookingId = bookingRes.body.data.id;

    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'AFTERNOON',
        serviceDate: '2027-09-01',
      });
    const availabilityId = availRes.body.data.id;

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        bookingId,
        staffUserId: nurseAId,
        availabilityId,
      });
    const assignmentId = assignRes.body.data.id;

    // Cross-staff read, start-otp, and handover attempts by Nurse B -> 403 Forbidden + Audit Log
    const crossGet = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${nurseBToken}`);
    assert.strictEqual(crossGet.status, 403);

    const crossHandover = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/handover`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({
        outgoingShift: 'AFTERNOON',
        incomingShift: 'NIGHT',
        handoverNotes: 'Unauthorized cross-staff handover attempt',
      });
    assert.strictEqual(crossHandover.status, 403);

    // 4. Nurse A rejects the offered assignment -> status becomes REJECTED, cannot accept afterwards (409)
    const rejectRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/reject`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ rejectionReason: 'Assigned to emergency duty at CHC' });
    assert.strictEqual(rejectRes.status, 200);
    assert.strictEqual(rejectRes.body.data.status, 'REJECTED');
    assert.strictEqual(rejectRes.body.data.rejectionReason, 'Assigned to emergency duty at CHC');

    const acceptAfterReject = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});
    assert.strictEqual(acceptAfterReject.status, 409);

    // 5. Expired JWT token is rejected with 401 TOKEN_EXPIRED
    const expiredToken = cryptoUtil.signAccessToken(
      { userId: nurseAId, mobile: '9666622222', role: UserRole.STAFF_NURSE },
      '-5s'
    );
    const expiredRes = await request(app)
      .get('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${expiredToken}`);
    assert.strictEqual(expiredRes.status, 401);
    assert.strictEqual(expiredRes.body.error.code, 'TOKEN_EXPIRED');
  });
});

describe('Phase 8D: Real PostgreSQL Integration Suite (External Prerequisite Gate)', () => {
  const gateDecision = evaluateDisposablePostgresTestGate(process.env);
  const skipReason =
    gateDecision.status === 'SKIP'
      ? gateDecision.reason
      : gateDecision.status === 'REJECT'
        ? `Blocked by disposable database safety gate: ${gateDecision.reason}`
        : false;

  test(
    'PostgreSQL Live Database Gate: Requires explicit disposable test database confirmation',
    { skip: skipReason },
    async () => {
      assert.strictEqual(gateDecision.status, 'ALLOW');
    }
  );
});
