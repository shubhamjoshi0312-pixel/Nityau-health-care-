import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { HomeCareService } from '../src/modules/home-care/home-care.service.js';
import { StaffAvailabilityService } from '../src/modules/staff-availability/staff-availability.service.js';
import { HomeCareAssignmentService } from '../src/modules/home-care-assignment/home-care-assignment.service.js';

describe('Step 3.4: Home Care Staff Matching & Assignment Foundation', () => {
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

  const gdaToken = cryptoUtil.signAccessToken({
    userId: 'gda-uuid-3333',
    mobile: '9877788899',
    role: UserRole.GDA,
  });

  const ccnToken = cryptoUtil.signAccessToken({
    userId: 'ccn-uuid-4444',
    mobile: '9888899900',
    role: UserRole.CRITICAL_CARE_NURSE,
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

  const testDate = '2027-03-15';
  const otherDate = '2027-03-16';

  beforeEach(() => {
    HomeCareService.clearTestStore();
    StaffAvailabilityService.clearTestStore();
    HomeCareAssignmentService.clearTestStore();
  });

  test('1. Unauthenticated request to matching returns 401 Unauthorized', async () => {
    const res = await request(app).get('/api/v1/staff/home-care/matching/booking-123');

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('2. Patient role attempting staff matching or assignments returns 403 Forbidden', async () => {
    const resMatching = await request(app)
      .get('/api/v1/staff/home-care/matching/booking-123')
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(resMatching.status, 403);
    assert.strictEqual(resMatching.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    const resAssignments = await request(app)
      .get('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(resAssignments.status, 403);
    assert.strictEqual(resAssignments.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('3. Candidate Matching: Identifies eligible staff by shift, date, and capability', async () => {
    // 1. Create a patient booking for STAFF_NURSE, MORNING shift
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

    // 2. Nurse A declares MORNING availability for testDate
    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });

    // 3. GDA declares MORNING availability for testDate (not capable of STAFF_NURSE)
    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        serviceType: 'GDA_CAREGIVER',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });

    // 4. Critical Care Nurse declares MORNING availability for testDate (capable of STAFF_NURSE)
    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${ccnToken}`)
      .send({
        serviceType: 'CRITICAL_CARE_NURSE',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });

    // 5. Query matching endpoint
    const matchRes = await request(app)
      .get(`/api/v1/staff/home-care/matching/${bookingId}`)
      .set('Authorization', `Bearer ${opsAdminToken}`);

    assert.strictEqual(matchRes.status, 200);
    assert.strictEqual(matchRes.body.success, true);
    assert.strictEqual(matchRes.body.data.booking.bookingId, bookingId);

    // Candidates should include Nurse A and CCN, but NOT GDA
    const candidates = matchRes.body.data.candidates;
    const staffIds = candidates.map((c: any) => c.staffUserId);

    assert.ok(staffIds.includes('nurse-uuid-1111'), 'Nurse A should be eligible');
    assert.ok(staffIds.includes('ccn-uuid-4444'), 'CCN should be eligible');
    assert.ok(!staffIds.includes('gda-uuid-3333'), 'GDA should NOT be eligible for Staff Nurse booking');
    assert.strictEqual(matchRes.body.data.totalEligible, 2);
  });

  test('4. Date and Shift Mismatch: Staff on different date/shift does not match', async () => {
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

    // Nurse A is available on a DIFFERENT date
    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: otherDate,
      });

    // Nurse B is available on the same date but EVENING shift
    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'EVENING',
        serviceDate: testDate,
      });

    const matchRes = await request(app)
      .get(`/api/v1/staff/home-care/matching/${bookingId}`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(matchRes.status, 200);
    assert.strictEqual(matchRes.body.data.totalEligible, 0);
    assert.strictEqual(matchRes.body.data.candidates.length, 0);
  });

  test('5. Non-existent booking returns 404 Not Found on matching', async () => {
    const res = await request(app)
      .get('/api/v1/staff/home-care/matching/non-existent-booking-uuid')
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('6. Assignment Creation: Creates offer in OFFERED status', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    assert.strictEqual(assignRes.status, 201);
    assert.strictEqual(assignRes.body.success, true);
    assert.strictEqual(assignRes.body.data.status, 'OFFERED');
    assert.strictEqual(assignRes.body.data.staffUserId, 'nurse-uuid-1111');
    assert.strictEqual(assignRes.body.data.bookingId, bookingId);
    assert.ok(assignRes.body.data.assignedAt);
  });

  test('7. Duplicate Offer: Cannot create duplicate active offer for same staff & booking', async () => {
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

    await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    // Duplicate creation
    const dupRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    assert.strictEqual(dupRes.status, 409);
    assert.strictEqual(dupRes.body.error.code, 'CONFLICT');
  });

  test('8. Strict Validation: Protected fields cannot be injected during assignment creation', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId: 'some-booking-id',
        staffUserId: 'nurse-uuid-1111',
        status: 'ACCEPTED', // Protected field injection attempt
        assignedAt: '2026-01-01T00:00:00Z',
        paymentAmount: 50000,
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('9. Staff Accept: Authenticated staff member accepts their own assignment', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    const assignmentId = assignRes.body.data.id;

    // Nurse A accepts their assignment
    const acceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(acceptRes.status, 200);
    assert.strictEqual(acceptRes.body.success, true);
    assert.strictEqual(acceptRes.body.data.status, 'ACCEPTED');
    assert.ok(acceptRes.body.data.acceptedAt);
  });

  test('10. Concurrency Safety: Already accepted assignment cannot be accepted again (409 Conflict)', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    const assignmentId = assignRes.body.data.id;

    // First accept
    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    // Second accept attempt
    const secondAcceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(secondAcceptRes.status, 409);
    assert.strictEqual(secondAcceptRes.body.error.code, 'CONFLICT');
  });

  test('11. IDOR Defense: Staff B cannot accept Staff A assignment (404 Not Found)', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111', // Belongs to Nurse A
      });

    const assignmentId = assignRes.body.data.id;

    // Nurse B attempts to accept Nurse A's assignment
    const idorRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${nurseBToken}`);

    assert.strictEqual(idorRes.status, 404);
    assert.strictEqual(idorRes.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('12. Staff Reject: Authenticated staff member rejects offer with valid reason', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    const assignmentId = assignRes.body.data.id;

    // Nurse A rejects with reason
    const rejectRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/reject`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        rejectionReason: 'Emergency hospital overtime called by primary nursing superintendent',
      });

    assert.strictEqual(rejectRes.status, 200);
    assert.strictEqual(rejectRes.body.success, true);
    assert.strictEqual(rejectRes.body.data.status, 'REJECTED');
    assert.ok(rejectRes.body.data.rejectedAt);
  });

  test('13. Rejection Validation: Short reason (<3 chars) is rejected', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/assignments/any-id/reject')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        rejectionReason: 'No', // < 3 characters
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('14. IDOR Defense: Staff B cannot reject Staff A assignment (404 Not Found)', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    const assignmentId = assignRes.body.data.id;

    // Nurse B tries to reject Nurse A assignment
    const idorRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/reject`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({
        rejectionReason: 'Unauthorized intervention attempt',
      });

    assert.strictEqual(idorRes.status, 404);
    assert.strictEqual(idorRes.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('15. IDOR Defense: Staff B cannot view Staff A assignment details (404 Not Found)', async () => {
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

    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    const assignmentId = assignRes.body.data.id;

    // Nurse B tries to view Nurse A assignment
    const viewRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${nurseBToken}`);

    assert.strictEqual(viewRes.status, 404);
    assert.strictEqual(viewRes.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('16. List: Authenticated staff receives strictly their own assignments', async () => {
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

    // Assign to Nurse A
    await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'nurse-uuid-1111',
      });

    // Nurse A list
    const listNurseA = await request(app)
      .get('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(listNurseA.status, 200);
    assert.strictEqual(listNurseA.body.data.length, 1);
    assert.strictEqual(listNurseA.body.data[0].staffUserId, 'nurse-uuid-1111');

    // Nurse B list should be empty
    const listNurseB = await request(app)
      .get('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${nurseBToken}`);

    assert.strictEqual(listNurseB.status, 200);
    assert.strictEqual(listNurseB.body.data.length, 0);
  });
});
