import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { generateBookingReference } from '../src/common/utils/booking-reference.util.js';
import { calculateShiftWindow, getTodayDateStringIST } from '../src/common/utils/shift-time.util.js';
import { HomeCareShiftType, HomeCareServiceType } from '@prisma/client';
import { HomeCareService } from '../src/modules/home-care/home-care.service.js';

describe('Step 3.2: Home Care Booking Foundation', () => {
  const app = createApp();

  // Test Tokens
  const patientAToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-1111',
    mobile: '9811122233',
    role: UserRole.PATIENT,
  });

  const patientBToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-2222',
    mobile: '9844455566',
    role: UserRole.PATIENT,
  });

  const nurseToken = cryptoUtil.signAccessToken({
    userId: 'nurse-uuid-3333',
    mobile: '9877788899',
    role: UserRole.STAFF_NURSE,
  });

  const validFutureDate = '2027-01-15';

  const validPayload = {
    serviceType: 'STAFF_NURSE',
    shiftType: 'MORNING',
    serviceDate: validFutureDate,
    address: 'Flat 302, Green Meadows, Sector 45',
    landmark: 'Near City Hospital',
    city: 'Noida',
    state: 'Uttar Pradesh',
    pincode: '201303',
    patientNotes: 'Post-operative dressing and vital monitoring needed',
    careRequirements: 'Experienced in aseptic dressing changes',
  };

  beforeEach(() => {
    HomeCareService.clearTestStore();
  });

  test('1. Unauthenticated booking creation returns 401 Unauthorized', async () => {
    const res = await request(app).post('/api/v1/patient/home-care/bookings').send(validPayload);

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('2. Staff token attempting booking creation returns 403 Forbidden', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${nurseToken}`)
      .send(validPayload);

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('3. Authenticated patient successfully creates booking request (201 Created)', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send(validPayload);

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.data.id);
    assert.match(res.body.data.bookingReference, /^NA-HC-[2-9A-HJ-NP-Z]{8}$/);
    assert.strictEqual(res.body.data.serviceType, 'STAFF_NURSE');
    assert.strictEqual(res.body.data.shiftType, 'MORNING');
    assert.strictEqual(res.body.data.status, 'REQUESTED');
    assert.strictEqual(res.body.data.statusLabel, 'Booking Requested');
    assert.strictEqual(res.body.data.address.city, 'Noida');
    assert.strictEqual(res.body.data.address.pincode, '201303');
    assert.strictEqual(res.body.data.shiftDisplay.durationHours, 6);
  });

  test('4. Patient ID cannot be injected from client body (strict validation -> 422)', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        patientId: 'injected-patient-id',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('5. Booking status cannot be injected from client body (strict validation -> 422)', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        status: 'PAID',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('6. Assigned staff cannot be injected from client body (strict validation -> 422)', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        assignedStaffId: 'staff-999',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('7. Payment amount cannot be injected from client body (strict validation -> 422)', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        amount: 5000,
        totalAmountPaisa: 500000,
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('8. Invalid service type is rejected with 422', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        serviceType: 'DOCTOR', // DOCTOR is web portal only, not a home care service type
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('9. Invalid shift type is rejected with 422', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        shiftType: 'CUSTOM_24H',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('10. Invalid Indian pincode is rejected with 422', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        pincode: '012345', // Indian PIN codes do not start with 0
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('11. Past service date is rejected with 422', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        serviceDate: '2020-01-01',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('12. Night shift calculation accurately crosses midnight and computes 12 hours duration', () => {
    const nightWindow = calculateShiftWindow('2026-11-10', HomeCareShiftType.NIGHT);

    assert.strictEqual(nightWindow.durationHours, 12);
    assert.strictEqual(nightWindow.istDisplayStart, '08:00 PM');
    assert.strictEqual(nightWindow.istDisplayEnd, '08:00 AM (Next Day)');

    // Start time: 2026-11-10 20:00:00+05:30 -> UTC 14:30:00
    assert.strictEqual(nightWindow.startDateTime.toISOString(), '2026-11-10T14:30:00.000Z');

    // End time: 2026-11-11 08:00:00+05:30 -> UTC 02:30:00 on the NEXT DAY
    assert.strictEqual(nightWindow.endDateTime.toISOString(), '2026-11-11T02:30:00.000Z');

    const durationMs = nightWindow.endDateTime.getTime() - nightWindow.startDateTime.getTime();
    assert.strictEqual(durationMs, 12 * 60 * 60 * 1000);
  });

  test('13. Booking retrieval returns only the authenticated patient bookings', async () => {
    // Patient A creates booking
    const createRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send(validPayload);

    const bookingId = createRes.body.data.id;

    // Patient A lists bookings
    const listRes = await request(app)
      .get('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`);

    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.body.success, true);
    assert.strictEqual(listRes.body.data.length, 1);
    assert.strictEqual(listRes.body.data[0].id, bookingId);

    // Patient A gets single booking
    const getRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${patientAToken}`);

    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.data.id, bookingId);
  });

  test('14. Multi-Tenant IDOR: Patient A cannot retrieve Patient B booking', async () => {
    // Patient B creates a booking
    const bRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientBToken}`)
      .send({
        ...validPayload,
        city: 'Mumbai',
        pincode: '400001',
      });

    const bBookingId = bRes.body.data.id;

    // Patient A attempts to retrieve Patient B's booking
    const aRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bBookingId}`)
      .set('Authorization', `Bearer ${patientAToken}`);

    assert.strictEqual(aRes.status, 404);
    assert.strictEqual(aRes.body.success, false);
    assert.strictEqual(aRes.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('15. Patient can cancel own booking with valid reason, Patient B cannot cancel it', async () => {
    const createRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send(validPayload);

    const bookingId = createRes.body.data.id;

    // Patient B tries to cancel Patient A's booking -> 404
    const bCancelRes = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${patientBToken}`)
      .send({ reason: 'Malicious cancellation attempt' });

    assert.strictEqual(bCancelRes.status, 404);

    // Patient A cancels own booking -> 200
    const aCancelRes = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ reason: 'Family member recovered, care no longer required' });

    assert.strictEqual(aCancelRes.status, 200);
    assert.strictEqual(aCancelRes.body.success, true);
    assert.strictEqual(aCancelRes.body.data.status, 'CANCELLED');
    assert.strictEqual(aCancelRes.body.data.statusLabel, 'Cancelled');
    assert.strictEqual(
      aCancelRes.body.data.cancellationReason,
      'Family member recovered, care no longer required'
    );
    assert.strictEqual(aCancelRes.body.data.isCancellable, false);
  });

  test('16. Already cancelled booking cannot be cancelled again (400 Bad Request)', async () => {
    const createRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send(validPayload);

    const bookingId = createRes.body.data.id;

    // First cancel succeeds
    await request(app)
      .post(`/api/v1/patient/home-care/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ reason: 'Initial valid cancellation' });

    // Second cancel fails with 400
    const repeatRes = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ reason: 'Repeat cancellation' });

    assert.strictEqual(repeatRes.status, 400);
    assert.strictEqual(repeatRes.body.success, false);
    assert.strictEqual(repeatRes.body.error.code, 'BAD_REQUEST');
  });

  test('17. Booking Reference generator produces unique, non-sequential NA-HC-XXXXXXXX identifiers', () => {
    const samples = Array.from({ length: 30 }, () => generateBookingReference());
    const uniqueSet = new Set(samples);

    assert.strictEqual(uniqueSet.size, 30, 'All generated references must be unique');

    for (const ref of samples) {
      assert.match(ref, /^NA-HC-[2-9A-HJ-NP-Z]{8}$/);
      assert.strictEqual(ref.length, 14); // 'NA-HC-' (6) + 8 = 14
      // No current year or month embedded
      const currentYear = new Date().getFullYear().toString();
      assert.strictEqual(ref.includes(currentYear), false);
    }
  });

  test('18. Unexpected arbitrary fields in booking body are rejected by strict validation', async () => {
    const res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        ...validPayload,
        customPrice: 1000,
        discountCode: 'FREECARE',
        internalFlag: true,
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });
});
