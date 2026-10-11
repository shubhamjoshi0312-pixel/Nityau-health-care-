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

describe('Step 3.6: Home Care Care-Task Foundation', () => {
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
    mobile: '9855566677',
    role: UserRole.GDA,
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

    // 3. Admin assigns Nurse A to booking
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

    // 5. Start shift attendance so that shift is IN_PROGRESS
    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const validOtp = startReq.body.data.testOtp;

    const verifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ otp: validOtp });
    assert.strictEqual(verifyRes.status, 200);
    assert.strictEqual(verifyRes.body.data.status, 'IN_PROGRESS');

    return { bookingId, assignmentId };
  }

  /**
   * Helper to set up an accepted home care booking & assignment for GDA
   */
  async function setupGdaAcceptedAssignment() {
    // 1. Patient creates booking for GDA
    const bookingRes = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceType: 'GDA_CAREGIVER',
        shiftType: 'MORNING',
        serviceDate: testDate,
        address: '202 Rose Villa, Sector 62',
        city: 'Noida',
        state: 'Uttar Pradesh',
        pincode: '201301',
      });
    assert.strictEqual(bookingRes.status, 201);
    const bookingId = bookingRes.body.data.id;

    // 2. GDA declares availability
    const availRes = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        serviceType: 'GDA_CAREGIVER',
        shiftType: 'MORNING',
        serviceDate: testDate,
      });
    assert.strictEqual(availRes.status, 201);
    const availabilityId = availRes.body.data.id;

    // 3. Admin assigns GDA to booking
    const assignRes = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        bookingId,
        staffUserId: 'gda-uuid-3333',
        availabilityId,
      });
    assert.strictEqual(assignRes.status, 201);
    const assignmentId = assignRes.body.data.id;

    // 4. GDA accepts assignment
    const acceptRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/accept`)
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({});
    assert.strictEqual(acceptRes.status, 200);

    // 5. Start shift attendance so that shift is IN_PROGRESS
    const startReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${gdaToken}`);
    const validOtp = startReq.body.data.testOtp;

    const verifyRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({ otp: validOtp });
    assert.strictEqual(verifyRes.status, 200);
    assert.strictEqual(verifyRes.body.data.status, 'IN_PROGRESS');

    return { bookingId, assignmentId };
  }

  // --------------------------------------------------------------------------
  // AUTHENTICATION & RBAC TESTS
  // --------------------------------------------------------------------------

  test('1. Authentication: Unauthenticated request to care tasks is rejected (401)', async () => {
    const res = await request(app).get('/api/v1/staff/home-care/assignments/assign-123/tasks');
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('2. Authorization: Non-staff role (PATIENT) accessing staff tasks endpoint returns 403', async () => {
    const res = await request(app)
      .get('/api/v1/staff/home-care/assignments/assign-123/tasks')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('3. Authorization: Non-patient role (STAFF_NURSE) accessing patient tasks endpoint returns 403', async () => {
    const res = await request(app)
      .get('/api/v1/patient/home-care/bookings/booking-123/tasks')
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  // --------------------------------------------------------------------------
  // TEMPLATE INITIALIZATION & TASK LISTING
  // --------------------------------------------------------------------------

  test('4. Standard Template: Nurse assignment initializes evidence-based clinical tasks', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const res = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(Array.isArray(res.body.data.tasks));
    assert.ok(res.body.data.tasks.length >= 5, 'Nurse should have at least 5 standard tasks');

    const summary = res.body.data.summary;
    assert.strictEqual(summary.total, res.body.data.tasks.length);
    assert.strictEqual(summary.pending, res.body.data.tasks.length);
    assert.strictEqual(summary.completed, 0);
    assert.strictEqual(summary.skipped, 0);
    assert.strictEqual(summary.completionPercentage, 0);
  });

  test('5. Task Details: Initialized tasks have formatted labels, categories, and PENDING status', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const res = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);

    assert.strictEqual(res.status, 200);
    const tasks = res.body.data.tasks;

    const vitalsTask = tasks.find((t: any) => t.category === 'VITAL_SIGNS');
    assert.ok(vitalsTask, 'Should contain a Vital Signs task');
    assert.strictEqual(vitalsTask.status, 'PENDING');
    assert.strictEqual(vitalsTask.statusLabel, 'Pending');
    assert.strictEqual(vitalsTask.categoryLabel, 'Vital Signs');
    assert.ok(vitalsTask.priorityLabel.includes('Priority'));

    const medTask = tasks.find((t: any) => t.category === 'MEDICATION');
    assert.ok(medTask, 'Should contain a Medication task');
    assert.strictEqual(medTask.requiresNurse, true, 'Medication task requires nurse');
  });

  // --------------------------------------------------------------------------
  // CUSTOM TASK CREATION & VALIDATION
  // --------------------------------------------------------------------------

  test('6. Custom Task: Nurse can create custom care task', async () => {
    const { assignmentId, bookingId } = await setupAcceptedAssignment();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        title: 'Check Right Arm Dressing',
        description: 'Inspect surgical dressing on right forearm for oozing or redness',
        category: 'WOUND_CARE',
        priority: 'HIGH',
        requiresNurse: true,
        scheduledTime: '11:00 AM',
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.title, 'Check Right Arm Dressing');
    assert.strictEqual(res.body.data.category, 'WOUND_CARE');
    assert.strictEqual(res.body.data.priority, 'HIGH');
    assert.strictEqual(res.body.data.status, 'PENDING');
    assert.strictEqual(res.body.data.requiresNurse, true);
    assert.strictEqual(res.body.data.bookingId, bookingId);
  });

  test('7. Validation: Custom task rejects short title (<3 chars)', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        title: 'AB',
        category: 'HYGIENE_CARE',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('8. Validation: Custom task rejects invalid category enum', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        title: 'Random non-medical action',
        category: 'INVALID_CATEGORY',
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  // --------------------------------------------------------------------------
  // ROLE CAPABILITY & GDA CLINICAL RESTRICTIONS
  // --------------------------------------------------------------------------

  test('9. Role Capability: GDA cannot create clinical task requiring registered nurse (403)', async () => {
    const { assignmentId } = await setupGdaAcceptedAssignment();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        title: 'Intravenous Cannula Flushing',
        category: 'MEDICATION',
        requiresNurse: true,
      });

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'FORBIDDEN');
  });

  test('10. Role Capability: GDA can create non-clinical grooming/mobility task (201)', async () => {
    const { assignmentId } = await setupGdaAcceptedAssignment();

    const res = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        title: 'Evening Walking Assistance in Garden',
        category: 'MOBILITY',
        requiresNurse: false,
        priority: 'MEDIUM',
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.title, 'Evening Walking Assistance in Garden');
    assert.strictEqual(res.body.data.requiresNurse, false);
  });

  // --------------------------------------------------------------------------
  // TASK STATUS WORKFLOW & DOUBLE COMPLETION DEFENSE
  // --------------------------------------------------------------------------

  test('11. Status Transition: Nurse can transition task to IN_PROGRESS', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[0];

    const patchRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        status: 'IN_PROGRESS',
      });

    assert.strictEqual(patchRes.status, 200);
    assert.strictEqual(patchRes.body.data.status, 'IN_PROGRESS');
    assert.strictEqual(patchRes.body.data.statusLabel, 'In Progress');
    assert.ok(patchRes.body.data.startedAt, 'startedAt should be set');
  });

  test('12. Completion: Nurse completes task with clinical completion notes', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[0];

    const completeRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        status: 'COMPLETED',
        completionNotes: 'BP 120/80 mmHg, Pulse 72 bpm, SpO2 99%, Afebrile. Patient stable.',
      });

    assert.strictEqual(completeRes.status, 200);
    assert.strictEqual(completeRes.body.data.status, 'COMPLETED');
    assert.strictEqual(completeRes.body.data.statusLabel, 'Completed');
    assert.ok(completeRes.body.data.completedAt, 'completedAt must be populated');
    assert.strictEqual(completeRes.body.data.completedByUserId, 'nurse-uuid-1111');
    assert.ok(completeRes.body.data.completionNotes.includes('BP 120/80'));

    // Verify summary updated
    const updatedList = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    assert.strictEqual(updatedList.body.data.summary.completed, 1);
    assert.ok(updatedList.body.data.summary.completionPercentage > 0);
  });

  test('13. Role Defense: GDA cannot complete a clinical task that requires nurse (403)', async () => {
    const { assignmentId, bookingId } = await setupGdaAcceptedAssignment();

    // Create a task requiring nurse on this booking/assignment in test store
    const clinicalTaskId = 'clinical-task-requiring-nurse-999';
    HomeCareCareTaskService.getTestStore().set(clinicalTaskId, {
      id: clinicalTaskId,
      bookingId,
      assignmentId,
      attendanceId: null,
      title: 'Administer Scheduled Intravenous Medications',
      description: 'Check prescription and administer IV doses aseptically',
      category: 'MEDICATION',
      priority: 'CRITICAL',
      status: 'PENDING',
      requiresNurse: true,
      scheduledTime: '10:00 AM',
      startedAt: null,
      completedAt: null,
      completedByUserId: null,
      completionNotes: null,
      skippedReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // GDA attempts to mark it COMPLETED
    const gdaAttempt = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${clinicalTaskId}/status`)
      .set('Authorization', `Bearer ${gdaToken}`)
      .send({
        status: 'COMPLETED',
        completionNotes: 'GDA trying to administer meds',
      });

    assert.strictEqual(gdaAttempt.status, 403);
    assert.strictEqual(gdaAttempt.body.error.code, 'FORBIDDEN');
  });

  test('14. Double Completion Defense: Completing already completed task returns 409 Conflict', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[0];

    // First completion
    await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ status: 'COMPLETED', completionNotes: 'First pass completion' });

    // Second completion attempt
    const secondRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ status: 'COMPLETED', completionNotes: 'Duplicate pass' });

    assert.strictEqual(secondRes.status, 409);
    assert.strictEqual(secondRes.body.error.code, 'CONFLICT');
  });

  test('15. Modifying Completed Task Defense: Cannot alter already completed task (400)', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[0];

    // Complete task
    await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ status: 'COMPLETED' });

    // Attempt to revert to PENDING
    const revertRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ status: 'PENDING' });

    assert.strictEqual(revertRes.status, 400);
    assert.strictEqual(revertRes.body.error.code, 'BAD_REQUEST');
  });

  // --------------------------------------------------------------------------
  // SKIPPED TASKS & REASON VALIDATION
  // --------------------------------------------------------------------------

  test('16. Skipped Task Validation: Skipping without reason or short reason is rejected (400)', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[0];

    // Attempt skip with no reason
    const noReasonRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ status: 'SKIPPED' });

    assert.strictEqual(noReasonRes.status, 400);

    // Attempt skip with 1 char reason
    const shortReasonRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ status: 'SKIPPED', skippedReason: 'N' });

    assert.strictEqual(shortReasonRes.status, 400);
  });

  test('17. Skipped Task: Nurse can skip task with valid clinical justification', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[1];

    const skipRes = await request(app)
      .patch(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/status`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({
        status: 'SKIPPED',
        skippedReason: 'Patient was sleeping peacefully; physician advised not to wake for non-critical routine',
      });

    assert.strictEqual(skipRes.status, 200);
    assert.strictEqual(skipRes.body.data.status, 'SKIPPED');
    assert.strictEqual(skipRes.body.data.statusLabel, 'Skipped');
    assert.ok(skipRes.body.data.skippedReason.includes('Patient was sleeping'));
  });

  // --------------------------------------------------------------------------
  // CONVENIENCE ENDPOINTS (COMPLETE & SKIP)
  // --------------------------------------------------------------------------

  test('18. Convenience Endpoints: Dedicated complete and skip endpoints function correctly', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const taskA = listRes.body.data.tasks[0];
    const taskB = listRes.body.data.tasks[1];

    // 1. Complete endpoint
    const compRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskA.id}/complete`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ completionNotes: 'Completed via convenience action' });

    assert.strictEqual(compRes.status, 200);
    assert.strictEqual(compRes.body.data.status, 'COMPLETED');

    // 2. Skip endpoint
    const skipRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${taskB.id}/skip`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ skippedReason: 'Care plan adjusted by family consent' });

    assert.strictEqual(skipRes.status, 200);
    assert.strictEqual(skipRes.body.data.status, 'SKIPPED');
  });

  // --------------------------------------------------------------------------
  // IDOR DEFENSE & ACCESS CONTROL
  // --------------------------------------------------------------------------

  test('19. IDOR Defense: Staff B cannot view or modify Staff A assignment tasks (404)', async () => {
    const { assignmentId } = await setupAcceptedAssignment();

    // Staff B attempts to list Staff A tasks
    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseBToken}`);

    assert.strictEqual(listRes.status, 404);
    assert.strictEqual(listRes.body.error.code, 'RESOURCE_NOT_FOUND');

    // Staff B attempts to create task on Staff A assignment
    const createRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseBToken}`)
      .send({ title: 'Unauthorized Task' });

    assert.strictEqual(createRes.status, 404);
  });

  test('20. IDOR Defense: Patient B cannot view Patient A care tasks (404)', async () => {
    const { bookingId } = await setupAcceptedAssignment();

    const res = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}/tasks`)
      .set('Authorization', `Bearer ${patientBToken}`);

    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.body.error.code, 'RESOURCE_NOT_FOUND');
  });

  // --------------------------------------------------------------------------
  // PATIENT VIEW & TRANSPARENCY
  // --------------------------------------------------------------------------

  test('21. Patient View: Patient can track care tasks and completion progress in real-time', async () => {
    const { assignmentId, bookingId } = await setupAcceptedAssignment();

    // Nurse completes 1 task
    const listRes = await request(app)
      .get(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks`)
      .set('Authorization', `Bearer ${nurseAToken}`);
    const task = listRes.body.data.tasks[0];

    await request(app)
      .post(`/api/v1/staff/home-care/assignments/${assignmentId}/tasks/${task.id}/complete`)
      .set('Authorization', `Bearer ${nurseAToken}`)
      .send({ completionNotes: 'Vitals checked and recorded: normal limits' });

    // Patient views tasks
    const patientViewRes = await request(app)
      .get(`/api/v1/patient/home-care/bookings/${bookingId}/tasks`)
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(patientViewRes.status, 200);
    assert.strictEqual(patientViewRes.body.success, true);
    assert.strictEqual(patientViewRes.body.data.bookingId, bookingId);
    assert.ok(Array.isArray(patientViewRes.body.data.tasks));

    const completedTask = patientViewRes.body.data.tasks.find((t: any) => t.id === task.id);
    assert.strictEqual(completedTask.status, 'COMPLETED');
    assert.strictEqual(completedTask.completionNotes, 'Vitals checked and recorded: normal limits');
    assert.strictEqual(patientViewRes.body.data.summary.completed, 1);
  });
});
