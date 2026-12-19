import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import {
  DEFAULT_TEST_JWT_SECRET,
  PLACEHOLDER_JWT_SECRETS,
  validateRuntimeEnvironment,
} from '../src/config/env.js';
import { redactSensitiveText } from '../src/common/utils/logger.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Phase 13 (Day 4): Production Deployment Readiness, Migration Consistency & Full E2E Safety Gate', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.DATABASE_URL;
    delete process.env.JWT_ACCESS_SECRET;
    delete process.env.SMS_OTP_PROVIDER;
    delete process.env.TRUST_PROXY_HOPS;
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.reset();
    authService.resetCleanupCooldownForTests();
  });

  afterEach(() => {
    process.env.NODE_ENV = 'test';
    injectTestDatabaseAdapter(testPrismaAdapter);
  });

  it('persists an authenticated account language preference and rejects invalid or unauthenticated updates', async () => {
    const app = createApp();
    const userId = 'locale-preference-user-001';
    testPrismaAdapter.seedTestUser({
      id: userId,
      mobile: '9111199900',
      role: UserRole.PATIENT,
      fullName: 'Locale Preference User',
    });
    const { cryptoUtil } = await import('../src/common/utils/crypto.util.js');
    const token = cryptoUtil.signAccessToken({
      userId,
      mobile: '9111199900',
      role: UserRole.PATIENT,
    });

    const initial = await request(app)
      .patch('/api/v1/auth/preferences/language')
      .set('Authorization', `Bearer ${token}`)
      .send({ preferredLocale: 'hi-IN' });
    assert.equal(initial.status, 200);
    assert.equal(initial.body.data.preferredLocale, 'hi-IN');

    const changed = await request(app)
      .patch('/api/v1/auth/preferences/language')
      .set('Authorization', `Bearer ${token}`)
      .send({ preferredLocale: 'mr-IN' });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.preferredLocale, 'mr-IN');

    const invalid = await request(app)
      .patch('/api/v1/auth/preferences/language')
      .set('Authorization', `Bearer ${token}`)
      .send({ preferredLocale: 'xx-XX' });
    assert.notEqual(invalid.status, 200);

    const unauthenticated = await request(app)
      .patch('/api/v1/auth/preferences/language')
      .send({ preferredLocale: 'en-IN' });
    assert.equal(unauthenticated.status, 401);
  });

  it('1. Production Environment & Security Headers Gate: enforces startup secret validation, redacts sensitive strings, and sets strict security headers on all routes', async () => {
    // Verify all placeholder secrets fail in production
    for (const badSecret of PLACEHOLDER_JWT_SECRETS) {
      assert.throws(
        () =>
          validateRuntimeEnvironment({
            NODE_ENV: 'production',
            DATABASE_URL: 'postgresql://user:pass@db.internal:5432/nityaayu?sslmode=require',
            JWT_ACCESS_SECRET: badSecret,
            SMS_OTP_PROVIDER: 'DISABLED',
          }),
        /Invalid or missing JWT_ACCESS_SECRET/
      );
    }

    // Staging/production database connections must explicitly negotiate TLS.
    assert.throws(
      () =>
        validateRuntimeEnvironment({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:pass@db.internal:5432/nityaayu',
          JWT_ACCESS_SECRET: 'a'.repeat(64),
          SMS_OTP_PROVIDER: 'DISABLED',
        }),
      /PostgreSQL TLS must be explicitly enabled/
    );
    assert.doesNotThrow(() =>
      validateRuntimeEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.internal:5432/nityaayu?sslmode=require',
        JWT_ACCESS_SECRET: 'a'.repeat(64),
        SMS_OTP_PROVIDER: 'DISABLED',
      })
    );

    // Verify logger redaction strips PostgreSQL URIs and Bearer tokens
    const rawLeak =
      'Connection failed for postgresql://nitya_admin:SuperSecretDbPass!@pg.internal:5432/nityaayu with header Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const redacted = redactSensitiveText(rawLeak);
    assert.ok(!redacted.includes('SuperSecretDbPass!'));
    assert.ok(!redacted.includes('nitya_admin'));
    assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'));
    assert.ok(redacted.includes('[REDACTED_DATABASE_URI]'));
    assert.ok(redacted.includes('[REDACTED_TOKEN]'));

    // Verify HTTP security headers on API health, readiness, and public privacy routes
    const app = createApp();
    const healthRes = await request(app).get('/api/v1/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(healthRes.headers['x-frame-options'], 'DENY');
    assert.equal(healthRes.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.match(healthRes.headers['permissions-policy'] || '', /camera=\(\)/);
    assert.ok(!JSON.stringify(healthRes.body).includes(DEFAULT_TEST_JWT_SECRET));

    const readyRes = await request(app).get('/api/v1/health/ready');
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.body.data.status, 'ready');
  });

  it('2. Static Prisma Schema & Migration Chain Consistency Check: verifies all 4 migrations exist in deterministic order with non-destructive DDL and matching models', () => {
    const migrationsRoot = path.resolve(__dirname, '../prisma/migrations');
    const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
    assert.ok(fs.existsSync(schemaPath), 'schema.prisma must exist');
    const schemaText = fs.readFileSync(schemaPath, 'utf8');
    assert.match(schemaText, /homeCollectionAvailable\s+Boolean/);
    assert.match(schemaText, /centerVisitAvailable\s+Boolean/);

    const expectedMigrations = [
      '20261022000000_phase8b_real_backend_foundation',
      '20261023000000_phase10e_postgres_concurrency_indexes',
      '20261115000000_cp4_homecare_booking_active_unique_index',
      '20261119000000_cp45_partner_service_marketplace',
      '20261213000000_lab_dual_fulfillment',
      '20261214000000_lab_clinical_specimen_review',
    ];

    for (const dirName of expectedMigrations) {
      const sqlFile = path.join(migrationsRoot, dirName, 'migration.sql');
      assert.ok(fs.existsSync(sqlFile), `Migration file ${dirName}/migration.sql must exist`);
      const sqlText = fs.readFileSync(sqlFile, 'utf8');
      assert.ok(sqlText.length > 100, `Migration ${dirName} must not be empty`);
      // Verify no destructive DROP TABLE or TRUNCATE statements exist in any migration
      assert.ok(
        !/\bDROP\s+TABLE\b/i.test(sqlText),
        `Migration ${dirName} must not contain destructive DROP TABLE statements`
      );
      assert.ok(
        !/\bTRUNCATE\b/i.test(sqlText),
        `Migration ${dirName} must not contain destructive TRUNCATE statements`
      );
    }

    // Verify all 28 core + marketplace models exist in schema.prisma
    const requiredModels = [
      'User',
      'RevokedToken',
      'Patient',
      'PatientConsent',
      'HomeCareBooking',
      'StaffAvailability',
      'HomeCareAssignment',
      'HomeCareAttendance',
      'HomeCareCareTask',
      'AuditLog',
      'PartnerProfile',
      'PartnerPayoutAccount',
      'PartnerServiceCatalog',
      'LabClinicalReview',
      'PartnerServicePriceHistory',
      'PartnerAvailabilitySlot',
      'PlatformCommissionConfig',
      'MarketplaceBooking',
      'BookingRescheduleReceipt',
      'PaymentLedgerEntry',
      'PaymentWebhookEventReceipt',
      'PlatformRefundReserveAccount',
      'PlatformRefundReserveLedger',
      'RefundRequest',
      'PartnerSettlementLedger',
      'PartnerPayoutRequest',
      'ServiceDisputeTicket',
      'PartnerRecoveryLedger',
      'PartnerRecoveryDeduction',
    ];
    for (const modelName of requiredModels) {
      assert.match(
        schemaText,
        new RegExp(`model\\s+${modelName}\\s+\\{`),
        `schema.prisma must declare model ${modelName}`
      );
    }
  });

  it('3. Integrated Production Safety Journey: unverified partner blocking, FINANCE_ADMIN clinical firewall, cross-account isolation, and active-booking deletion guard', async () => {
    const app = createApp();

    // Register Patient A & Patient B via /api/v1/auth/register
    const regPatientA = await request(app).post('/api/v1/auth/register').send({
      mobile: '9111100001',
      password: 'Password123!',
      fullName: 'Patient Alpha',
      role: UserRole.PATIENT,
    });
    assert.equal(regPatientA.status, 201);
    const tokenPatientA = regPatientA.body.data.accessToken as string;
    const patientAUserId = regPatientA.body.data.user.id as string;
    const clinicalReviewDenied = await request(app)
      .get('/api/v1/admin/marketplace/lab-master-tests/clinical-review')
      .set('Authorization', `Bearer ${tokenPatientA}`);
    assert.equal(clinicalReviewDenied.status, 403, 'Patients must never access internal diagnostic SOP review records.');

    const regPatientB = await request(app).post('/api/v1/auth/register').send({
      mobile: '9111100002',
      password: 'Password123!',
      fullName: 'Patient Beta',
      role: UserRole.PATIENT,
    });
    assert.equal(regPatientB.status, 201);
    const tokenPatientB = regPatientB.body.data.accessToken as string;

    // Seed Partner (LAB), Operations Admin, and Finance Admin (admin roles cannot self-register via public endpoint)
    const { cryptoUtil } = await import('../src/common/utils/crypto.util.js');

    const partnerUserId = 'partner-lab-day4-001';
    testPrismaAdapter.seedTestUser({
      id: partnerUserId,
      mobile: '9111100003',
      role: UserRole.LAB,
      fullName: 'Nitya Lab Center',
    });
    const tokenPartner = cryptoUtil.signAccessToken({
      userId: partnerUserId,
      mobile: '9111100003',
      role: UserRole.LAB,
    });

    const opsAdminId = 'ops-admin-day4-001';
    testPrismaAdapter.seedTestUser({
      id: opsAdminId,
      mobile: '9111100004',
      role: UserRole.OPERATIONS_ADMIN,
      fullName: 'Ops Admin User',
    });
    const tokenOpsAdmin = cryptoUtil.signAccessToken({
      userId: opsAdminId,
      mobile: '9111100004',
      role: UserRole.OPERATIONS_ADMIN,
    });

    const clinicalAdminId = 'clinical-admin-day4-001';
    testPrismaAdapter.seedTestUser({
      id: clinicalAdminId,
      mobile: '9111100007',
      role: UserRole.CLINICAL_ADMIN,
      fullName: 'Clinical Admin User',
    });
    const tokenClinicalAdmin = cryptoUtil.signAccessToken({
      userId: clinicalAdminId,
      mobile: '9111100007',
      role: UserRole.CLINICAL_ADMIN,
    });

    const clinicalQueueBefore = await request(app)
      .get('/api/v1/admin/marketplace/lab-master-tests/clinical-review')
      .set('Authorization', `Bearer ${tokenClinicalAdmin}`);
    assert.equal(clinicalQueueBefore.status, 200);
    assert.ok(clinicalQueueBefore.body.data.totalCount >= 110);

    const clinicalReviewSaved = await request(app)
      .patch('/api/v1/admin/marketplace/lab-master-tests/LAB-HEM-CBC/clinical-review')
      .set('Authorization', `Bearer ${tokenClinicalAdmin}`)
      .send({
        status: 'VERIFIED',
        specimenType: 'Whole blood as specified by the laboratory method',
        tubeOrContainer: 'EDTA tube as specified by the validated analyzer SOP',
        additive: 'EDTA as specified by the tube manufacturer and method',
        requiredVolume: 'Minimum volume defined by the performing laboratory method',
        collectionMethod: 'Qualified phlebotomy staff follow the current approved collection SOP.',
        patientPreparation: 'No universal fasting instruction; follow the ordering clinician and laboratory instructions.',
        precautions: 'Confirm patient identity, label at collection, and apply patient-specific precautions.',
        storageAndTransport: 'Follow the validated method-specific time and temperature limits.',
        rejectionCriteria: 'Reject mislabeled, leaking, clotted or otherwise unsuitable samples per approved SOP.',
        contraindications: 'Record any test-specific precautions from the current validated method; do not infer none.',
        reviewNotes: 'Reviewed against the current laboratory SOP and analyzer instructions.',
      });
    assert.equal(clinicalReviewSaved.status, 200);
    assert.equal(clinicalReviewSaved.body.data.status, 'VERIFIED');



    const ownerId = 'owner-admin-day4-001';
    testPrismaAdapter.seedTestUser({
      id: ownerId,
      mobile: '9111100006',
      role: UserRole.SUPER_ADMIN,
      fullName: 'NityaAyu Owner',
    });
    const tokenOwner = cryptoUtil.signAccessToken({
      userId: ownerId,
      mobile: '9111100006',
      role: UserRole.SUPER_ADMIN,
    });

    const financeAdminId = 'finance-admin-day4-001';
    testPrismaAdapter.seedTestUser({
      id: financeAdminId,
      mobile: '9111100005',
      role: UserRole.FINANCE_ADMIN,
      fullName: 'Finance Admin User',
    });
    const tokenFinanceAdmin = cryptoUtil.signAccessToken({
      userId: financeAdminId,
      mobile: '9111100005',
      role: UserRole.FINANCE_ADMIN,
    });

    const financeClinicalReviewDenied = await request(app)
      .get('/api/v1/admin/marketplace/lab-master-tests/clinical-review')
      .set('Authorization', `Bearer ${tokenFinanceAdmin}`);
    assert.equal(financeClinicalReviewDenied.status, 403, 'Finance Admin must not access clinical specimen SOP reviews.');

    // 1. Partner creates profile (starts PENDING_ADMIN_REVIEW)
    // A partner with no submitted profile receives the expected 404 onboarding signal.
    const missingProfileRes = await request(app)
      .get('/api/v1/partner/marketplace/profile')
      .set('Authorization', `Bearer ${tokenPartner}`);
    assert.equal(missingProfileRes.status, 404);

    const createProfileRes = await request(app)
      .post('/api/v1/partner/marketplace/profile')
      .set('Authorization', `Bearer ${tokenPartner}`)
      .send({
        displayName: 'Nitya Lab Center',
        legalBusinessName: 'Nitya Diagnostics Pvt Ltd',
        registrationNumber: 'NABL-2026-DAY401',
        licenseAuthority: 'NABL India',
        licenseExpiryDate: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
        qualificationSummary: 'NABL Accredited Clinical Pathology Laboratory',
        yearsOfExperience: 10,
        serviceCity: 'Lucknow',
        servicePincode: '226001',
        serviceRadiusKm: 15,
        clinicAddress: '12 Civil Lines, Lucknow, UP 226001',
        submitForVerification: true,
      });
    assert.equal(createProfileRes.status, 201);
    const partnerProfileId = createProfileRes.body.data.id as string;

    // Pending partners can still view their own profile and approval status.
    const pendingProfileRes = await request(app)
      .get('/api/v1/partner/marketplace/profile')
      .set('Authorization', `Bearer ${tokenPartner}`);
    assert.equal(pendingProfileRes.status, 200);
    assert.equal(
      pendingProfileRes.body.data.verificationStatus,
      'PENDING_ADMIN_REVIEW'
    );

    // Operations and Clinical admins can review partner records without approval rights.
    for (const reviewToken of [tokenOpsAdmin, tokenClinicalAdmin]) {
      const reviewOverview = await request(app)
        .get('/api/v1/admin/marketplace/overview')
        .set('Authorization', `Bearer ${reviewToken}`);
      assert.equal(reviewOverview.status, 200);
      assert.ok(
        reviewOverview.body.data.partners.some(
          (partner: { id: string }) => partner.id === partnerProfileId
        )
      );
    }

    // Unverified partner does NOT appear in patient catalog discovery
    const catalogBeforeVerify = await request(app)
      .get('/api/v1/patient/marketplace/catalog')
      .set('Authorization', `Bearer ${tokenPatientA}`);
    assert.equal(catalogBeforeVerify.status, 200);
    assert.equal(catalogBeforeVerify.body.data.length, 0);

    // Pending partner cannot create services before the Owner's approval.
    const blockedServiceRes = await request(app)
      .post('/api/v1/partner/marketplace/services')
      .set('Authorization', `Bearer ${tokenPartner}`)
      .send({
        serviceCode: 'CBC_PANEL_BLOCKED',
        title: 'Blocked CBC Service',
        description: 'Must not be created before Owner approval',
        deliveryMode: 'SAMPLE_PICKUP',
        basePricePaise: 45000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
      });
    assert.equal(blockedServiceRes.status, 403);

    const blockedWorkspaceRes = await request(app)
      .get('/api/v1/partner/marketplace/workspace')
      .set('Authorization', `Bearer ${tokenPartner}`);
    assert.equal(blockedWorkspaceRes.status, 403);

    const blockedPayoutRes = await request(app)
      .post('/api/v1/partner/marketplace/payout-accounts')
      .set('Authorization', `Bearer ${tokenPartner}`)
      .send({
        payoutMethod: 'UPI_VPA',
        beneficiaryName: 'Pending Partner',
        upiId: 'pending.partner@upi',
      });
    assert.equal(blockedPayoutRes.status, 403);

    // Operations Admin cannot activate a partner; only the Owner can.
    const forbiddenOpsApproval = await request(app)
      .patch(`/api/v1/admin/marketplace/partners/${partnerProfileId}/verify`)
      .set('Authorization', `Bearer ${tokenOpsAdmin}`)
      .send({
        verificationStatus: 'VERIFIED_APPROVED',
        isPubliclyListed: true,
      });
    assert.equal(forbiddenOpsApproval.status, 403);

    const forbiddenClinicalApproval = await request(app)
      .patch(`/api/v1/admin/marketplace/partners/${partnerProfileId}/verify`)
      .set('Authorization', `Bearer ${tokenClinicalAdmin}`)
      .send({
        verificationStatus: 'VERIFIED_APPROVED',
        isPubliclyListed: true,
      });
    assert.equal(forbiddenClinicalApproval.status, 403);

    // Operations and Clinical admins cannot reject or suspend partners either.
    for (const [adminToken, roleName] of [
      [tokenOpsAdmin, 'Operations'],
      [tokenClinicalAdmin, 'Clinical'],
    ] as const) {
      for (const verificationStatus of ['REJECTED', 'SUSPENDED'] as const) {
        const forbiddenStatusChange = await request(app)
          .patch(`/api/v1/admin/marketplace/partners/${partnerProfileId}/verify`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            verificationStatus,
            rejectionReason: `${roleName} Admin must not set ${verificationStatus}`,
            isPubliclyListed: false,
          });
        assert.equal(forbiddenStatusChange.status, 403);
      }
    }

    const verifyPartnerRes = await request(app)
      .patch(`/api/v1/admin/marketplace/partners/${partnerProfileId}/verify`)
      .set('Authorization', `Bearer ${tokenOwner}`)
      .send({
        verificationStatus: 'VERIFIED_APPROVED',
        isPubliclyListed: true,
      });
    assert.equal(verifyPartnerRes.status, 200);

    const createServiceRes = await request(app)
      .post('/api/v1/partner/marketplace/services')
      .set('Authorization', `Bearer ${tokenPartner}`)
      .send({
        serviceCode: 'CBC_PANEL_01',
        title: 'Complete Blood Count (CBC)',
        titleHindi: 'पूर्ण रक्त गणना (CBC)',
        description: 'Home sample collection CBC test with NABL certified report',
        deliveryMode: 'SAMPLE_PICKUP',
        basePricePaise: 45000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
        preparationInstructions: 'No fasting required',
      });
    assert.equal(createServiceRes.status, 201);
    const serviceId = createServiceRes.body.data.id as string;

    // Unapproved service is still hidden from patient catalog
    const catalogBeforeServiceApprove = await request(app)
      .get('/api/v1/patient/marketplace/catalog')
      .set('Authorization', `Bearer ${tokenPatientA}`);
    assert.equal(catalogBeforeServiceApprove.status, 200);
    assert.equal(catalogBeforeServiceApprove.body.data.length, 0);

    // Approve service and create availability slot
    const approveServiceRes = await request(app)
      .patch(`/api/v1/admin/marketplace/services/${serviceId}/approve`)
      .set('Authorization', `Bearer ${tokenOpsAdmin}`)
      .send({
        approvalStatus: 'APPROVED',
      });
    assert.equal(approveServiceRes.status, 200);

    const slotStart = new Date(Date.now() + 2 * 3600 * 1000);
    const slotEnd = new Date(slotStart.getTime() + 60 * 60 * 1000);
    const slotRes = await request(app)
      .post('/api/v1/partner/marketplace/availability-slots')
      .set('Authorization', `Bearer ${tokenPartner}`)
      .send({
        serviceCatalogId: serviceId,
        slotStartTime: slotStart.toISOString(),
        slotEndTime: slotEnd.toISOString(),
        maxConcurrentCapacity: 2,
      });
    assert.equal(slotRes.status, 201);
    const slotId = slotRes.body.data.id as string;

    // 3. Patient A grants MARKETPLACE_SERVICE_DELIVERY consent via privacy endpoint
    const grantConsentRes = await request(app)
      .post('/api/v1/patient/privacy/consents')
      .set('Authorization', `Bearer ${tokenPatientA}`)
      .send({
        purpose: 'MARKETPLACE_SERVICE_DELIVERY',
        isGranted: true,
      });
    assert.equal(grantConsentRes.status, 200);

    const createBookingRes = await request(app)
      .post('/api/v1/patient/marketplace/bookings')
      .set('Authorization', `Bearer ${tokenPatientA}`)
      .send({
        idempotencyKey: 'day4-idem-booking-001',
        partnerProfileId,
        serviceCatalogId: serviceId,
        availabilitySlotId: slotId,
        patientAddress: '45 Hazratganj, Lucknow, UP 226001',
        clinicalNotes: 'Morning sample pickup',
      });
    assert.equal(createBookingRes.status, 201);
    const bookingId = createBookingRes.body.data.id as string;

    // 4. Cross-account isolation: Patient B cannot view or cancel Patient A's booking
    const crossPatientCancel = await request(app)
      .post(`/api/v1/patient/marketplace/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${tokenPatientB}`)
      .send({ cancellationReason: 'Attempted cross-patient cancel' });
    assert.ok(crossPatientCancel.status === 403 || crossPatientCancel.status === 404);

    // 5. FINANCE_ADMIN clinical firewall: blocked from accessing clinical home-care bookings & privacy overview
    const financeClinicalAttempt = await request(app)
      .get('/api/v1/admin/home-care/bookings')
      .set('Authorization', `Bearer ${tokenFinanceAdmin}`);
    assert.equal(financeClinicalAttempt.status, 403);

    const financePrivacyAuditAttempt = await request(app)
      .get('/api/v1/admin/privacy/overview')
      .set('Authorization', `Bearer ${tokenFinanceAdmin}`);
    assert.equal(financePrivacyAuditAttempt.status, 403);

    // 6. Active booking blocks permanent account deletion until resolved
    const lifecycleWhileActive = await request(app)
      .get('/api/v1/patient/privacy/retention-summary')
      .set('Authorization', `Bearer ${tokenPatientA}`);
    assert.equal(lifecycleWhileActive.status, 200);
    assert.equal(lifecycleWhileActive.body.data.hasActiveBlockers, true);
    assert.equal(lifecycleWhileActive.body.data.activeMarketplaceBookingsCount, 1);
  });
});
