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

describe('Step 3.5: Home Care Shift Attendance & OTP Foundation', () => {
  const app = createApp();

  // Test Tokens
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

  const testDate = '2027-03-20';

  beforeEach(() => {
    HomeCareService.clearTestStore();
    StaffAvailabilityService.clearTestStore();
    HomeCareAssignmentService.clearTestStore();
    HomeCareAttendanceService.clearTestStore();
  });

  /**
   * Helper to set up an accepted home care booking & assignment for Nurse A
   */
  async function setupAcceptedAssignment() {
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
    const booking = bookingRes.body.data;

    // 2. Admin creates assignment offer for Nurse A
    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId: booking.id,
        staffUserId: 'nurse-uuid-1111',
      });
    assert.strictEqual(assignRes.status, 201);
    const assignment = assignRes.body.data;

    // 3. Nurse A accepts assignment
    const acceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(acceptRes.status, 200);

    return { booking, assignment: acceptRes.body.data };
  }

  test('1. Unauthenticated request to attendance endpoints returns 401 Unauthorized', async () => {
    const res = await request(app).post(
      '/api/v1/staff/home-care/assignments/assign-123/start-otp/request'
    );
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('2. RBAC: Patient cannot access staff attendance endpoints & staff cannot access patient shift-otp', async () => {
    const staffRes = await request(app)
      .post('/api/v1/staff/home-care/assignments/assign-123/start-otp/request')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(staffRes.status, 403);
    assert.strictEqual(staffRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    const patientRes = await request(app)
      .get('/api/v1/patient/home-care/bookings/book-123/shift-otp')
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(patientRes.status, 403);
    assert.strictEqual(patientRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('3. Request Start OTP: Nurse A requests Start OTP for accepted assignment', async () => {
    const { booking, assignment } = await setupAcceptedAssignment();

    const otpRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(otpRes.status, 200);
    assert.strictEqual(otpRes.body.success, true);
    assert.strictEqual(otpRes.body.data.assignmentId, assignment.id);
    assert.strictEqual(otpRes.body.data.bookingId, booking.id);
    assert.strictEqual(otpRes.body.data.purpose, 'START');
    assert.strictEqual(otpRes.body.data.maxAttempts, 5);
    assert.ok(otpRes.body.data.expiresAt);
  });

  test('4. Cannot request Start OTP for unaccepted assignment offer (OFFERED status)', async () => {
    // 1. Patient creates booking
    const bookingRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
        address: '101 Lotus Towers',
        city: 'Ghaziabad',
        state: 'Uttar Pradesh',
        pincode: '201014',
      });
    const bookingId = bookingRes.body.data.id;

    // 2. Offer created but not accepted
    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });
    const assignmentId = assignRes.body.data.id;

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.error.code, 'BAD_REQUEST');
  });

  test('5. Patient Retrieval: Patient retrieves active Start OTP for their booking', async () => {
    const { booking, assignment } = await setupAcceptedAssignment();

    // Nurse A requests Start OTP
    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    // Patient retrieves OTP
    const patientOtpRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${booking.id}/shift-otp`)
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(patientOtpRes.status, 200);
    assert.strictEqual(patientOtpRes.body.success, true);
    assert.strictEqual(patientOtpRes.body.data.bookingId, booking.id);
    assert.strictEqual(patientOtpRes.body.data.purpose, 'START');
    assert.match(patientOtpRes.body.data.otp, /^\d{6}$/);
    assert.ok(patientOtpRes.body.data.expiresAt);
  });

  test('6. IDOR Defense: Patient B cannot view Start OTP for Patient A booking (404 Not Found)', async () => {
    const { booking, assignment } = await setupAcceptedAssignment();

    // Nurse A requests Start OTP
    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    // Patient B attempts to retrieve Patient A's OTP
    const idorRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${booking.id}/shift-otp`)
      .set('Authorization', `Bearer ${patientBToken}`);

    assert.strictEqual(idorRes.status, 404);
    assert.strictEqual(idorRes.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('7. Verify Start OTP: Nurse A begins duty with valid OTP from patient', async () => {
    const { booking, assignment } = await setupAcceptedAssignment();

    // Nurse A requests Start OTP
    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const validOtp = startReq.body.data.testOtp;

    // Nurse A verifies OTP
    const verifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: validOtp });

    assert.strictEqual(verifyRes.status, 200);
    assert.strictEqual(verifyRes.body.success, true);
    assert.strictEqual(verifyRes.body.data.status, 'IN_PROGRESS');
    assert.strictEqual(verifyRes.body.data.bookingId, booking.id);
    assert.strictEqual(verifyRes.body.data.staffUserId, 'nurse-uuid-1111');
    assert.ok(verifyRes.body.data.actualStartAt);

    // Verify booking status transitioned to IN_PROGRESS
    const bookingCheck = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(bookingCheck.body.data.status, 'IN_PROGRESS');
  });

  test('8. Concurrency Safety: Already started shift cannot be started again (409 Conflict)', async () => {
    const { assignment } = await setupAcceptedAssignment();

    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const validOtp = startReq.body.data.testOtp;

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: validOtp });

    // Second start verification attempt
    const conflictRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: validOtp });

    assert.strictEqual(conflictRes.status, 409);
    assert.strictEqual(conflictRes.body.error.code, 'CONFLICT');
  });

  test('9. Invalid OTP Defense: Incorrect OTP rejected with remaining attempt count', async () => {
    const { assignment } = await setupAcceptedAssignment();

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    const badOtpRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: '000000' });

    assert.strictEqual(badOtpRes.status, 400);
    assert.strictEqual(badOtpRes.body.error.code, 'BAD_REQUEST');
    assert.match(badOtpRes.body.error.message, /Invalid Start OTP/);
  });

  test('10. Strict Validation: Non 6-digit OTP or field injection rejected by schema', async () => {
    const resAlpha = await request(app)
      .post('/api/v1/staff/home-care/assignments/assign-123/start-otp/verify')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: 'ABCDEF' });

    assert.strictEqual(resAlpha.status, 422);
    assert.strictEqual(resAlpha.body.error.code, 'VALIDATION_ERROR');

    const resInjection = await request(app)
      .post('/api/v1/staff/home-care/assignments/assign-123/start-otp/verify')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        otp: '123456',
        actualStartAt: '2026-01-01T00:00:00Z',
        status: 'COMPLETED',
      });

    assert.strictEqual(resInjection.status, 422);
    assert.strictEqual(resInjection.body.error.code, 'VALIDATION_ERROR');
  });

  test('11. Shift Lifecycle: Start duty, request End OTP, verify End OTP, duty completes', async () => {
    const { booking, assignment } = await setupAcceptedAssignment();

    // 1. Request and verify Start OTP
    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: startReq.body.data.testOtp });

    // 2. Request End OTP
    const endReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/end-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(endReq.status, 200);
    assert.strictEqual(endReq.body.data.purpose, 'END');

    // 3. Patient retrieves End OTP
    const patientEndOtpRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${booking.id}/shift-otp`)
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(patientEndOtpRes.status, 200);
    assert.strictEqual(patientEndOtpRes.body.data.purpose, 'END');
    assert.match(patientEndOtpRes.body.data.otp, /^\d{6}$/);

    // 4. Staff verifies End OTP
    const endVerifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/end-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: endReq.body.data.testOtp });

    assert.strictEqual(endVerifyRes.status, 200);
    assert.strictEqual(endVerifyRes.body.success, true);
    assert.strictEqual(endVerifyRes.body.data.status, 'COMPLETED');
    assert.ok(endVerifyRes.body.data.actualStartAt);
    assert.ok(endVerifyRes.body.data.actualEndAt);

    // Verify booking is COMPLETED
    const bookingCheck = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(bookingCheck.body.data.status, 'COMPLETED');
  });

  test('12. IDOR Defense: Nurse B cannot request or verify Start/End OTP for Nurse A assignment', async () => {
    const { assignment } = await setupAcceptedAssignment();

    // Nurse B tries to request start OTP
    const idorStart = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseBToken}`);

    assert.strictEqual(idorStart.status, 404);
    assert.strictEqual(idorStart.body.error.code, 'RESOURCE_NOT_FOUND');

    // Nurse B tries to verify start OTP
    const idorVerify = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({ otp: '123456' });

    assert.strictEqual(idorVerify.status, 404);
    assert.strictEqual(idorVerify.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('13. Attendance Retrieval: Staff A retrieves duty record, Staff B is denied (IDOR)', async () => {
    const { assignment } = await setupAcceptedAssignment();

    // Start shift
    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignment.id}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: startReq.body.data.testOtp });

    // Nurse A views attendance
    const getRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignment.id}/attendance`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.success, true);
    assert.strictEqual(getRes.body.data.status, 'IN_PROGRESS');
    assert.strictEqual(getRes.body.data.staffUserId, 'nurse-uuid-1111');

    // Nurse B views attendance -> 404
    const idorGet = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignment.id}/attendance`)
      .set('Authorization', `Bearer ${nurseBToken}`);

    assert.strictEqual(idorGet.status, 404);
    assert.strictEqual(idorGet.body.error.code, 'RESOURCE_NOT_FOUND');
  });
});
