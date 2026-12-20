import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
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

  const testDate = '2027-04-10';

  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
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
  });

  /**
   * Helper: Accepted booking and assignment without starting attendance
   */
  async function setupAcceptedAssignmentOnly() {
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
    const assignmentId = assignRes.body.data.id;

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({});

    return { bookingId, assignmentId };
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

  // ==========================================================================
  // OBJECTIVE 8: PATIENT-CONTROLLED SHIFT APPROVAL PERSISTENCE CONSTRAINTS
  // ==========================================================================

  test('Approval persistence: enforce assignment and user foreign keys', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();
    const base = {
      assignmentId,
      patientUserId: 'patient-uuid-5555',
      staffUserId: 'nurse-uuid-1111',
      action: 'START',
      status: 'PENDING',
      requestHash: 'approval-hash-fk-check',
      expiresAt: new Date(Date.now() + 5 * 60_000),
    };

    await assert.rejects(
      testPrismaAdapter.homeCareShiftApprovalRequest.create({
        data: { ...base, assignmentId: 'missing-assignment' },
      }),
      { code: 'P2003' }
    );

    await assert.rejects(
      testPrismaAdapter.homeCareShiftApprovalRequest.create({
        data: { ...base, requestHash: 'approval-hash-missing-patient', patientUserId: 'missing-patient' },
      }),
      { code: 'P2003' }
    );

    await assert.rejects(
      testPrismaAdapter.homeCareShiftApprovalRequest.create({
        data: { ...base, requestHash: 'approval-hash-missing-staff', staffUserId: 'missing-staff' },
      }),
      { code: 'P2003' }
    );

    await assert.rejects(
      testPrismaAdapter.homeCareShiftApprovalRequest.create({
        data: { ...base, requestHash: 'approval-hash-missing-decider', decidedByUserId: 'missing-decider' },
      }),
      { code: 'P2003' }
    );
  });

  test('Approval persistence: allow only one pending request per assignment/action and allow a fresh request after rejection', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();
    const base = {
      assignmentId,
      patientUserId: 'patient-uuid-5555',
      staffUserId: 'nurse-uuid-1111',
      action: 'START',
      expiresAt: new Date(Date.now() + 5 * 60_000),
    };

    const firstPending = await testPrismaAdapter.homeCareShiftApprovalRequest.create({
      data: { ...base, status: 'PENDING', requestHash: 'approval-pending-first' },
    });

    await assert.rejects(
      testPrismaAdapter.homeCareShiftApprovalRequest.create({
        data: { ...base, status: 'PENDING', requestHash: 'approval-pending-duplicate' },
      }),
      { code: 'P2002' }
    );

    await testPrismaAdapter.homeCareShiftApprovalRequest.update({
      where: { id: firstPending.id },
      data: { status: 'REJECTED', decidedAt: new Date(), decidedByUserId: 'patient-uuid-5555' },
    });

    const nextPending = await testPrismaAdapter.homeCareShiftApprovalRequest.create({
      data: { ...base, status: 'PENDING', requestHash: 'approval-pending-after-rejection' },
    });
    assert.strictEqual(nextPending.status, 'PENDING');
  });

  test('Approval persistence: request hash remains globally unique', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();
    const base = {
      assignmentId,
      patientUserId: 'patient-uuid-5555',
      staffUserId: 'nurse-uuid-1111',
      status: 'REJECTED',
      expiresAt: new Date(Date.now() + 5 * 60_000),
      requestHash: 'approval-hash-must-be-unique',
    };

    await testPrismaAdapter.homeCareShiftApprovalRequest.create({
      data: { ...base, action: 'START' },
    });

    await assert.rejects(
      testPrismaAdapter.homeCareShiftApprovalRequest.create({
        data: { ...base, action: 'END' },
      }),
      { code: 'P2002' }
    );
  });


  test('Patient-controlled shift approval: patient can approve own START and state changes atomically', async () => {
    const { bookingId, assignmentId } = await setupAcceptedAssignmentOnly();
    const requested = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/approval-request`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ action: 'START' });
    assert.strictEqual(requested.status, 201);

    const inbox = await request(app)
      .get('/api/v1/patient/home-care/shift-approvals')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(inbox.status, 200);
    assert.strictEqual(inbox.body.data.items.length, 1);

    const decided = await request(app)
      .post(`/api/v1/patient/home-care/shift-approvals/${requested.body.data.id}/decision`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ decision: 'APPROVE' });
    assert.strictEqual(decided.status, 200);
    const attendance = await testPrismaAdapter.homeCareAttendance.findUnique({ where: { assignmentId } });
    const assignment = await testPrismaAdapter.homeCareAssignment.findUnique({ where: { id: assignmentId } });
    const booking = await testPrismaAdapter.homeCareBooking.findUnique({ where: { id: bookingId } });
    assert.strictEqual(attendance?.status, 'IN_PROGRESS');
    assert.strictEqual(assignment?.status, 'IN_PROGRESS');
    assert.strictEqual(booking?.status, 'IN_PROGRESS');
  });

  test('Patient-controlled shift approval: rejecting START leaves shift unstarted', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();
    const requested = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/approval-request`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ action: 'START' });
    assert.strictEqual(requested.status, 201);
    const decided = await request(app)
      .post(`/api/v1/patient/home-care/shift-approvals/${requested.body.data.id}/decision`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ decision: 'REJECT' });
    assert.strictEqual(decided.status, 200);
    const attendance = await testPrismaAdapter.homeCareAttendance.findUnique({ where: { assignmentId } });
    assert.strictEqual(attendance?.status, 'PENDING_START');
  });

  test('Patient-controlled shift approval: END is blocked until versioned care policy and clinical review exist', async () => {
    const { assignmentId } = await setupAcceptedAssignmentOnly();
    const startRequest = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/approval-request`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ action: 'START' });
    assert.strictEqual(startRequest.status, 201);
    await request(app)
      .post(`/api/v1/patient/home-care/shift-approvals/${startRequest.body.data.id}/decision`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ decision: 'APPROVE' });
    const endRequest = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/approval-request`)
      .set('Authorization', `Bearer ${nurseToken}`)
      .send({ action: 'END' });
    assert.strictEqual(endRequest.status, 409);
  });

});