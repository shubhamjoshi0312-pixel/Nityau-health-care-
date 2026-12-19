import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { authRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import { auditService } from '../src/common/services/audit.service.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Phase 10A: Admin Operations API, Bootstrap, Booking Queue, User Status & Audit Logs [IN_MEMORY_ADAPTER]', () => {
  const app = createApp();
  const VALID_BOOTSTRAP_TOKEN = 'adm_boot_9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a';

  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    authRateLimiter.resetForTests();
    auditService.clearTestStore();
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
  });

  afterEach(() => {
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
  });

  async function bootstrapAndLoginSuperAdmin(): Promise<{
    superAdminToken: string;
    superAdminId: string;
  }> {
    process.env.ADMIN_BOOTSTRAP_TOKEN = VALID_BOOTSTRAP_TOKEN;
    const bootRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        mobile: '9900000001',
        password: 'SuperAdminPassword123!',
        fullName: 'Chief Super Admin',
      });
    assert.strictEqual(bootRes.status, 201);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000001',
      password: 'SuperAdminPassword123!',
    });
    assert.strictEqual(loginRes.status, 200);
    return {
      superAdminToken: loginRes.body.data.accessToken,
      superAdminId: loginRes.body.data.user.id,
    };
  }

  // ===========================================================================
  // 1. SECURE ADMIN BOOTSTRAP (FAIL-CLOSED, CONSTANT-TIME TOKEN, SINGLE-USE LOCK)
  // ===========================================================================

  test('Bootstrap 1: fails closed with 503 when ADMIN_BOOTSTRAP_TOKEN is unconfigured, short, or placeholder', async () => {
    // 1. Unset token -> 503
    const unsetRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        mobile: '9900000001',
        password: 'SuperAdminPassword123!',
        fullName: 'Initial Super Admin',
      });
    assert.strictEqual(unsetRes.status, 503);
    assert.strictEqual(unsetRes.body.error.code, 'SERVICE_UNAVAILABLE');

    // 2. Short token (< 32 chars) -> 503
    process.env.ADMIN_BOOTSTRAP_TOKEN = 'too-short-bootstrap-token';
    const shortRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', 'too-short-bootstrap-token')
      .send({
        mobile: '9900000001',
        password: 'SuperAdminPassword123!',
        fullName: 'Initial Super Admin',
      });
    assert.strictEqual(shortRes.status, 503);

    // 3. Placeholder token -> 503
    process.env.ADMIN_BOOTSTRAP_TOKEN = 'placeholder_admin_bootstrap_token_32chars_long';
    const placeholderRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', 'placeholder_admin_bootstrap_token_32chars_long')
      .send({
        mobile: '9900000001',
        password: 'SuperAdminPassword123!',
        fullName: 'Initial Super Admin',
      });
    assert.strictEqual(placeholderRes.status, 503);
  });

  test('Bootstrap 2: rejects invalid X-Admin-Bootstrap-Token with 403, succeeds once, and locks permanently with 409 afterward', async () => {
    process.env.ADMIN_BOOTSTRAP_TOKEN = VALID_BOOTSTRAP_TOKEN;

    // 1. Wrong bootstrap token -> 403 Forbidden + audit log
    const wrongTokenRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', 'wrong_token_9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a')
      .send({
        mobile: '9900000001',
        password: 'SuperAdminPassword123!',
        fullName: 'Initial Super Admin',
      });
    assert.strictEqual(wrongTokenRes.status, 403);
    assert.strictEqual(wrongTokenRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 2. Valid first-time bootstrap -> 201 Created, scrypt hashed, no passwordHash in response
    const firstBootRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        mobile: '9900000001',
        password: 'SuperAdminPassword123!',
        fullName: 'Initial Super Admin',
      });
    assert.strictEqual(firstBootRes.status, 201);
    assert.strictEqual(firstBootRes.body.data.role, UserRole.SUPER_ADMIN);
    assert.strictEqual(firstBootRes.body.data.mobile, '9900000001');
    assert.strictEqual(firstBootRes.body.data.isActive, true);
    assert.strictEqual(firstBootRes.body.data.passwordHash, undefined);
    assert.strictEqual(firstBootRes.body.data.passwordSalt, undefined);

    const dbAdmin = await prisma.user.findUnique({ where: { mobile: '9900000001' } });
    assert.ok(dbAdmin);
    assert.notStrictEqual(dbAdmin.passwordHash, 'SuperAdminPassword123!');
    assert.strictEqual(dbAdmin.passwordHash.length, 128);

    // 3. Second bootstrap attempt must fail with 409 CONFLICT (single-use lock)
    const secondBootRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        mobile: '9900000002',
        password: 'SecondSuperAdmin123!',
        fullName: 'Second Super Admin',
      });
    assert.strictEqual(secondBootRes.status, 409);
    assert.strictEqual(secondBootRes.body.error.code, 'CONFLICT');
  });

  // ===========================================================================
  // 2. SUPER_ADMIN USER PROVISIONING & RBAC BOUNDARIES
  // ===========================================================================

  test('User Provisioning & RBAC: SUPER_ADMIN can create provider and delegated admin accounts, while non-SUPER_ADMIN roles are blocked with 403', async () => {
    const { superAdminToken } = await bootstrapAndLoginSuperAdmin();

    // 1. SUPER_ADMIN creates an OPERATIONS_ADMIN
    const createOpsRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobile: '9900000010',
        password: 'OpsAdminPassword123!',
        fullName: 'Todabhim Ops Coordinator',
        role: UserRole.OPERATIONS_ADMIN,
      });
    assert.strictEqual(createOpsRes.status, 201);
    assert.strictEqual(createOpsRes.body.data.role, UserRole.OPERATIONS_ADMIN);
    assert.strictEqual(createOpsRes.body.data.passwordHash, undefined);

    // SUPER_ADMIN provisions provider accounts; public self-registration cannot create them.
    const createDoctorRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobile: '9900000013',
        password: 'DoctorProvider123!',
        fullName: 'Owner Created Doctor',
        role: UserRole.DOCTOR,
      });
    assert.strictEqual(createDoctorRes.status, 201);
    assert.strictEqual(createDoctorRes.body.data.role, UserRole.DOCTOR);
    assert.strictEqual(createDoctorRes.body.data.passwordHash, undefined);

    // The one-time bootstrap is the only path that may create a SUPER_ADMIN.
    const createSecondSuperAdmin = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobile: '9900000012',
        password: 'SecondSuperAdmin123!',
        fullName: 'Unapproved Second Super Admin',
        role: UserRole.SUPER_ADMIN,
      });
    assert.strictEqual(createSecondSuperAdmin.status, 422);
    assert.strictEqual(createSecondSuperAdmin.body.error.code, 'VALIDATION_ERROR');

    // 2. Login as the newly provisioned OPERATIONS_ADMIN
    const opsLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000010',
      password: 'OpsAdminPassword123!',
    });
    assert.strictEqual(opsLogin.status, 200);
    const opsToken = opsLogin.body.data.accessToken;

    // 3. OPERATIONS_ADMIN attempting to call POST /api/v1/admin/users must be blocked with 403
    const opsCreateAttempt = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        mobile: '9900000011',
        password: 'AnotherAdminPass123!',
        fullName: 'Unauthorized Admin Creation',
        role: UserRole.SUPPORT_ADMIN,
      });
    assert.strictEqual(opsCreateAttempt.status, 403);
    assert.strictEqual(opsCreateAttempt.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 4. Register a regular PATIENT and verify 403 on all /api/v1/admin/* endpoints
    const patReg = await request(app).post('/api/v1/auth/register').send({
      mobile: '9812345670',
      password: 'PatientPassword123',
      fullName: 'Ramesh Meena',
    });
    const patToken = patReg.body.data.accessToken;

    const patListUsers = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${patToken}`);
    assert.strictEqual(patListUsers.status, 403);

    const patBookingQueue = await request(app)
      .get('/api/v1/admin/home-care/bookings')
      .set('Authorization', `Bearer ${patToken}`);
    assert.strictEqual(patBookingQueue.status, 403);

    const patAuditLogs = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${patToken}`);
    assert.strictEqual(patAuditLogs.status, 403);
  });

  // ===========================================================================
  // 3. PAGINATED ADMIN HOME-CARE BOOKING QUEUE & DISPATCH DETAIL
  // ===========================================================================

  test('Booking Queue: OPERATIONS_ADMIN can list, paginate, and filter global home-care bookings and view dispatch details', async () => {
    const { superAdminToken } = await bootstrapAndLoginSuperAdmin();

    // Provision an OPERATIONS_ADMIN
    await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobile: '9900000020',
        password: 'OpsQueuePassword123!',
        fullName: 'Dispatch Coordinator',
        role: UserRole.OPERATIONS_ADMIN,
      });
    const opsLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000020',
      password: 'OpsQueuePassword123!',
    });
    const opsToken = opsLogin.body.data.accessToken;

    // Register two patients and create bookings
    const pat1 = await request(app).post('/api/v1/auth/register').send({
      mobile: '9822211101',
      password: 'Patient1Pass123',
      fullName: 'Sita Devi',
    });
    const pat2 = await request(app).post('/api/v1/auth/register').send({
      mobile: '9822211102',
      password: 'Patient2Pass123',
      fullName: 'Mohan Lal',
    });

    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${pat1.body.data.accessToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${pat2.body.data.accessToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

    const b1Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${pat1.body.data.accessToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-09-10',
        address: 'Ward 4 Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      });
    assert.strictEqual(b1Res.status, 201);

    const b2Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${pat2.body.data.accessToken}`)
      .send({
        serviceType: 'GDA',
        shiftType: 'NIGHT',
        serviceDate: '2027-09-11',
        address: 'Main Market Karauli',
        city: 'Karauli',
        state: 'Rajasthan',
        pincode: '322241',
      });
    assert.strictEqual(b2Res.status, 201);

    // 1. List full queue with pagination
    const queueRes = await request(app)
      .get('/api/v1/admin/home-care/bookings?limit=10&offset=0')
      .set('Authorization', `Bearer ${opsToken}`);
    assert.strictEqual(queueRes.status, 200);
    assert.strictEqual(queueRes.body.data.pagination.total, 2);
    assert.strictEqual(queueRes.body.data.items.length, 2);
    assert.ok(queueRes.body.data.items[0].patientSummary.fullName);
    assert.ok(queueRes.body.data.items[0].patientSummary.mobile);
    assert.ok(Array.isArray(queueRes.body.data.items[0].assignments));

    // 2. Filter by serviceType=STAFF_NURSE & pincode=321611
    const filteredRes = await request(app)
      .get('/api/v1/admin/home-care/bookings?serviceType=STAFF_NURSE&pincode=321611')
      .set('Authorization', `Bearer ${opsToken}`);
    assert.strictEqual(filteredRes.status, 200);
    assert.strictEqual(filteredRes.body.data.pagination.total, 1);
    assert.strictEqual(filteredRes.body.data.items[0].id, b1Res.body.data.id);
    assert.strictEqual(filteredRes.body.data.items[0].patientSummary.fullName, 'Sita Devi');

    // 3. Invalid status filter returns 422 VALIDATION_ERROR
    const invalidFilterRes = await request(app)
      .get('/api/v1/admin/home-care/bookings?status=NOT_A_VALID_STATUS')
      .set('Authorization', `Bearer ${opsToken}`);
    assert.strictEqual(invalidFilterRes.status, 422);
    assert.strictEqual(invalidFilterRes.body.error.code, 'VALIDATION_ERROR');

    // 4. Get single booking detail for admin dispatch
    const detailRes = await request(app)
      .get(`/api/v1/admin/home-care/bookings/${b1Res.body.data.id}`)
      .set('Authorization', `Bearer ${opsToken}`);
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.body.data.id, b1Res.body.data.id);
    assert.strictEqual(detailRes.body.data.patientSummary.mobile, '9822211101');
  });

  // ===========================================================================
  // 4. PROTECTED USER STATUS MANAGEMENT (SELF-LOCKOUT & PRIVILEGE GUARDS)
  // ===========================================================================

  test('User Status Management: enforces self-lockout guard, blocks OPERATIONS_ADMIN from mutating admins, and immediately revokes deactivated user access', async () => {
    const { superAdminToken, superAdminId } = await bootstrapAndLoginSuperAdmin();

    // Provision an OPERATIONS_ADMIN and a STAFF_NURSE
    const opsCreate = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobile: '9900000030',
        password: 'OpsStatusPassword123!',
        fullName: 'Ops Manager',
        role: UserRole.OPERATIONS_ADMIN,
      });
    const opsId = opsCreate.body.data.id;

    const nurseCreate = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        mobile: '9900000031',
        password: 'NurseStatusPassword123!',
        fullName: 'Sister Kavita',
        role: UserRole.STAFF_NURSE,
      });
    const nurseId = nurseCreate.body.data.id;

    const opsLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000030',
      password: 'OpsStatusPassword123!',
    });
    const opsToken = opsLogin.body.data.accessToken;

    const nurseLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000031',
      password: 'NurseStatusPassword123!',
    });
    const nurseToken = nurseLogin.body.data.accessToken;

    // 1. Self-deactivation must be rejected with 409 CONFLICT
    const selfDeactivate = await request(app)
      .patch(`/api/v1/admin/users/${opsId}/status`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        isActive: false,
        reason: 'Accidental self deactivation attempt',
      });
    assert.strictEqual(selfDeactivate.status, 409);
    assert.strictEqual(selfDeactivate.body.error.code, 'CONFLICT');

    // 2. OPERATIONS_ADMIN attempting to deactivate SUPER_ADMIN must be rejected with 403 FORBIDDEN
    const opsDeactivateSuper = await request(app)
      .patch(`/api/v1/admin/users/${superAdminId}/status`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        isActive: false,
        reason: 'Privilege escalation attempt against SUPER_ADMIN',
      });
    assert.strictEqual(opsDeactivateSuper.status, 403);
    assert.strictEqual(opsDeactivateSuper.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 3. OPERATIONS_ADMIN can deactivate STAFF_NURSE account
    const deactivateNurse = await request(app)
      .patch(`/api/v1/admin/users/${nurseId}/status`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        isActive: false,
        reason: 'Clinical license verification pending renewal',
      });
    assert.strictEqual(deactivateNurse.status, 200);
    assert.strictEqual(deactivateNurse.body.data.isActive, false);

    // 4. Deactivated nurse's existing Bearer token is immediately rejected by authenticateToken (401)
    const nurseMeAfterDeactivate = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${nurseToken}`);
    assert.strictEqual(nurseMeAfterDeactivate.status, 401);

    // 5. Deactivated nurse cannot log in again (403)
    const nurseLoginAfterDeactivate = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000031',
      password: 'NurseStatusPassword123!',
    });
    assert.strictEqual(nurseLoginAfterDeactivate.status, 403);

    // 6. Reactivating nurse restores login access
    const reactivateNurse = await request(app)
      .patch(`/api/v1/admin/users/${nurseId}/status`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        isActive: true,
        reason: 'Clinical license verified and renewed',
      });
    assert.strictEqual(reactivateNurse.status, 200);
    assert.strictEqual(reactivateNurse.body.data.isActive, true);

    const nurseLoginAfterReactivate = await request(app).post('/api/v1/auth/login').send({
      mobile: '9900000031',
      password: 'NurseStatusPassword123!',
    });
    assert.strictEqual(nurseLoginAfterReactivate.status, 200);
  });

  // ===========================================================================
  // 5. PAGINATED AUDIT-LOG QUERY ENDPOINT & SANITIZATION
  // ===========================================================================

  test('Audit Logs: supports bounded pagination and filters by action/resourceType/actorId while stripping secrets', async () => {
    const { superAdminToken, superAdminId } = await bootstrapAndLoginSuperAdmin();

    // Query audit logs as SUPER_ADMIN
    const logsRes = await request(app)
      .get('/api/v1/admin/audit-logs?limit=10&offset=0')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.strictEqual(logsRes.status, 200);
    assert.ok(logsRes.body.data.pagination.total >= 2);
    assert.ok(Array.isArray(logsRes.body.data.items));

    // Filter by action=USER_REGISTERED & actorId=superAdminId
    const filteredLogs = await request(app)
      .get(`/api/v1/admin/audit-logs?action=USER_REGISTERED&actorId=${superAdminId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.strictEqual(filteredLogs.status, 200);
    assert.strictEqual(filteredLogs.body.data.items.length, 1);
    assert.strictEqual(filteredLogs.body.data.items[0].action, 'USER_REGISTERED');
    assert.strictEqual(filteredLogs.body.data.items[0].details.bootstrap, true);

    // Invalid action filter returns 422 VALIDATION_ERROR
    const invalidActionRes = await request(app)
      .get('/api/v1/admin/audit-logs?action=INVALID_AUDIT_ACTION')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.strictEqual(invalidActionRes.status, 422);
    assert.strictEqual(invalidActionRes.body.error.code, 'VALIDATION_ERROR');
  });
  test('Nursing verification queue rejects invalid filters and blocks non-nursing or expired profiles', async () => {
    const { superAdminToken, superAdminId } = await bootstrapAndLoginSuperAdmin();

    testPrismaAdapter.seedTestUser({
      id: 'gda-review-user',
      mobile: '9900000091',
      role: UserRole.GDA,
      fullName: 'GDA Candidate',
      isActive: true,
    });
    testPrismaAdapter.seedNursingStaffProfile({
      id: 'gda-review-profile',
      userId: 'gda-review-user',
      gender: 'FEMALE',
      qualification: 'GNM',
      registrationAuthority: 'Rajasthan Nursing Council',
      registrationNumberHash: 'gda-review-hash',
      registrationNumberMasked: '******7890',
      registrationExpiryDate: new Date('2036-01-01T00:00:00.000Z'),
      governmentIdStatus: 'VERIFIED',
      policeVerificationStatus: 'VERIFIED',
      verificationStatus: 'PENDING_REVIEW',
    });

    const invalidFilter = await request(app)
      .get('/api/v1/admin/nursing-profiles?status=NOT_A_STATUS')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.strictEqual(invalidFilter.status, 422);

    const wrongRoleReview = await request(app)
      .patch('/api/v1/admin/nursing-profiles/gda-review-user/review')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ decision: 'VERIFIED' });
    assert.strictEqual(wrongRoleReview.status, 409);
    assert.match(wrongRoleReview.body.error.message, /Only registered nursing roles/);

    testPrismaAdapter.seedTestUser({
      id: 'expired-nurse-user',
      mobile: '9900000092',
      role: UserRole.STAFF_NURSE,
      fullName: 'Expired Nurse',
      isActive: true,
    });
    testPrismaAdapter.seedNursingStaffProfile({
      id: 'expired-nurse-profile',
      userId: 'expired-nurse-user',
      gender: 'FEMALE',
      qualification: 'GNM',
      registrationAuthority: 'Rajasthan Nursing Council',
      registrationNumberHash: 'expired-nurse-hash',
      registrationNumberMasked: '******1234',
      registrationExpiryDate: new Date('2020-01-01T00:00:00.000Z'),
      governmentIdStatus: 'VERIFIED',
      policeVerificationStatus: 'VERIFIED',
      verificationStatus: 'PENDING_REVIEW',
    });

    const expiredReview = await request(app)
      .patch('/api/v1/admin/nursing-profiles/expired-nurse-user/review')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ decision: 'VERIFIED' });
    assert.strictEqual(expiredReview.status, 409);
    assert.match(expiredReview.body.error.message, /cannot be verified until ID/);

    const clinicalAdminForbidden = await request(app)
      .get('/api/v1/admin/nursing-profiles')
      .set('Authorization', `Bearer ${(await request(app).post('/api/v1/auth/login').send({
        mobile: '9900000099',
        password: 'NotARealPassword123!',
      })).body.data?.accessToken ?? ''}`);
    assert.ok([401, 403].includes(clinicalAdminForbidden.status));
    assert.ok(superAdminId);
  });

});
