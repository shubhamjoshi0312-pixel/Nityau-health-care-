import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  injectTestDatabaseAdapter,
  runSerializableTransaction,
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
} from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';
import { authRateLimiter } from '../src/common/middleware/rate-limit.middleware.js';
import { errorHandler } from '../src/common/middleware/error-handler.middleware.js';
import { CSRF_HEADER_NAME, NITYAAYU_CSRF_COOKIE } from '../src/common/utils/cookie-session.util.js';
import { AuditAction } from '@prisma/client';
import { adminService } from '../src/modules/admin/admin.service.js';
import { homeCareAttendanceService } from '../src/modules/home-care-attendance/home-care-attendance.service.js';
import { homeCareService } from '../src/modules/home-care/home-care.service.js';
import { auditService } from '../src/common/services/audit.service.js';
import { UserRole } from '../src/common/types/roles.enum.js';

const VALID_BOOTSTRAP_TOKEN = 'phase10e_concurrency_bootstrap_secret_token_99887766';

function extractCookieMap(setCookieHeaders: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const map: Record<string, string> = {};
  for (const raw of list) {
    const firstSegment = raw.split(';')[0] || '';
    const eqIdx = firstSegment.indexOf('=');
    if (eqIdx > 0) {
      const name = firstSegment.slice(0, eqIdx).trim();
      const val = firstSegment.slice(eqIdx + 1).trim();
      map[name] = decodeURIComponent(val);
    }
  }
  return map;
}

function formatCookieHeader(cookieMap: Record<string, string>): string {
  return Object.entries(cookieMap)
    .filter(([, val]) => val !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

describe('Phase 10E — PostgreSQL Concurrency Safety & Lifecycle Constraint Verification (In-Memory Adapter)', () => {
  const app = createApp();
  const originalBootstrapToken = process.env.ADMIN_BOOTSTRAP_TOKEN;

  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    authRateLimiter.resetForTests();
    process.env.ADMIN_BOOTSTRAP_TOKEN = VALID_BOOTSTRAP_TOKEN;
  });

  afterEach(() => {
    authRateLimiter.resetForTests();
    if (originalBootstrapToken === undefined) {
      delete process.env.ADMIN_BOOTSTRAP_TOKEN;
    } else {
      process.env.ADMIN_BOOTSTRAP_TOKEN = originalBootstrapToken;
    }
  });

  it('1. prevents concurrent initial SUPER_ADMIN bootstrap requests so only one SUPER_ADMIN is created', async () => {
    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/v1/admin/bootstrap')
        .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
        .send({
          fullName: 'Bootstrap Admin Alpha',
          mobile: '9876500001',
          password: 'SuperAdminPassword123!',
        }),
      request(app)
        .post('/api/v1/admin/bootstrap')
        .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
        .send({
          fullName: 'Bootstrap Admin Beta',
          mobile: '9876500002',
          password: 'SuperAdminPassword123!',
        }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const conflictRes = resA.status === 409 ? resA : resB;
    assert.equal(conflictRes.body.success, false);
    assert.equal(conflictRes.body.error.code, 'CONFLICT');

    const superAdminCount = await testPrismaAdapter.user.count({
      where: { role: 'SUPER_ADMIN' },
    });
    assert.equal(superAdminCount, 1);
  });

  it('2. prevents deactivation of the sole active SUPER_ADMIN account', async () => {
    // 1. Bootstrap first SUPER_ADMIN
    const bootRes = await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        fullName: 'Super Admin One',
        mobile: '9876500011',
        password: 'SuperAdminPassword123!',
      });
    assert.equal(bootRes.status, 201);
    const admin1Id = bootRes.body.data.id as string;

    const login1 = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500011',
      password: 'SuperAdminPassword123!',
    });
    const token1 = login1.body.data.accessToken as string;

    // The sole owner account cannot deactivate itself and lock the system.
    const selfDeactivation = await adminService
      .updateUserStatus(
        { id: admin1Id, role: UserRole.SUPER_ADMIN },
        admin1Id,
        { isActive: false, reason: 'Sole owner lockout prevention test' }
      )
      .then(() => null, (error) => error);
    assert.ok(selfDeactivation, 'Sole SUPER_ADMIN deactivation must be rejected');
    assert.equal(selfDeactivation.statusCode, 409);
    assert.equal(selfDeactivation.code, 'CONFLICT');

    const activeSuperAdmins = await testPrismaAdapter.user.count({
      where: { role: 'SUPER_ADMIN', isActive: true },
    });
    assert.equal(activeSuperAdmins, 1, 'The single owner SUPER_ADMIN must remain active');
  });
    assert.equal(create2.status, 201);
    const admin2Id = create2.body.data.id as string;

    // 3. Concurrently invoke adminService.updateUserStatus (simulating two requests that both passed authMiddleware simultaneously):
    // Admin 1 attempts to deactivate Admin 2 while Admin 2 attempts to deactivate Admin 1
    const results = await Promise.allSettled([
      adminService.updateUserStatus(
        { id: admin1Id, role: UserRole.SUPER_ADMIN },
        admin2Id,
        { isActive: false, reason: 'Concurrent rotation test A->B' }
      ),
      adminService.updateUserStatus(
        { id: admin2Id, role: UserRole.SUPER_ADMIN },
        admin1Id,
        { isActive: false, reason: 'Concurrent rotation test B->A' }
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected'
    );
    assert.equal(fulfilled.length, 1, 'Exactly one deactivation must succeed');
    assert.equal(rejected.length, 1, 'The conflicting deactivation must be rejected');
    assert.equal((rejected[0].reason as any)?.statusCode, 409);
    assert.equal((rejected[0].reason as any)?.code, 'CONFLICT');

    const activeSuperAdmins = await testPrismaAdapter.user.count({
      where: { role: 'SUPER_ADMIN', isActive: true },
    });
    assert.equal(activeSuperAdmins, 1, 'At least one SUPER_ADMIN must remain active');
  });

  it('3. prevents concurrent active assignments for the same booking and verifies lifecycle constraint release across OFFERED, REJECTED, ACCEPTED, IN_PROGRESS, CANCELLED, and COMPLETED', async () => {
    // Bootstrap SUPER_ADMIN & sign in with web cookies
    await request(app)
      .post('/api/v1/admin/bootstrap')
      .set('X-Admin-Bootstrap-Token', VALID_BOOTSTRAP_TOKEN)
      .send({
        fullName: 'Ops Dispatch Admin',
        mobile: '9876500020',
        password: 'SuperAdminPassword123!',
      });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500020',
      password: 'SuperAdminPassword123!',
    });
    assert.equal(adminLogin.status, 200);
    const cookies = extractCookieMap(adminLogin.headers['set-cookie']);
    const adminCookieHeader = formatCookieHeader(cookies);
    const csrfToken = cookies[NITYAAYU_CSRF_COOKIE];

    // Register Patient 1 & Patient 2 to create Booking 1 and Booking 2 on the same shift
    const patReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Meera Devi',
      mobile: '9876500021',
      password: 'PatientPassword123!',
    });
    const patientToken = patReg.body.data.accessToken as string;

    const patReg2 = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Lakshmi Bai',
      mobile: '9876500029',
      password: 'PatientPassword123!',
    });
    const patient2Token = patReg2.body.data.accessToken as string;

    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

    const booking1Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-12-15',
        address: '12 Hospital Road, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      });
    const booking1Id = booking1Res.body.data.id as string;

    const booking2Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-12-15',
        address: '45 Bazaar Street, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      });
    const booking2Id = booking2Res.body.data.id as string;

    // Provision Nurse 1 and Nurse 2 and create matching availability slots
    const nurse1Create = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminCookieHeader)
      .set(CSRF_HEADER_NAME, csrfToken)
      .send({
        fullName: 'Nurse Sunita',
        mobile: '9876500022',
        password: 'StaffPassword123!',
        role: 'STAFF_NURSE',
      });
    const nurse1Id = nurse1Create.body.data.id as string;
    const nurse1Login = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500022',
      password: 'StaffPassword123!',
    });
    const nurse1Token = nurse1Login.body.data.accessToken as string;

    const nurse2Create = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminCookieHeader)
      .set(CSRF_HEADER_NAME, csrfToken)
      .send({
        fullName: 'Nurse Kavita',
        mobile: '9876500023',
        password: 'StaffPassword123!',
        role: 'STAFF_NURSE',
      });
    const nurse2Id = nurse2Create.body.data.id as string;
    const nurse2Login = await request(app).post('/api/v1/auth/login').send({
      mobile: '9876500023',
      password: 'StaffPassword123!',
    });
    const nurse2Token = nurse2Login.body.data.accessToken as string;

    const avail1Res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurse1Token}`)
      .send({
        serviceDate: '2027-12-15',
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    const avail1Id = avail1Res.body.data.id as string;

    const avail2Res = await request(app)
      .post('/api/v1/staff/home-care/availability')
      .set('Authorization', `Bearer ${nurse2Token}`)
      .send({
        serviceDate: '2027-12-15',
        shiftType: 'MORNING',
        serviceType: 'STAFF_NURSE',
      });
    const avail2Id = avail2Res.body.data.id as string;

    // A. Concurrently assign Nurse 1 and Nurse 2 to the SAME booking (booking1Id)
    const [concurrentBookingA, concurrentBookingB] = await Promise.all([
      request(app)
        .post('/api/v1/staff/home-care/assignments')
        .set('Cookie', adminCookieHeader)
        .set(CSRF_HEADER_NAME, csrfToken)
        .send({
          bookingId: booking1Id,
          staffUserId: nurse1Id,
          availabilityId: avail1Id,
        }),
      request(app)
        .post('/api/v1/staff/home-care/assignments')
        .set('Cookie', adminCookieHeader)
        .set(CSRF_HEADER_NAME, csrfToken)
        .send({
          bookingId: booking1Id,
          staffUserId: nurse2Id,
          availabilityId: avail2Id,
        }),
    ]);

    const bookingStatuses = [concurrentBookingA.status, concurrentBookingB.status].sort();
    assert.deepEqual(bookingStatuses, [201, 409]);

    const winningRes = concurrentBookingA.status === 201 ? concurrentBookingA : concurrentBookingB;
    const winningAssignmentId = winningRes.body.data.id as string;
    const winningStaffId = winningRes.body.data.staffUserId as string;
    const winningAvailId = winningRes.body.data.availabilityId as string;
    const winningToken = winningStaffId === nurse1Id ? nurse1Token : nurse2Token;
    const otherStaffId = winningStaffId === nurse1Id ? nurse2Id : nurse1Id;
    const otherAvailId = winningStaffId === nurse1Id ? avail2Id : avail1Id;
    const otherToken = winningStaffId === nurse1Id ? nurse2Token : nurse1Token;

    // B. Lifecycle transition: REJECTED releases both bookingId and availabilityId constraints
    const rejectRes = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${winningAssignmentId}/reject`)
      .set('Authorization', `Bearer ${winningToken}`)
      .send({ rejectionReason: 'Unable to reach location in morning window' });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.status, 'REJECTED');

    // Now booking1Id can be assigned to the other nurse, AND winningAvailId can be assigned to booking2Id!
    const reassignBooking1 = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Cookie', adminCookieHeader)
      .set(CSRF_HEADER_NAME, csrfToken)
      .send({
        bookingId: booking1Id,
        staffUserId: otherStaffId,
        availabilityId: otherAvailId,
      });
    assert.equal(reassignBooking1.status, 201);
    const activeBooking1AssignmentId = reassignBooking1.body.data.id as string;

    const reuseReleasedSlotOnBooking2 = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Cookie', adminCookieHeader)
      .set(CSRF_HEADER_NAME, csrfToken)
      .send({
        bookingId: booking2Id,
        staffUserId: winningStaffId,
        availabilityId: winningAvailId,
      });
    assert.equal(reuseReleasedSlotOnBooking2.status, 201);
    const booking2AssignmentId = reuseReleasedSlotOnBooking2.body.data.id as string;

    // C. Lifecycle transition: ACCEPTED -> Patient CANCELLED releases availabilityId for another booking
    const acceptBooking2 = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${booking2AssignmentId}/accept`)
      .set('Authorization', `Bearer ${winningToken}`);
    assert.equal(acceptBooking2.status, 200);
    assert.equal(acceptBooking2.body.data.status, 'ACCEPTED');

    const cancelBooking2 = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${booking2Id}/cancel`)
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({ reason: 'Family schedule changed' });
    assert.equal(cancelBooking2.status, 200);
    assert.equal(cancelBooking2.body.data.status, 'CANCELLED');

    // Create Booking 3 (by patient2 whose Booking 2 is now CANCELLED) and verify winningAvailId can be assigned to Booking 3
    const booking3Res = await request(app)
      .post('/api/v1/patient/home-care/bookings')
      .set('Authorization', `Bearer ${patient2Token}`)
      .send({
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2027-12-15',
        address: '88 Station Road, Todabhim',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      });
    const booking3Id = booking3Res.body.data.id as string;

    const assignBooking3 = await request(app)
      .post('/api/v1/staff/home-care/assignments')
      .set('Cookie', adminCookieHeader)
      .set(CSRF_HEADER_NAME, csrfToken)
      .send({
        bookingId: booking3Id,
        staffUserId: winningStaffId,
        availabilityId: winningAvailId,
      });
    assert.equal(assignBooking3.status, 201);

    // D. Lifecycle transition: ACCEPTED -> IN_PROGRESS -> COMPLETED on Booking 1
    const acceptBooking1 = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${activeBooking1AssignmentId}/accept`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(acceptBooking1.status, 200);

    const startOtpReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${activeBooking1AssignmentId}/start-otp/request`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(startOtpReq.status, 200);

    const startOtpVerify = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${activeBooking1AssignmentId}/start-otp/verify`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ otp: startOtpReq.body.data.testOtp });
    assert.equal(startOtpVerify.status, 200);
    assert.equal(startOtpVerify.body.data.status, 'IN_PROGRESS');

    // While IN_PROGRESS, patient cancellation must be rejected with 409 CONFLICT
    const cancelDuringInProgress = await request(app)
      .post(`/api/v1/patient/home-care/bookings/${booking1Id}/cancel`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ reason: 'Attempt cancel after shift started' });
    assert.equal(cancelDuringInProgress.status, 409);

    // Complete shift via End OTP
    const endOtpReq = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${activeBooking1AssignmentId}/end-otp/request`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(endOtpReq.status, 200);

    const endOtpVerify = await request(app)
      .post(`/api/v1/staff/home-care/assignments/${activeBooking1AssignmentId}/end-otp/verify`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ otp: endOtpReq.body.data.testOtp });
    assert.equal(endOtpVerify.status, 200);
    assert.equal(endOtpVerify.body.data.status, 'COMPLETED');

    // After COMPLETED, the worked availability slot remains ASSIGNED (cannot be reused on the same shift)
    const completedAvail = await testPrismaAdapter.staffAvailability.findUnique({
      where: { id: otherAvailId },
    });
    assert.equal(completedAvail?.status, 'ASSIGNED');
  });

  it('4. retries transient P2034 serialization conflicts in runSerializableTransaction and redacts P2002/P2034 in errorHandlerMiddleware', async () => {
    let attempts = 0;
    const result = await runSerializableTransaction(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          const serializationErr = Object.assign(
            new Error('Transaction failed due to a write conflict or a deadlock. Please retry your transaction'),
            { code: 'P2034', meta: { target: ['HomeCareAssignment'] } }
          );
          throw serializationErr;
        }
        return 'COMMITTED_ON_RETRY';
      },
      { maxRetries: 2 }
    );
    assert.equal(result, 'COMMITTED_ON_RETRY');
    assert.equal(attempts, 2);

    // Exhausting retries throws the P2034 error
    let exhaustedAttempts = 0;
    await assert.rejects(
      async () => {
        await runSerializableTransaction(
          async () => {
            exhaustedAttempts += 1;
            throw Object.assign(new Error('Serialization failure'), { code: 'P2034' });
          },
          { maxRetries: 2 }
        );
      },
      (err: unknown) => isPrismaSerializationError(err)
    );
    assert.equal(exhaustedAttempts, 3);

    // Verify errorHandlerMiddleware maps both P2002 and P2034 to 409 CONFLICT without leaking SQL/constraint metadata
    for (const prismaCode of ['P2002', 'P2034']) {
      const rawErr = Object.assign(
        new Error(
          `Invalid \`prisma.homeCareAssignment.create()\` invocation: Unique constraint failed on constraint "HomeCareAssignment_active_booking_unique_idx"`
        ),
        {
          code: prismaCode,
          meta: { target: ['HomeCareAssignment_active_booking_unique_idx'] },
        }
      );

      let capturedStatus = 0;
      let capturedBody: any = null;
      const mockRes: any = {
        status(code: number) {
          capturedStatus = code;
          return this;
        },
        json(payload: unknown) {
          capturedBody = payload;
          return this;
        },
      };

      errorHandler(rawErr, { originalUrl: '/api/v1/test' } as any, mockRes, (() => {}) as any);
      assert.equal(capturedStatus, 409);
      assert.equal(capturedBody.success, false);
      assert.equal(capturedBody.error.code, 'CONFLICT');
      assert.equal(
        JSON.stringify(capturedBody).includes('HomeCareAssignment_active_booking_unique_idx'),
        false,
        'Error response must never leak raw index or SQL identifiers'
      );
    }

    assert.equal(isPrismaUniqueConstraintError({ code: 'P2002' }), true);
    assert.equal(isPrismaSerializationError({ code: 'P2034' }), true);
  });

  it('5. verifies Phase 10F additive partial unique-index migration SQL, schema documentation, and preservation of baseline migration history', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const prismaDir = path.resolve(currentDir, '../prisma');
    const schemaPath = path.join(prismaDir, 'schema.prisma');
    const baselineMigrationPath = path.join(
      prismaDir,
      'migrations/20261022000000_phase8b_real_backend_foundation/migration.sql'
    );
    const phase10eMigrationPath = path.join(
      prismaDir,
      'migrations/20261023000000_phase10e_postgres_concurrency_indexes/migration.sql'
    );

    assert.equal(fs.existsSync(schemaPath), true, 'schema.prisma must exist');
    assert.equal(
      fs.existsSync(baselineMigrationPath),
      true,
      'Baseline Phase 8B migration must remain intact'
    );
    assert.equal(
      fs.existsSync(phase10eMigrationPath),
      true,
      'Phase 10E/10F concurrency migration must exist'
    );

    const schemaContent = fs.readFileSync(schemaPath, 'utf8');
    const migrationSql = fs.readFileSync(phase10eMigrationPath, 'utf8');

    // 1. Verify schema.prisma documents both raw partial unique indexes on HomeCareAssignment
    assert.match(schemaContent, /HomeCareAssignment_active_bookingId_key/);
    assert.match(schemaContent, /HomeCareAssignment_active_availabilityId_key/);
    assert.match(schemaContent, /20261023000000_phase10e_postgres_concurrency_indexes\/migration\.sql/);

    // 2. Verify forward-only partial unique index DDL statements and active statuses
    assert.match(
      migrationSql,
      /CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareAssignment_active_bookingId_key"\s+ON "HomeCareAssignment"\("bookingId"\)\s+WHERE "status" IN \('OFFERED', 'ACCEPTED', 'IN_PROGRESS'\);/
    );
    assert.match(
      migrationSql,
      /CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareAssignment_active_availabilityId_key"\s+ON "HomeCareAssignment"\("availabilityId"\)\s+WHERE "status" IN \('OFFERED', 'ACCEPTED', 'IN_PROGRESS'\);/
    );

    // 3. Verify terminal statuses are NOT inside the partial index CREATE statements
    const executableSqlLines = migrationSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    assert.equal(executableSqlLines.includes('REJECTED'), false);
    assert.equal(executableSqlLines.includes('CANCELLED'), false);
    assert.equal(executableSqlLines.includes('COMPLETED'), false);

    // 4. Verify non-destructive SQL only (no DROP, TRUNCATE, DELETE, or ALTER TABLE DROP)
    assert.doesNotMatch(executableSqlLines, /\b(DROP|TRUNCATE|DELETE)\b/i);

    // 5. Verify pre-deployment duplicate-check queries are documented in the migration header
    assert.match(migrationSql, /GROUP BY "bookingId"\s+--\s+HAVING COUNT\(\*\) > 1/);
    assert.match(migrationSql, /GROUP BY "availabilityId"\s+--\s+HAVING COUNT\(\*\) > 1/);

    // 6. Verify Checkpoint 4 additive partial unique-index migration for HomeCareBooking
    const cp4BookingIndexMigrationPath = path.join(
      prismaDir,
      'migrations/20261115000000_cp4_homecare_booking_active_unique_index/migration.sql'
    );
    assert.equal(
      fs.existsSync(cp4BookingIndexMigrationPath),
      true,
      'Checkpoint 4 HomeCareBooking active unique index migration must exist'
    );
    const cp4MigrationSql = fs.readFileSync(cp4BookingIndexMigrationPath, 'utf8');
    assert.match(schemaContent, /HomeCareBooking_active_patient_date_shift_service_key/);
    assert.match(
      cp4MigrationSql,
      /CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareBooking_active_patient_date_shift_service_key"\s+ON "HomeCareBooking"\("patientUserId", "serviceDate", "shiftType", "serviceType"\)\s+WHERE "status" IN \('PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS'\);/
    );
    assert.match(
      cp4MigrationSql,
      /GROUP BY "patientUserId", "serviceDate", "shiftType", "serviceType"\s+HAVING COUNT\(\*\) > 1/
    );
    assert.match(cp4MigrationSql, /RAISE EXCEPTION/);
    const cp4ExecutableSqlLines = cp4MigrationSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    assert.doesNotMatch(cp4ExecutableSqlLines, /\b(DROP|TRUNCATE|DELETE)\b/i);
  });

  it('9. [Phase 10H] handles two concurrent requestStartOtp calls cleanly inside runSerializableTransaction without duplicate attendance records', async () => {
    const patient = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548001',
        fullName: 'Phase 10H Patient One',
        role: 'PATIENT',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const staff = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548002',
        fullName: 'Phase 10H Nurse One',
        role: 'STAFF_NURSE',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const slot = await testPrismaAdapter.staffAvailability.create({
      data: {
        staffUserId: staff.id,
        professionalId: staff.id,
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2026-12-01',
        startDateTime: new Date('2026-12-01T08:00:00.000Z'),
        endDateTime: new Date('2026-12-01T14:00:00.000Z'),
        status: 'BOOKED',
      },
    });
    const booking = await testPrismaAdapter.homeCareBooking.create({
      data: {
        bookingReference: 'BK-10H-001',
        patientUserId: patient.id,
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2026-12-01',
        startDateTime: new Date('2026-12-01T08:00:00.000Z'),
        endDateTime: new Date('2026-12-01T14:00:00.000Z'),
        addressLine: '101 Care Street',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        status: 'ASSIGNED',
      },
    });
    const assignment = await testPrismaAdapter.homeCareAssignment.create({
      data: {
        bookingId: booking.id,
        staffUserId: staff.id,
        availabilityId: slot.id,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
      },
    });

    const [res1, res2] = await Promise.all([
      homeCareAttendanceService.requestStartOtp(staff.id, assignment.id),
      homeCareAttendanceService.requestStartOtp(staff.id, assignment.id),
    ]);

    assert.equal(res1.assignmentId, assignment.id);
    assert.equal(res2.assignmentId, assignment.id);

    const record = await testPrismaAdapter.homeCareAttendance.findUnique({
      where: { assignmentId: assignment.id },
    });
    assert.ok(record);
    assert.equal(record.status, 'PENDING_START');
    assert.ok(record.startOtpHash);
    assert.ok(record.startOtpExpiresAt);
  });

  it('10. [Phase 10H] prevents OTP generation on cancelled assignments and clears pending OTP hashes upon patient cancellation', async () => {
    const patient = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548011',
        fullName: 'Phase 10H Patient Cancel',
        role: 'PATIENT',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const staff = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548012',
        fullName: 'Phase 10H Nurse Cancel',
        role: 'STAFF_NURSE',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const slot = await testPrismaAdapter.staffAvailability.create({
      data: {
        staffUserId: staff.id,
        professionalId: staff.id,
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2026-12-02',
        startDateTime: new Date('2026-12-02T08:00:00.000Z'),
        endDateTime: new Date('2026-12-02T14:00:00.000Z'),
        status: 'BOOKED',
      },
    });
    const booking = await testPrismaAdapter.homeCareBooking.create({
      data: {
        bookingReference: 'BK-10H-002',
        patientUserId: patient.id,
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2026-12-02',
        startDateTime: new Date('2026-12-02T08:00:00.000Z'),
        endDateTime: new Date('2026-12-02T14:00:00.000Z'),
        addressLine: '102 Care Street',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        status: 'ASSIGNED',
      },
    });
    const assignment = await testPrismaAdapter.homeCareAssignment.create({
      data: {
        bookingId: booking.id,
        staffUserId: staff.id,
        availabilityId: slot.id,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
      },
    });

    // Request Start OTP first, creating a PENDING_START attendance record with active OTP hash
    const otpRequest = await homeCareAttendanceService.requestStartOtp(staff.id, assignment.id);
    assert.equal(otpRequest.assignmentId, assignment.id);
    assert.ok(otpRequest.testOtp);

    const beforeCancel = await testPrismaAdapter.homeCareAttendance.findUnique({
      where: { assignmentId: assignment.id },
    });
    assert.ok(beforeCancel?.startOtpHash);
    assert.ok(beforeCancel?.startOtpExpiresAt);

    // Patient cancels booking while attendance is still PENDING_START
    const cancelledBooking = await homeCareService.cancelPatientBooking(
      patient.id,
      booking.id,
      { reason: 'Patient schedule changed before shift start' },
    );
    assert.equal(cancelledBooking.status, 'CANCELLED');

    // Verify pending OTP hashes were atomically cleared on HomeCareAttendance
    const afterCancel = await testPrismaAdapter.homeCareAttendance.findUnique({
      where: { assignmentId: assignment.id },
    });
    assert.ok(afterCancel);
    assert.equal(afterCancel.startOtpHash, null);
    assert.equal(afterCancel.startOtpExpiresAt, null);
    assert.equal(afterCancel.endOtpHash, null);
    assert.equal(afterCancel.endOtpExpiresAt, null);

    // Verify racing / subsequent requestStartOtp after cancellation is rejected with 409 CONFLICT
    await assert.rejects(
      async () => {
        await homeCareAttendanceService.requestStartOtp(staff.id, assignment.id);
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'CONFLICT');
        return true;
      },
    );

    // Verify requestEndOtp on a cancelled booking/assignment is also rejected
    await assert.rejects(
      async () => {
        await homeCareAttendanceService.requestEndOtp(staff.id, assignment.id);
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, 'BAD_REQUEST');
        return true;
      },
    );

    // Verify OTP verification after cancellation is rejected with 409 CONFLICT
    await assert.rejects(
      async () => {
        await homeCareAttendanceService.verifyStartOtp(
          staff.id,
          assignment.id,
          otpRequest.testOtp!,
        );
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'CONFLICT');
        return true;
      },
    );

    // Verify slot was released to AVAILABLE and assignment is CANCELLED
    const releasedSlot = await testPrismaAdapter.staffAvailability.findUnique({
      where: { id: slot.id },
    });
    assert.equal(releasedSlot?.status, 'AVAILABLE');
    const cancelledAssignment = await testPrismaAdapter.homeCareAssignment.findUnique({
      where: { id: assignment.id },
    });
    assert.equal(cancelledAssignment?.status, 'CANCELLED');
  });

  it('11. [Phase 10H/10I] verifies expired OTP, one-time OTP invalidation, concurrent start/end verification, cross-staff secret redaction, and completed availability preservation', async () => {
    const patient = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548021',
        fullName: 'Phase 10H Patient Lifecycle',
        role: 'PATIENT',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const staff = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548022',
        fullName: 'Phase 10H Nurse Lifecycle',
        role: 'STAFF_NURSE',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const otherStaff = await testPrismaAdapter.user.create({
      data: {
        mobile: '9876548023',
        fullName: 'Phase 10H Other Nurse',
        role: 'STAFF_NURSE',
        passwordHash: 'hash',
        passwordSalt: 'salt',
        isActive: true,
      },
    });
    const slot = await testPrismaAdapter.staffAvailability.create({
      data: {
        staffUserId: staff.id,
        professionalId: staff.id,
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2026-12-03',
        startDateTime: new Date('2026-12-03T08:00:00.000Z'),
        endDateTime: new Date('2026-12-03T14:00:00.000Z'),
        status: 'ASSIGNED',
      },
    });
    const booking = await testPrismaAdapter.homeCareBooking.create({
      data: {
        bookingReference: 'BK-10H-003',
        patientUserId: patient.id,
        serviceType: 'STAFF_NURSE',
        shiftType: 'MORNING',
        serviceDate: '2026-12-03',
        startDateTime: new Date('2026-12-03T08:00:00.000Z'),
        endDateTime: new Date('2026-12-03T14:00:00.000Z'),
        addressLine: '103 Care Street',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        status: 'ASSIGNED',
      },
    });
    const assignment = await testPrismaAdapter.homeCareAssignment.create({
      data: {
        bookingId: booking.id,
        staffUserId: staff.id,
        availabilityId: slot.id,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
      },
    });

    const startOtpRes1 = await homeCareAttendanceService.requestStartOtp(staff.id, assignment.id);
    const knownOtp = startOtpRes1.testOtp;
    assert.ok(knownOtp);

    // Cross-staff authorization remains enforced with 403 INSUFFICIENT_PERMISSIONS and never leaks OTP/secrets
    await assert.rejects(
      async () => {
        await homeCareAttendanceService.requestStartOtp(otherStaff.id, assignment.id);
      },
      (err: { statusCode?: number; code?: string; message?: string }) => {
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'INSUFFICIENT_PERMISSIONS');
        assert.equal(String(err.message ?? '').includes(knownOtp), false);
        return true;
      },
    );

    await assert.rejects(
      async () => {
        await homeCareAttendanceService.verifyStartOtp(otherStaff.id, assignment.id, knownOtp);
      },
      (err: { statusCode?: number; code?: string; message?: string }) => {
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'INSUFFICIENT_PERMISSIONS');
        assert.equal(String(err.message ?? '').includes(knownOtp), false);
        return true;
      },
    );

    // Simulate expired Start OTP inside DB state before verification runs
    await testPrismaAdapter.homeCareAttendance.update({
      where: { assignmentId: assignment.id },
      data: {
        startOtpExpiresAt: new Date(Date.now() - 60_000),
      },
    });

    await assert.rejects(
      async () => {
        await homeCareAttendanceService.verifyStartOtp(staff.id, assignment.id, knownOtp);
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, 'BAD_REQUEST');
        return true;
      },
    );

    // Refresh Start OTP and test concurrent verifyStartOtp calls (only one can transition to IN_PROGRESS; OTP is invalidated)
    const startOtpRes2 = await homeCareAttendanceService.requestStartOtp(staff.id, assignment.id);
    const validStartOtp = startOtpRes2.testOtp;
    assert.ok(validStartOtp);

    const startResults = await Promise.allSettled([
      homeCareAttendanceService.verifyStartOtp(staff.id, assignment.id, validStartOtp),
      homeCareAttendanceService.verifyStartOtp(staff.id, assignment.id, validStartOtp),
    ]);
    const startFulfilled = startResults.filter((r) => r.status === 'fulfilled');
    const startRejected = startResults.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    assert.equal(startFulfilled.length, 1);
    assert.equal(startRejected.length, 1);
    assert.equal((startRejected[0].reason as { statusCode?: number }).statusCode, 409);

    // Confirm Start OTP hash & expiry were cleared so it cannot be reused
    const startedAttendance = await testPrismaAdapter.homeCareAttendance.findUnique({
      where: { assignmentId: assignment.id },
    });
    assert.equal(startedAttendance?.status, 'IN_PROGRESS');
    assert.equal(startedAttendance?.startOtpHash, null);
    assert.equal(startedAttendance?.startOtpExpiresAt, null);

    // Patient cancellation must be rejected once shift attendance is IN_PROGRESS
    await assert.rejects(
      async () => {
        await homeCareService.cancelPatientBooking(
          patient.id,
          booking.id,
          { reason: 'Attempt cancel after shift started' },
        );
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'CONFLICT');
        return true;
      },
    );

    // Request End OTP
    const endOtpRes = await homeCareAttendanceService.requestEndOtp(staff.id, assignment.id);
    const validEndOtp = endOtpRes.testOtp;
    assert.ok(validEndOtp);

    // Simulate inconsistent booking state (not IN_PROGRESS) and confirm verifyEndOtp rejects with 409 CONFLICT
    await testPrismaAdapter.homeCareBooking.update({
      where: { id: booking.id },
      data: { status: 'ASSIGNED' },
    });

    await assert.rejects(
      async () => {
        await homeCareAttendanceService.verifyEndOtp(staff.id, assignment.id, validEndOtp);
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'CONFLICT');
        return true;
      },
    );

    // Restore booking to IN_PROGRESS and verify concurrent verifyEndOtp calls complete the shift once and invalidate End OTP
    await testPrismaAdapter.homeCareBooking.update({
      where: { id: booking.id },
      data: { status: 'IN_PROGRESS' },
    });

    const endResults = await Promise.allSettled([
      homeCareAttendanceService.verifyEndOtp(staff.id, assignment.id, validEndOtp),
      homeCareAttendanceService.verifyEndOtp(staff.id, assignment.id, validEndOtp),
    ]);
    const endFulfilled = endResults.filter((r) => r.status === 'fulfilled');
    const endRejected = endResults.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    assert.equal(endFulfilled.length, 1);
    assert.equal(endRejected.length, 1);
    assert.equal((endRejected[0].reason as { statusCode?: number }).statusCode, 409);

    const completedAttendance = await testPrismaAdapter.homeCareAttendance.findUnique({
      where: { assignmentId: assignment.id },
    });
    assert.equal(completedAttendance?.status, 'COMPLETED');
    assert.equal(completedAttendance?.endOtpHash, null);
    assert.equal(completedAttendance?.endOtpExpiresAt, null);

    // Completed shift cannot be cancelled and completed availability slot remains ASSIGNED (not released to AVAILABLE)
    await assert.rejects(
      async () => {
        await homeCareService.cancelPatientBooking(
          patient.id,
          booking.id,
          { reason: 'Attempt cancel after shift completed' },
        );
      },
      (err: { statusCode?: number; code?: string }) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'CONFLICT');
        return true;
      },
    );

    const completedSlot = await testPrismaAdapter.staffAvailability.findUnique({
      where: { id: slot.id },
    });
    assert.equal(completedSlot?.status, 'ASSIGNED');
  });

  it('12. [Phase 10H] prevents transactional auditService.record(..., tx) from polluting in-memory events on rollback or retry', async () => {
    auditService.clearTestStore();

    let attempt = 0;
    await runSerializableTransaction(async (tx) => {
      attempt += 1;
      await auditService.record(
        {
          actorId: 'actor-10h-audit',
          action: AuditAction.HOMECARE_SHIFT_STARTED,
          resourceType: 'HomeCareAttendance',
          resourceId: 'att-10h-rollback-test',
          details: { attempt },
        },
        tx,
      );

      if (attempt === 1) {
        const serializationConflict = Object.assign(
          new Error('Simulated serialization failure on attempt 1'),
          { code: 'P2034' },
        );
        throw serializationConflict;
      }
    });

    assert.equal(attempt, 2);

    // Transactional calls must NOT push uncommitted entries into the in-memory fallback array
    const inMemoryEvents = auditService.getRecordedEvents();
    assert.equal(
      inMemoryEvents.filter((e) => e.resourceId === 'att-10h-rollback-test').length,
      0,
    );

    // And the database table must contain only the single committed retry attempt (attempt 2)
    const persistedLogs = await testPrismaAdapter.auditLog.findMany({
      where: {
        action: AuditAction.HOMECARE_SHIFT_STARTED,
        actorId: 'actor-10h-audit',
      },
    });
    assert.equal(persistedLogs.length, 1);
    assert.equal(
      JSON.parse(persistedLogs[0]?.detailsJson ?? '{}').attempt,
      2,
    );

    // Non-transactional auditService.record(...) without tx still populates in-memory events
    await auditService.record({
      actorId: 'actor-10h-non-tx',
      action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
      resourceType: 'HomeCareAttendance',
      resourceId: 'att-10h-non-tx',
    });
    assert.equal(
      auditService.getRecordedEvents().some((e) => e.resourceId === 'att-10h-non-tx'),
      true,
    );
  });
});

import { PrismaClient } from '@prisma/client';
import { evaluateDisposablePostgresTestGate } from './helpers/postgres-test-gate.js';

describe('Checkpoint 4.2 / 4.3 — Live PostgreSQL HomeCareBooking Partial Unique Index & Concurrency Verification (External Prerequisite Gate)', () => {
  const gateDecision = evaluateDisposablePostgresTestGate(process.env);
  const skipReason =
    gateDecision.status === 'SKIP'
      ? gateDecision.reason
      : gateDecision.status === 'REJECT'
        ? `Blocked by disposable database safety gate: ${gateDecision.reason}`
        : false;

  it(
    'verifies HomeCareBooking_active_patient_date_shift_service_key on a disposable PostgreSQL instance (duplicate active booking rejection, concurrent duplicate protection, different patient/shift/service allowed, CANCELLED/COMPLETED release, and cleanup)',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      const liveClient = new PrismaClient({
        datasources: { db: { url: gateDecision.connectionUrl } },
      });

      const testSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const patientAId = `cp43-live-pat-a-${testSuffix}`;
      const patientBId = `cp43-live-pat-b-${testSuffix}`;
      const createdBookingIds: string[] = [];

      try {
        await liveClient.$connect();

        // 1. Verify current_database() is the disposable database and all 3 migrations are applied
        const dbRows = await liveClient.$queryRawUnsafe<Array<{ db_name: string }>>(
          `SELECT current_database() AS db_name`
        );
        assert.equal(dbRows[0]?.db_name, 'nityaayu_ephemeral_ci');

        const tableRows = await liveClient.$queryRawUnsafe<Array<{ table_reg: string | null }>>(
          `SELECT to_regclass(format('%I.%I', current_schema(), 'HomeCareBooking'))::text AS table_reg`
        );
        assert.equal(
          Boolean(tableRows[0]?.table_reg),
          true,
          'HomeCareBooking table must exist in disposable PostgreSQL database'
        );

        // 2. Verify actual partial unique index existence and predicate in pg_indexes
        const indexRows = await liveClient.$queryRawUnsafe<
          Array<{ indexname: string; tablename: string; indexdef: string }>
        >(
          `SELECT indexname, tablename, indexdef FROM pg_indexes WHERE tablename = 'HomeCareBooking' AND indexname = 'HomeCareBooking_active_patient_date_shift_service_key'`
        );
        assert.equal(indexRows.length, 1, 'Partial unique index must exist on HomeCareBooking');
        assert.match(indexRows[0].indexdef, /PENDING_ASSIGNMENT/);
        assert.match(indexRows[0].indexdef, /ASSIGNED/);
        assert.match(indexRows[0].indexdef, /IN_PROGRESS/);

        // 3. Seed disposable Patient A & Patient B users
        await liveClient.user.createMany({
          data: [
            {
              id: patientAId,
              mobile: `99${String(Date.now()).slice(-8)}`,
              passwordHash: 'hash',
              passwordSalt: 'salt',
              role: 'PATIENT',
              fullName: 'Live PG Patient A',
              isActive: true,
            },
            {
              id: patientBId,
              mobile: `98${String(Date.now()).slice(-8)}`,
              passwordHash: 'hash',
              passwordSalt: 'salt',
              role: 'PATIENT',
              fullName: 'Live PG Patient B',
              isActive: true,
            },
          ],
        });

        const baseSlot = {
          serviceDate: '2028-05-10',
          startDateTime: new Date('2028-05-10T08:00:00.000+05:30'),
          endDateTime: new Date('2028-05-10T14:00:00.000+05:30'),
          addressLine: '101 Station Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
        };

        // 4. First active booking for Patient A succeeds
        const firstBooking = await liveClient.homeCareBooking.create({
          data: {
            bookingReference: `NA-PG-1-${testSuffix}`,
            patientUserId: patientAId,
            serviceType: 'STAFF_NURSE',
            shiftType: 'MORNING',
            status: 'PENDING_ASSIGNMENT',
            ...baseSlot,
          },
        });
        createdBookingIds.push(firstBooking.id);

        // 5. Duplicate active booking for same (patientUserId, serviceDate, shiftType, serviceType) is rejected by PostgreSQL
        await assert.rejects(
          async () => {
            await liveClient.homeCareBooking.create({
              data: {
                bookingReference: `NA-PG-DUP-${testSuffix}`,
                patientUserId: patientAId,
                serviceType: 'STAFF_NURSE',
                shiftType: 'MORNING',
                status: 'PENDING_ASSIGNMENT',
                ...baseSlot,
              },
            });
          },
          (err: unknown) => isPrismaUniqueConstraintError(err)
        );

        // 6. Different patient (Patient B) on same date/shift/service is allowed
        const diffPatientBooking = await liveClient.homeCareBooking.create({
          data: {
            bookingReference: `NA-PG-PATB-${testSuffix}`,
            patientUserId: patientBId,
            serviceType: 'STAFF_NURSE',
            shiftType: 'MORNING',
            status: 'PENDING_ASSIGNMENT',
            ...baseSlot,
          },
        });
        createdBookingIds.push(diffPatientBooking.id);

        // 7. Different shift (AFTERNOON) for Patient A on same date/service is allowed
        const diffShiftBooking = await liveClient.homeCareBooking.create({
          data: {
            bookingReference: `NA-PG-SHIFT-${testSuffix}`,
            patientUserId: patientAId,
            serviceType: 'STAFF_NURSE',
            shiftType: 'AFTERNOON',
            status: 'PENDING_ASSIGNMENT',
            ...baseSlot,
          },
        });
        createdBookingIds.push(diffShiftBooking.id);

        // 8. Different service (GDA) for Patient A on same date/shift is allowed
        const diffServiceBooking = await liveClient.homeCareBooking.create({
          data: {
            bookingReference: `NA-PG-SVC-${testSuffix}`,
            patientUserId: patientAId,
            serviceType: 'GDA',
            shiftType: 'MORNING',
            status: 'PENDING_ASSIGNMENT',
            ...baseSlot,
          },
        });
        createdBookingIds.push(diffServiceBooking.id);

        // 9. Transitioning first booking to CANCELLED releases the active partial index so Patient A can re-book
        await liveClient.homeCareBooking.update({
          where: { id: firstBooking.id },
          data: {
            status: 'CANCELLED',
            cancellationReason: 'Live PG test cancel',
            cancelledAt: new Date(),
          },
        });
        const rebookAfterCancel = await liveClient.homeCareBooking.create({
          data: {
            bookingReference: `NA-PG-REBOOK1-${testSuffix}`,
            patientUserId: patientAId,
            serviceType: 'STAFF_NURSE',
            shiftType: 'MORNING',
            status: 'ASSIGNED',
            ...baseSlot,
          },
        });
        createdBookingIds.push(rebookAfterCancel.id);

        // 10. Transitioning to COMPLETED also releases the active partial index so Patient A can re-book
        await liveClient.homeCareBooking.update({
          where: { id: rebookAfterCancel.id },
          data: { status: 'COMPLETED' },
        });
        const rebookAfterCompleted = await liveClient.homeCareBooking.create({
          data: {
            bookingReference: `NA-PG-REBOOK2-${testSuffix}`,
            patientUserId: patientAId,
            serviceType: 'STAFF_NURSE',
            shiftType: 'MORNING',
            status: 'IN_PROGRESS',
            ...baseSlot,
          },
        });
        createdBookingIds.push(rebookAfterCompleted.id);

        // 11. Concurrent duplicate booking attempts via HomeCareService + Serializable PostgreSQL transaction + unique index cannot both succeed
        await liveClient.patientConsent.upsert({
          where: {
            patientUserId_purpose: {
              patientUserId: patientAId,
              purpose: 'HOME_CARE_CLINICAL_DELIVERY',
            },
          },
          update: {
            isGranted: true,
            consentVersion: '1.0',
            grantedAt: new Date(),
            revokedAt: null,
          },
          create: {
            patientUserId: patientAId,
            purpose: 'HOME_CARE_CLINICAL_DELIVERY',
            isGranted: true,
            consentVersion: '1.0',
            grantedAt: new Date(),
            revokedAt: null,
          },
        });
        injectTestDatabaseAdapter(liveClient as unknown as any);
        const concurrentPayload = {
          serviceType: 'CRITICAL_CARE_NURSE' as const,
          shiftType: 'NIGHT' as const,
          serviceDate: '2028-05-12',
          address: '101 Station Road',
          city: 'Jaipur',
          state: 'Rajasthan',
          pincode: '302001',
        };
        const concurrentResults = await Promise.allSettled([
          homeCareService.createBooking(patientAId, concurrentPayload),
          homeCareService.createBooking(patientAId, concurrentPayload),
        ]);
        const fulfilled = concurrentResults.filter(
          (r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled'
        );
        const rejected = concurrentResults.filter(
          (r): r is PromiseRejectedResult => r.status === 'rejected'
        );
        assert.equal(
          fulfilled.length,
          1,
          'Exactly one concurrent booking attempt must succeed against live PostgreSQL'
        );
        assert.equal(
          rejected.length,
          1,
          'The competing concurrent duplicate booking attempt must be rejected'
        );
        createdBookingIds.push(fulfilled[0].value.id);
        assert.equal((rejected[0].reason as { statusCode?: number })?.statusCode, 409);
        assert.equal((rejected[0].reason as { code?: string })?.code, 'DUPLICATE_BOOKING');
      } finally {
        injectTestDatabaseAdapter(testPrismaAdapter);
        if (createdBookingIds.length > 0) {
          await liveClient.auditLog
            .deleteMany({
              where: { resourceId: { in: createdBookingIds } },
            })
            .catch(() => {});
          await liveClient.homeCareBooking
            .deleteMany({
              where: { id: { in: createdBookingIds } },
            })
            .catch(() => {});
        }
        await liveClient.user
          .deleteMany({
            where: { id: { in: [patientAId, patientBId] } },
          })
          .catch(() => {});
        await liveClient.$disconnect().catch(() => {});
      }
    }
  );
});




