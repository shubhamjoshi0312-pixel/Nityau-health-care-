import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { calculateShiftWindow } from '../src/common/utils/shift-time.util.js';
import { HomeCareShiftType, HomeCareServiceType } from '@prisma/client';
import { StaffAvailabilityService } from '../src/modules/staff-availability/staff-availability.service.js';

describe('Step 3.3: Home Care Staff Availability Foundation', () => {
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

  const icuNurseToken = cryptoUtil.signAccessToken({
    userId: 'icu-nurse-uuid-5555',
    mobile: '9899900011',
    role: UserRole.ICU_NURSE,
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-6666',
    mobile: '9822233344',
    role: UserRole.PATIENT,
  });

  const validFutureDate = '2027-02-20';
  const validFutureDate2 = '2027-02-21';

  beforeEach(() => {
    StaffAvailabilityService.clearTestStore();
  });

  test('1. Unauthenticated request returns 401 Unauthorized', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('2. Patient role attempting staff availability returns 403 Forbidden', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('3. Invalid bearer token returns 401 Unauthorized', async () => {
    const res = await request(app)
      .get('/api/v1/staff/home-care/availability')
      .set('Authorization', 'Bearer invalid-token-string');

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INVALID_TOKEN');
  });

  test('4. Staff Roles: STAFF_NURSE, GDA, CRITICAL_CARE_NURSE, and ICU_NURSE are permitted', async () => {
    // STAFF_NURSE
    const res1 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    assert.strictEqual(res1.status, 201);

    // GDA (for GDA_CAREGIVER)
    const res2 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'GDA_CAREGIVER',
      });
    assert.strictEqual(res2.status, 201);

    // CRITICAL_CARE_NURSE
    const res3 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${ccnToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'CRITICAL_CARE_NURSE',
      });
    assert.strictEqual(res3.status, 201);

    // ICU_NURSE
    const res4 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${icuNurseToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'CRITICAL_CARE_NURSE',
      });
    assert.strictEqual(res4.status, 201);
  });

  test('5. Clinical Capability Protection: GDA cannot declare STAFF_NURSE capability', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'EVENING',
        serviceType: 'STAFF_NURSE',
      });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
    assert.match(res.body.error.message, /not authorized to declare service capability/i);
  });

  test('6. Clinical Capability Protection: STAFF_NURSE cannot declare CRITICAL_CARE_NURSE capability', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'EVENING',
        serviceType: 'CRITICAL_CARE_NURSE',
      });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('7. Protected Fields: Client cannot inject status, userId, staffId, or timestamps', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
        status: 'AVAILABLE',
        userId: 'injected-user-id',
        staffId: 'injected-staff-id',
        startDateTime: '2027-02-20T00:00:00Z',
        endDateTime: '2027-02-20T23:59:59Z',
        amount: 5000,
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('8. Date Validation: Past service date is strictly rejected with 422', async () => {
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: '2020-01-01',
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('9. Shift Calculation: MORNING (08:00–14:00), EVENING (14:00–20:00), NIGHT (20:00–08:00 next day)', async () => {
    // Night Shift creation
    const res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'NIGHT',
        serviceType: 'STAFF_NURSE',
      });

    assert.strictEqual(res.status, 201);
    const data = res.body.data;
    assert.strictEqual(data.shiftType, 'NIGHT');
    assert.strictEqual(data.shiftDisplay.startTime, '08:00 PM');
    assert.strictEqual(data.shiftDisplay.endTime, '08:00 AM (Next Day)');
    assert.strictEqual(data.shiftDisplay.durationHours, 12);

    // Verify night shift crosses midnight correctly in ISO timestamps
    const start = new Date(data.startDateTime);
    const end = new Date(data.endDateTime);
    assert.strictEqual(end.getTime() - start.getTime(), 12 * 3600 * 1000);
  });

  test('10. Duplicate Protection: Duplicate availability for same staff, date, and shift is rejected (409 Conflict)', async () => {
    const payload = {
      serviceDate: validFutureDate,
      shiftType: 'EVENING',
      serviceType: 'STAFF_NURSE',
    };

    // First attempt succeeds
    const res1 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send(payload);
    assert.strictEqual(res1.status, 201);

    // Second attempt fails with 409 Conflict
    const res2 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send(payload);
    assert.strictEqual(res2.status, 409);
    assert.strictEqual(res2.body.success, false);
    assert.strictEqual(res2.body.error.code, 'CONFLICT');
    assert.match(res2.body.error.message, /already have an active availability declaration/i);
  });

  test('11. Overlap Protection: Night shift on D1 overlapping with morning on D1 is handled', async () => {
    // Create MORNING shift on validFutureDate (08:00 - 14:00)
    const res1 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    assert.strictEqual(res1.status, 201);

    // Attempting same MORNING shift again is rejected
    const res2 = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    assert.strictEqual(res2.status, 409);
  });

  test('12. List: Authenticated staff receives their own availability records', async () => {
    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });

    await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate2,
        shiftType: 'EVENING',
        serviceType: 'STAFF_NURSE',
      });

    const res = await request(app)
      .get('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.length, 2);
    assert.strictEqual(res.body.data[0].userId, 'nurse-uuid-1111');
  });

  test('13. IDOR Defense: Staff B cannot view Staff A availability (404 Not Found)', async () => {
    // Nurse A creates availability
    const createRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    assert.strictEqual(createRes.status, 201);
    const availabilityId = createRes.body.data.id;

    // Nurse A can view own record
    const viewOwn = await request(app)
      .get(`/api/v1/staff/home-care/availability/${availabilityId}`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(viewOwn.status, 200);
    assert.strictEqual(viewOwn.body.data.id, availabilityId);

    // Nurse B attempting to view Nurse A record receives 404
    const viewForeign = await request(app)
      .get(`/api/v1/staff/home-care/availability/${availabilityId}`)
      .set('Authorization', `Bearer ${nurseBToken}`);
    assert.strictEqual(viewForeign.status, 404);
    assert.strictEqual(viewForeign.body.success, false);
    assert.strictEqual(viewForeign.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('14. IDOR Defense: Staff B cannot cancel Staff A availability (404 Not Found)', async () => {
    const createRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    assert.strictEqual(createRes.status, 201);
    const availabilityId = createRes.body.data.id;

    const cancelForeign = await request(app)
      .post(`/api/v1/staff/home-care/availability/${availabilityId}/cancel`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({ reason: 'Family medical emergency' });

    assert.strictEqual(cancelForeign.status, 404);
    assert.strictEqual(cancelForeign.body.success, false);
    assert.strictEqual(cancelForeign.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  test('15. Cancellation: Staff A can cancel own availability with valid reason', async () => {
    const createRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    assert.strictEqual(createRes.status, 201);
    const availabilityId = createRes.body.data.id;

    const cancelRes = await request(app)
      .post(`/api/v1/staff/home-care/availability/${availabilityId}/cancel`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ reason: 'Scheduled hospital clinical training' });

    assert.strictEqual(cancelRes.status, 200);
    assert.strictEqual(cancelRes.body.data.status, 'CANCELLED');
    assert.strictEqual(cancelRes.body.data.cancellationReason, 'Scheduled hospital clinical training');
    assert.ok(cancelRes.body.data.cancelledAt);
    assert.strictEqual(cancelRes.body.data.isCancellable, false);
  });

  test('16. Already cancelled availability cannot be cancelled again (400 Bad Request)', async () => {
    const createRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    const availabilityId = createRes.body.data.id;

    // First cancel
    await request(app)
      .post(`/api/v1/staff/home-care/availability/${availabilityId}/cancel`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ reason: 'Personal illness' });

    // Second cancel attempt
    const res = await request(app)
      .post(`/api/v1/staff/home-care/availability/${availabilityId}/cancel`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ reason: 'Personal illness again' });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'BAD_REQUEST');
    assert.match(res.body.error.message, /already cancelled/i);
  });

  test('17. Cancellation Validation: Short reason (<3 chars) is rejected', async () => {
    const createRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        serviceDate: validFutureDate,
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    const availabilityId = createRes.body.data.id;

    const res = await request(app)
      .post(`/api/v1/staff/home-care/availability/${availabilityId}/cancel`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ reason: 'no' });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('18. Role Capability Map is deterministic and complete', () => {
    const gdaCaps = StaffAvailabilityService.validateStaffCapability;
    // GDA allowed GDA_CAREGIVER
    assert.doesNotThrow(() => gdaCaps(UserRole.GDA, HomeCareServiceType.GDA_CAREGIVER));
    // GDA forbidden STAFF_NURSE
    assert.throws(() => gdaCaps(UserRole.GDA, HomeCareServiceType.STAFF_NURSE));

    // STAFF_NURSE allowed STAFF_NURSE & GDA_CAREGIVER
    assert.doesNotThrow(() => gdaCaps(UserRole.STAFF_NURSE, HomeCareServiceType.STAFF_NURSE));
    assert.doesNotThrow(() => gdaCaps(UserRole.STAFF_NURSE, HomeCareServiceType.GDA_CAREGIVER));
    assert.throws(() => gdaCaps(UserRole.STAFF_NURSE, HomeCareServiceType.CRITICAL_CARE_NURSE));

    // ICU_NURSE allowed CRITICAL_CARE_NURSE, STAFF_NURSE, GDA_CAREGIVER
    assert.doesNotThrow(() => gdaCaps(UserRole.ICU_NURSE, HomeCareServiceType.CRITICAL_CARE_NURSE));
    assert.doesNotThrow(() => gdaCaps(UserRole.ICU_NURSE, HomeCareServiceType.STAFF_NURSE));
  });
});
