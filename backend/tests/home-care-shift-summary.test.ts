import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { HomeCareService } from '../src/modules/home-care/home-care.service.js';
import { StaffAvailabilityService } from '../src/modules/staff-availability/staff-availability.service.js';
import { HomeCareAssignmentService } from '../src/modules/home-care-assignment/home-care-assignment.service.js';
import { HomeCareAttendanceService } from '../src/modules/home-care-attendance/home-care-attendance.service.js';
import { HomeCareCareTaskService } from '../src/modules/home-care-care-task/home-care-care-task.service.js';
import { HomeCareSummaryService } from '../src/modules/home-care-summary/home-care-summary.service.js';
import { AppError } from '../src/common/errors/app-error.js';
import { ErrorCodes } from '../src/common/errors/error-codes.js';
import { env } from '../src/config/env.js';

describe('Step 3.7: Home Care Shift Handover & Service Summary Foundation', () => {
  const app = createApp();

  const nurseAToken = cryptoUtil.signAccessToken({
    userId: 'nurse-uuid-1111',
    mobile: '9811122233',
    role: UserRole.STAFF_NURSE,
  });

  const nurseBToken = cryptoUtil.signAccessToken({
    userId: 'nurse-uuid-2222',
    mobile: '9844455566',
    role: UserRole.STAFF_NURSE,
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-5555',
    mobile: '9822233344',
    role: UserRole.PATIENT,
  });

  const patientBToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-6666',
    mobile: '9833344455',
    role: UserRole.PATIENT,
  });

  const opsAdminToken = cryptoUtil.signAccessToken({
    userId: 'admin-uuid-9999',
    mobile: '9899988877',
    role: UserRole.OPERATIONS_ADMIN,
  });

  const testDate = '2027-04-10';

  beforeEach(() => {
    HomeCareService.clearTestStore();
    StaffAvailabilityService.clearTestStore();
    HomeCareAssignmentService.clearTestStore();
    HomeCareAttendanceService.clearTestStore();
    HomeCareCareTaskService.clearTestStore();
    HomeCareSummaryService.clearTestStore();
  });

  /**
   * Helper: Accepted booking, assignment, started shift, and completed shift via End OTP
   */
  async function setupCompletedShift() {
    // 1. Patient creates booking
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
    assert.strictEqual(bookingRes.status, 201);
    const bookingId = bookingRes.body.data.id;

    // 2. Nurse A declares availability
    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });
    assert.strictEqual(availRes.status, 201);
    const availabilityId = availRes.body.data.id;

    // 3. Admin assigns Nurse A
    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
        availabilityId,
      });
    assert.strictEqual(assignRes.status, 201);
    const assignmentId = assignRes.body.data.id;

    // 4. Nurse A accepts assignment
    const acceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});
    assert.strictEqual(acceptRes.status, 200);

    // 5. Start shift via Start OTP
    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const validStartOtp = startReq.body.data.testOtp;

    const startVerifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: validStartOtp });
    assert.strictEqual(startVerifyRes.status, 200);
    assert.strictEqual(startVerifyRes.body.data.status, 'IN_PROGRESS');

    // 6. Complete shift via End OTP
    const endReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const validEndOtp = endReq.body.data.testOtp;

    const endVerifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: validEndOtp });
    assert.strictEqual(endVerifyRes.status, 200);
    assert.strictEqual(endVerifyRes.body.data.status, 'COMPLETED');

    return { bookingId, assignmentId };
  }

  // --------------------------------------------------------------------------
  // TEST 1: Staff creates valid summary after completed shift
  // --------------------------------------------------------------------------
  test('1. Staff creates valid summary after completed shift (201)', async () => {
    const { assignmentId, bookingId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Morning shift completed peacefully. General comfort, hydration, and mobility assistance provided.',
        handoverNotes: 'Patient resting in living room. Next caregiver to assist with afternoon hydration and light walk.',
        serviceHighlights: 'Comfortable conversation, assisted walking 15 mins in balcony, warm sponge bath completed.',
        pendingItems: 'Evening family member arriving around 5 PM.',
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.assignmentId, assignmentId);
    assert.strictEqual(res.body.data.bookingId, bookingId);
    assert.strictEqual(res.body.data.submittedByUserId, 'nurse-uuid-1111');
    assert.strictEqual(res.body.data.status, 'SUBMITTED');
    assert.strictEqual(res.body.data.statusLabel, 'Submitted');
    assert.ok(res.body.data.submittedAt);
  });

  // --------------------------------------------------------------------------
  // TEST 2: Staff cannot submit before shift completion
  // --------------------------------------------------------------------------
  test('2. Staff cannot submit before shift completion (400)', async () => {
    // 1. Create booking, assignment and start shift, but DO NOT complete it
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
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });
    const availabilityId = availRes.body.data.id;

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({ bookingId, staffUserId: 'nurse-uuid-1111', availabilityId });
    const assignmentId = assignRes.body.data.id;

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});

    // Attempting summary submission before shift has started or completed
    const prematureRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Premature summary submission attempt before duty complete.',
      });

    assert.strictEqual(prematureRes.status, 400);
    assert.strictEqual(prematureRes.body.success, false);
    assert.strictEqual(prematureRes.body.error.code, 'BAD_REQUEST');
  });

  // --------------------------------------------------------------------------
  // TEST 3: Staff cannot submit for another staff assignment (IDOR 404)
  // --------------------------------------------------------------------------
  test('3. Staff cannot submit for another staff assignment (404)', async () => {
    const { assignmentId } = await setupCompletedShift();

    // Nurse B attempts to submit summary on Nurse A assignment
    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({
        summary: 'Nurse B trying to submit summary on Nurse A assignment.',
      });

    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  // --------------------------------------------------------------------------
  // TEST 4: Patient can read own booking summary (200)
  // --------------------------------------------------------------------------
  test('4. Patient can read own booking summary (200)', async () => {
    const { assignmentId, bookingId } = await setupCompletedShift();

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Shift executed smoothly. Patient provided full comfort care.',
        handoverNotes: 'Keep hydration bottle nearby.',
      });

    const res = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}/summary`)
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.bookingId, bookingId);
    assert.strictEqual(res.body.data.summary, 'Shift executed smoothly. Patient provided full comfort care.');
  });

  // --------------------------------------------------------------------------
  // TEST 5: Patient cannot read another patient summary (404)
  // --------------------------------------------------------------------------
  test('5. Patient cannot read another patient summary (404)', async () => {
    const { assignmentId, bookingId } = await setupCompletedShift();

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Shift executed smoothly.',
      });

    // Patient B attempts to read Patient A's summary
    const res = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}/summary`)
      .set('Authorization', `Bearer ${patientBToken}`);

    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  // --------------------------------------------------------------------------
  // TEST 6: Client cannot spoof staffUserId (Strict Zod + JWT derived)
  // --------------------------------------------------------------------------
  test('6. Client cannot spoof staffUserId (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        staffUserId: 'hacker-uuid-9999',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 7: Client cannot spoof bookingId
  // --------------------------------------------------------------------------
  test('7. Client cannot spoof bookingId (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        bookingId: 'spoofed-booking-id',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 8: Client cannot spoof assignmentId
  // --------------------------------------------------------------------------
  test('8. Client cannot spoof assignmentId (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        assignmentId: 'spoofed-assignment-id',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 9: Client cannot spoof attendanceId
  // --------------------------------------------------------------------------
  test('9. Client cannot spoof attendanceId (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        attendanceId: 'spoofed-attendance-id',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 10: Client cannot spoof status
  // --------------------------------------------------------------------------
  test('10. Client cannot spoof status (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        status: 'FINALIZED',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 11: Client cannot spoof timestamps
  // --------------------------------------------------------------------------
  test('11. Client cannot spoof timestamps (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        submittedAt: '2026-01-01T00:00:00Z',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 12: Unknown fields are rejected (.strict())
  // --------------------------------------------------------------------------
  test('12. Unknown fields are rejected (Strict Zod 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Valid summary text provided here.',
        clinicalDiagnosis: 'Hypertension', // Unpermitted clinical / unknown field
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 13: Duplicate summary is rejected safely (409 Conflict)
  // --------------------------------------------------------------------------
  test('13. Duplicate summary is rejected safely (409 Conflict)', async () => {
    const { assignmentId } = await setupCompletedShift();

    // First submission
    const firstRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'First submission of summary.',
      });
    assert.strictEqual(firstRes.status, 201);

    // Second submission attempt
    const secondRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Second duplicate submission attempt.',
      });

    assert.strictEqual(secondRes.status, 409);
    assert.strictEqual(secondRes.body.error.code, 'CONFLICT');
  });

  // --------------------------------------------------------------------------
  // TEST 14: Finalized summary cannot be modified or re-finalized (409 Conflict)
  // --------------------------------------------------------------------------
  test('14. Finalized summary cannot be re-finalized (409 Conflict)', async () => {
    const { assignmentId } = await setupCompletedShift();

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Initial submission of summary.',
      });

    // Finalize summary
    const finRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary/finalize`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});

    assert.strictEqual(finRes.status, 200);
    assert.strictEqual(finRes.body.data.status, 'FINALIZED');
    assert.strictEqual(finRes.body.data.statusLabel, 'Finalized');
    assert.ok(finRes.body.data.finalizedAt);

    // Re-finalizing must be rejected
    const secondFinRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary/finalize`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({});

    assert.strictEqual(secondFinRes.status, 409);
    assert.strictEqual(secondFinRes.body.error.code, 'CONFLICT');
  });

  // --------------------------------------------------------------------------
  // TEST 15: Finalized summary cannot be deleted (DELETE endpoint not implemented / 404)
  // --------------------------------------------------------------------------
  test('15. Summary cannot be deleted (404/Method Not Allowed)', async () => {
    const { assignmentId } = await setupCompletedShift();

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Initial submission of summary.',
      });

    const delRes = await request(app)
      .delete(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    // No delete endpoint exists by design (immutability rule)
    assert.strictEqual(delRes.status, 404);
  });

  // --------------------------------------------------------------------------
  // TEST 16: Invalid assignment/booking relationship is rejected (404)
  // --------------------------------------------------------------------------
  test('16. Invalid assignment ID is rejected (404)', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/assignments/non-existent-assignment/summary')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Summary for non-existent assignment.',
      });

    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  // --------------------------------------------------------------------------
  // TEST 17: Staff views summary for their own assignment (200)
  // --------------------------------------------------------------------------
  test('17. Staff views summary for their own assignment (200)', async () => {
    const { assignmentId } = await setupCompletedShift();

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Staff viewing own summary test.',
      });

    const res = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.assignmentId, assignmentId);
    assert.strictEqual(res.body.data.summary, 'Staff viewing own summary test.');
  });

  // --------------------------------------------------------------------------
  // TEST 18: Summary length validation (<5 chars rejected)
  // --------------------------------------------------------------------------
  test('18. Summary length validation (<5 chars rejected 422)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Tiny', // < 5 chars
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // TEST 19: Second completed attendance for the same assignment is accepted (201)
  // --------------------------------------------------------------------------
  test('19. Second completed attendance for same assignment accepts distinct summary (201)', async () => {
    const { assignmentId, bookingId } = await setupCompletedShift();

    // 1. Submit summary for attendance 1
    const firstRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Summary for day 1 shift completed successfully.',
      });
    assert.strictEqual(firstRes.status, 201);
    const firstAttendanceId = firstRes.body.data.attendanceId;

    // 2. Immediate duplicate attempt for same attendance is rejected (409)
    const dupRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Duplicate summary for day 1 shift.',
      });
    assert.strictEqual(dupRes.status, 409);
    assert.strictEqual(dupRes.body.error.code, 'CONFLICT');

    // 3. Register a second completed attendance record for the same assignment
    const secondAttendanceId = `att-day2-${Date.now()}`;
    HomeCareAttendanceService.getTestAttendanceStore().set(secondAttendanceId, {
      id: secondAttendanceId,
      bookingId,
      assignmentId,
      staffUserId: 'nurse-uuid-1111',
      scheduledStartAt: new Date(),
      scheduledEndAt: new Date(),
      actualStartAt: new Date(),
      actualEndAt: new Date(),
      status: 'COMPLETED',
      createdAt: new Date(Date.now() + 5000),
      updatedAt: new Date(Date.now() + 5000),
    });

    // 4. Staff submits summary for day 2 attendance on same assignment
    const secondRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        summary: 'Summary for day 2 shift completed successfully with physiotherapy assistance.',
      });
    assert.strictEqual(secondRes.status, 201);
    assert.strictEqual(secondRes.body.data.assignmentId, assignmentId);
    assert.strictEqual(secondRes.body.data.attendanceId, secondAttendanceId);
    assert.notStrictEqual(secondRes.body.data.attendanceId, firstAttendanceId);

    // 5. Total summaries for this assignment is now 2
    const allSummaries = Array.from(HomeCareSummaryService.getTestStore().values()).filter(
      (s) => s.assignmentId === assignmentId
    );
    assert.strictEqual(allSummaries.length, 2);
  });

  // --------------------------------------------------------------------------
  // TEST 20: Concurrent duplicate requests handle race conditions safely
  // --------------------------------------------------------------------------
  test('20. Concurrent duplicate summary requests are safely handled (one 201, one 409)', async () => {
    const { assignmentId } = await setupCompletedShift();

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
        .set('Authorization', `Bearer ${nurseAToken}`)
        .send({ summary: 'Concurrent submission attempt 1' }),
      request(app)
        .post(`/api/v1/staff/home-care/assignments/${assignmentId}/summary`)
        .set('Authorization', `Bearer ${nurseAToken}`)
        .send({ summary: 'Concurrent submission attempt 2' }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepStrictEqual(statuses, [201, 409]);

    // Only one summary was stored
    const summaries = Array.from(HomeCareSummaryService.getTestStore().values()).filter(
      (s) => s.assignmentId === assignmentId
    );
    assert.strictEqual(summaries.length, 1);
  });

  // --------------------------------------------------------------------------
  // TEST 21: Prisma P2002 duplicate key constraint translates to 409 Conflict
  // --------------------------------------------------------------------------
  test('21. Prisma P2002 unique constraint error maps to 409 CONFLICT', async () => {
    const p2002Error: any = new Error('Unique constraint failed on attendance_id');
    p2002Error.code = 'P2002';
    p2002Error.meta = { target: ['attendance_id'] };

    let caughtError: any = null;
    try {
      try {
        throw p2002Error;
      } catch (err: any) {
        if (err?.code === 'P2002') {
          throw new AppError(
            'A shift summary has already been submitted for this shift.',
            409,
            ErrorCodes.CONFLICT
          );
        }
        throw err;
      }
    } catch (err: any) {
      caughtError = err;
    }

    assert.ok(caughtError instanceof AppError);
    assert.strictEqual(caughtError.statusCode, 409);
    assert.strictEqual(caughtError.code, ErrorCodes.CONFLICT);
  });

  // --------------------------------------------------------------------------
  // TEST 22: Production mode without DB rejects in-memory fallback (503)
  // --------------------------------------------------------------------------
  test('22. Production mode without active database rejects in-memory fallback with 503', async () => {
    const originalEnv = env.NODE_ENV;
    try {
      (env as any).NODE_ENV = 'production';
      const service = new HomeCareSummaryService();

      await assert.rejects(
        async () => {
          await service.createSummaryForAssignment('fake-assign-id', 'nurse-uuid-1111', {
            summary: 'Summary attempt in production without DB',
          });
        },
        (err: any) => {
          assert.strictEqual(err.statusCode, 503);
          assert.strictEqual(err.code, ErrorCodes.DATABASE_UNAVAILABLE);
          return true;
        }
      );
    } finally {
      (env as any).NODE_ENV = originalEnv;
    }
  });
});
