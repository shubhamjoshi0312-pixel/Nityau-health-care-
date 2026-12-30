import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  CommissionScopeType,
  ConsentPurpose,
  DisputeTicketStatus,
  MarketplaceBookingStatus,
  MarketplacePaymentStatus,
  MarketplaceRefundStatus,
  MarketplaceSettlementStatus,
  PartnerCategory,
  PartnerRecoveryStatus,
  PartnerVerificationStatus,
  PaymentChannelType,
  PaymentLedgerEntryType,
  PaymentVerificationStatus,
  PayoutAccountVerificationStatus,
  PayoutMethodType,
  PayoutRequestStatus,
  RecoveryDeductionMethod,
  RefundAllocationMode,
  ServiceApprovalStatus,
  ServiceDeliveryMode,
} from '@prisma/client';
import { createApp } from '../src/app.js';
import { auditService } from '../src/common/services/audit.service.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import {
  computeWebhookHmacSignature,
  cryptoUtil,
  getWebhookSigningSecret,
} from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { marketplaceService } from '../src/modules/marketplace/marketplace.service.js';
import { USER_ROLE_TO_PARTNER_CATEGORY } from '../src/modules/marketplace/marketplace.types.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

interface HttpResponse {
  status: number;
  body: any;
}

async function sendRequest(
  baseUrl: string,
  method: string,
  path: string,
  options?: {
    token?: string;
    body?: unknown;
    rawBody?: Buffer;
    headers?: Record<string, string>;
  }
): Promise<HttpResponse> {
  const url = new URL(path, baseUrl);
  const payloadBuffer = options?.rawBody
    ? options.rawBody
    : options?.body !== undefined
      ? Buffer.from(JSON.stringify(options.body), 'utf8')
      : undefined;

  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payloadBuffer
            ? {
                'Content-Type': 'application/json',
                'Content-Length': String(payloadBuffer.byteLength),
              }
            : {}),
          ...(options?.token ? { Authorization: `Bearer ${options.token}` } : {}),
          ...(options?.headers ?? {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: any = text;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            // Keep raw string if not JSON
          }
          resolve({ status: res.statusCode ?? 500, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payloadBuffer) {
      req.write(payloadBuffer);
    }
    req.end();
  });
}

describe('Phase 11 (Checkpoint 4.5-B1): Partner Service Marketplace Backend Suite [IN_MEMORY_ADAPTER]', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    injectTestDatabaseAdapter(testPrismaAdapter);
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    injectTestDatabaseAdapter(null);
  });

  beforeEach(() => {
    testPrismaAdapter.reset();
    auditService.clearTestStore();
  });

  function seedActor(role: UserRole, suffix?: string) {
    const id = crypto.randomUUID();
    const mobile = `9${Math.floor(100000000 + Math.random() * 899999999)}`;
    testPrismaAdapter.seedTestUser({
      id,
      mobile,
      role,
      fullName: `${role}_${suffix ?? id.slice(0, 5)}`,
    });
    const token = cryptoUtil.signAccessToken({ userId: id, mobile, role });
    return { id, mobile, role, token };
  }

  async function seedPatientWithConsent(suffix = 'A') {
    const actor = seedActor(UserRole.PATIENT, suffix);
    const patient = await prisma.patient.create({
      data: {
        id: crypto.randomUUID(),
        patientId: `NTA-2026-${Math.floor(100000 + Math.random() * 899999)}`,
        userId: actor.id,
        fullName: `Patient ${suffix}`,
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      },
    });
    const consent = await prisma.patientConsent.create({
      data: {
        patientUserId: actor.id,
        patientProfileId: patient.id,
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
        grantedAt: new Date(),
      },
    });
    return { ...actor, patient, consent };
  }

  async function seedVerifiedPartnerWithServiceAndSlot(options?: {
    role?: UserRole;
    basePricePaise?: number;
    homeVisitFeePaise?: number;
    durationMinutes?: number;
    maxConcurrentCapacity?: number;
    slotStartOffsetMinutes?: number;
    slotDurationMinutes?: number;
  }) {
    const role = options?.role ?? UserRole.DOCTOR;
    const partnerActor = seedActor(role);
    const ownerActor = seedActor(UserRole.SUPER_ADMIN);
    const opsAdmin = seedActor(UserRole.OPERATIONS_ADMIN);
    const financeAdmin = seedActor(UserRole.FINANCE_ADMIN);

    const regRes = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/profile', {
      token: partnerActor.token,
      body: {
        displayName: `Dr. ${partnerActor.id.slice(0, 6)} Clinic`,
        legalBusinessName: 'NityaAyu Partner Clinic LLP',
        registrationNumber: `NMC-${partnerActor.id.slice(0, 8).toUpperCase()}`,
        licenseAuthority: 'National Medical Commission',
        licenseExpiryDate: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
        qualificationSummary: 'MBBS, MD Internal Medicine',
        yearsOfExperience: 12,
        serviceCity: 'Jaipur',
        servicePincode: '302001',
        serviceRadiusKm: 15,
        clinicAddress: '101 MI Road, Jaipur, Rajasthan 302001',
        submitForVerification: true,
      },
    });
    assert.equal(regRes.status, 201);
    const profileId = regRes.body.data.id as string;

    const verifyRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${profileId}/verify`,
      {
        token: ownerActor.token,
        body: {
          verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
          isPubliclyListed: true,
        },
      }
    );
    assert.equal(verifyRes.status, 200);

    const payoutAccRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-accounts',
      {
        token: partnerActor.token,
        body: {
          payoutMethod: PayoutMethodType.UPI_VPA,
          beneficiaryName: 'NityaAyu Partner Clinic LLP',
          upiId: 'clinic.partner@upi',
        },
      }
    );
    assert.equal(payoutAccRes.status, 201);
    const payoutAccountId = payoutAccRes.body.data.id as string;

    const rejectedBankPayoutRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-accounts',
      {
        token: partnerActor.token,
        body: {
          payoutMethod: PayoutMethodType.BANK_IMPS_NEFT,
          beneficiaryName: 'Bank Details Must Not Be Collected',
          accountNumber: '123456789012',
          ifscCode: 'HDFC0001234',
        },
      }
    );
    assert.equal(rejectedBankPayoutRes.status, 400);

    const verifyAccRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/payout-accounts/${payoutAccountId}/verify`,
      {
        token: financeAdmin.token,
        body: {
          verificationStatus: PayoutAccountVerificationStatus.VERIFIED,
        },
      }
    );
    assert.equal(verifyAccRes.status, 200);

    let serviceId: string;
    if (role === UserRole.LAB) {
      const selectionRes = await sendRequest(
        baseUrl,
        'POST',
        '/api/v1/partner/marketplace/lab-test-selections',
        { token: partnerActor.token, body: { serviceCode: 'LAB_CBC' } }
      );
      assert.equal(selectionRes.status, 201);
      const selectionId = selectionRes.body.data.id as string;
      const priceRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/partner/marketplace/lab-test-selections/${selectionId}`,
        {
          token: partnerActor.token,
          body: {
            basePricePaise: options?.basePricePaise ?? 100_000,
            durationMinutes: options?.durationMinutes ?? 60,
            preparationNotes: 'Keep recent reports ready',
          },
        }
      );
      assert.equal(priceRes.status, 200);
      const submitRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/partner/marketplace/lab-test-selections/${selectionId}/submit`,
        { token: partnerActor.token, body: {} }
      );
      assert.equal(submitRes.status, 200);
      const queueRes = await sendRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/marketplace/lab-test-selections',
        { token: opsAdmin.token }
      );
      assert.equal(queueRes.status, 200);
      assert.ok(queueRes.body.data.some((item: any) => item.id === selectionId));
      const reviewRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/lab-test-selections/${selectionId}/review`,
        { token: opsAdmin.token, body: { decision: 'APPROVE' } }
      );
      assert.equal(reviewRes.status, 200);
      serviceId = reviewRes.body.data.serviceCatalog.id as string;
    } else {
      const svcRes = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/services', {
        token: partnerActor.token,
        body: {
          serviceCode: `CONSULT_${partnerActor.id.slice(0, 6).toUpperCase()}`,
          title: 'Specialist Home Consultation',
          titleHindi: 'विशेषज्ञ गृह परामर्श',
          description: 'Comprehensive specialist physician home visit & clinical assessment',
          deliveryMode: ServiceDeliveryMode.HOME_VISIT,
          basePricePaise: options?.basePricePaise ?? 100_000,
          homeVisitFeePaise: options?.homeVisitFeePaise ?? 20_000,
          durationMinutes: options?.durationMinutes ?? 60,
          preparationInstructions: 'Keep recent blood reports ready',
        },
      });
      assert.equal(svcRes.status, 201);
      serviceId = svcRes.body.data.id as string;

      const approveSvcRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/services/${serviceId}/approve`,
        {
          token: opsAdmin.token,
          body: {
            approvalStatus: ServiceApprovalStatus.APPROVED,
          },
        }
      );
      assert.equal(approveSvcRes.status, 200);
    }

    const startOffsetMs = (options?.slotStartOffsetMinutes ?? 120) * 60 * 1000;
    const slotDurationMs = (options?.slotDurationMinutes ?? 60) * 60 * 1000;
    const slotStart = new Date(Date.now() + startOffsetMs);
    const slotEnd = new Date(slotStart.getTime() + slotDurationMs);

    const slotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: partnerActor.token,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: slotStart.toISOString(),
          slotEndTime: slotEnd.toISOString(),
          maxConcurrentCapacity: options?.maxConcurrentCapacity ?? 1,
        },
      }
    );
    assert.equal(slotRes.status, 201);
    const slotId = slotRes.body.data.id as string;

    // Labs may only turn bookings ON after an approved priced test and a future
    // unblocked slot with remaining capacity have both been configured.
    const enableBookingsRes = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      { token: partnerActor.token, body: { isAcceptingBookings: true } }
    );
    assert.equal(enableBookingsRes.status, 200);
    assert.equal(enableBookingsRes.body.data.isAcceptingBookings, true);

    return {
      partnerActor,
      ownerActor,
      opsAdmin,
      financeAdmin,
      profileId,
      payoutAccountId,
      serviceId,
      slotId,
      slotStart,
      slotEnd,
    };
  }

  it('blocks an approved partner profile when its category does not match the authenticated role', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.DOCTOR });

    await prisma.partnerProfile.update({
      where: { id: setup.profileId },
      data: { partnerCategory: PartnerCategory.PHARMACY },
    });

    const workspace = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/workspace',
      { token: setup.partnerActor.token }
    );
    assert.equal(workspace.status, 403);
    assert.match(
      String(workspace.body.error?.message ?? workspace.body.message ?? ''),
      /category does not match/i
    );
  });

  it('verified laboratories cannot turn bookings ON until an approved priced test exists', async () => {
    const labActor = seedActor(UserRole.LAB, 'LAB_NO_APPROVED_TEST');
    const ownerActor = seedActor(UserRole.SUPER_ADMIN, 'LAB_TEST_OWNER');

    const registration = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/profile', {
      token: labActor.token,
      body: {
        displayName: 'Test Laboratory',
        legalBusinessName: 'Test Laboratory',
        registrationNumber: `LAB-NO-TEST-${labActor.id.slice(0, 8)}`,
        licenseAuthority: 'Rajasthan State Healthcare Council',
        licenseExpiryDate: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
        qualificationSummary: 'Registered diagnostic laboratory',
        yearsOfExperience: 5,
        serviceCity: 'Jaipur',
        servicePincode: '302001',
        serviceRadiusKm: 10,
        clinicAddress: 'Test address, Jaipur',
        submitForVerification: true,
      },
    });
    assert.equal(registration.status, 201);

    const approval = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${registration.body.data.id}/verify`,
      {
        token: ownerActor.token,
        body: {
          verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
          isPubliclyListed: true,
        },
      }
    );
    assert.equal(approval.status, 200);
    assert.equal(approval.body.data.isAcceptingBookings, false);
    assert.equal(approval.body.data.isPubliclyListed, false);

    const enable = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      { token: labActor.token, body: { isAcceptingBookings: true } }
    );
    assert.equal(enable.status, 409);
    assert.match(
      String(enable.body.message ?? enable.body.error?.message ?? ''),
      /at least one lab test.*set its price.*admin approval/i
    );

    const disable = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      { token: labActor.token, body: { isAcceptingBookings: false } }
    );
    assert.equal(disable.status, 200);
    assert.equal(disable.body.data.isAcceptingBookings, false);
  });

  it('verified laboratories cannot turn bookings ON without a future slot with remaining capacity', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });
    await prisma.partnerAvailabilitySlot.update({
      where: { id: setup.slotId },
      data: { isBlocked: true },
    });

    const disable = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      { token: setup.partnerActor.token, body: { isAcceptingBookings: false } }
    );
    assert.equal(disable.status, 200);
    assert.equal(disable.body.data.isAcceptingBookings, false);

    const enable = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      { token: setup.partnerActor.token, body: { isAcceptingBookings: true } }
    );
    assert.equal(enable.status, 409);
    assert.match(
      String(enable.body.message ?? enable.body.error?.message ?? ''),
      /future available time slot/i
    );
  });

  it('admin marketplace routes reject roles outside their assigned permission boundaries', async () => {
    const operationsAdmin = seedActor(UserRole.OPERATIONS_ADMIN, 'ROLE_DENIAL_OPS');
    const financeAdmin = seedActor(UserRole.FINANCE_ADMIN, 'ROLE_DENIAL_FINANCE');

    const deniedRequests: Array<{ role: string; token: string; method: string; path: string }> = [
      { role: 'FINANCE_ADMIN', token: financeAdmin.token, method: 'PATCH', path: '/api/v1/admin/marketplace/services/not-a-real-service/approve' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'PATCH', path: '/api/v1/admin/marketplace/payout-accounts/not-a-real-account/verify' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/commission-configs' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/settlements/release-mature' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/payments/not-a-real-payment/verify' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/refund-reserve/top-up' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/refunds/not-a-real-refund/process' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/payout-requests/not-a-real-payout/settle' },
      { role: 'OPERATIONS_ADMIN', token: operationsAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/recoveries/not-a-real-recovery/resolve' },
      { role: 'FINANCE_ADMIN', token: financeAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/bookings/not-a-real-booking/resolve-unresponsive' },
      { role: 'FINANCE_ADMIN', token: financeAdmin.token, method: 'POST', path: '/api/v1/admin/marketplace/disputes/not-a-real-dispute/resolve' },
    ];

    for (const request of deniedRequests) {
      const response = await sendRequest(baseUrl, request.method, request.path, {
        token: request.token,
        body: {},
      });
      assert.equal(
        response.status,
        403,
        request.role + ' must be denied from ' + request.method + ' ' + request.path
      );
    }
  });

  it('0b. Inactive video consultation and medicine delivery service modes are rejected', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot();
    for (const deliveryMode of [
      ServiceDeliveryMode.TELECONSULTATION,
      ServiceDeliveryMode.MEDICINE_DELIVERY,
    ]) {
      const rejected = await sendRequest(
        baseUrl,
        'POST',
        '/api/v1/partner/marketplace/services',
        {
          token: setup.partnerActor.token,
          body: {
            serviceCode: `INACTIVE_${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            title: 'Inactive service mode test',
            description: 'Test-only inactive service mode.',
            deliveryMode,
            basePricePaise: 10000,
            homeVisitFeePaise: 0,
            durationMinutes: 30,
          },
        }
      );
      assert.equal(rejected.status, 400);
    }
  });

  it('0. Legacy bank payout destinations cannot be used for new payout requests', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot();
    const legacyBankAccount = await prisma.partnerPayoutAccount.create({
      data: {
        partnerProfileId: setup.profileId,
        payoutMethod: PayoutMethodType.BANK_IMPS_NEFT,
        beneficiaryName: 'Legacy Bank Destination',
        accountDetailsEncrypted: 'test-only-encrypted-payload',
        accountDestinationHash: crypto.createHash('sha256').update('legacy-bank').digest('hex'),
        maskedDestination: '****1234',
        verificationStatus: PayoutAccountVerificationStatus.VERIFIED,
        verifiedByAdminUserId: setup.financeAdmin.id,
        verifiedAt: new Date(),
        isActive: true,
      },
    });

    const blocked = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-requests',
      {
        token: setup.partnerActor.token,
        body: {
          idempotencyKey: `legacy-bank-${crypto.randomUUID()}`,
          payoutAccountId: legacyBankAccount.id,
        },
      }
    );
    assert.equal(blocked.status, 403);
    assert.match(String(blocked.body.message ?? blocked.body.error?.message ?? ''), /UPI VPA/i);
  });

  it('1. 11-Role Partner Onboarding, AES-256-GCM Encryption, License Hash Uniqueness, and Admin Approval Workflow', async () => {
    const opsAdmin = seedActor(UserRole.OPERATIONS_ADMIN);
    const ownerActor = seedActor(UserRole.SUPER_ADMIN);
    const supportAdmin = seedActor(UserRole.SUPPORT_ADMIN);

    // Verify all 11 partner roles map cleanly and can onboard
    const allPartnerRoles: UserRole[] = [
      UserRole.DOCTOR,
      UserRole.LAB,
      UserRole.STAFF_NURSE,
      UserRole.CRITICAL_CARE_NURSE,
      UserRole.ICU_NURSE,
      UserRole.GDA,
      UserRole.PHYSIOTHERAPIST,
      UserRole.PHLEBOTOMIST,
      UserRole.PHARMACY,
      UserRole.DELIVERY,
      UserRole.HOSPITAL,
    ];

    let firstLicenseNumber = '';
    for (let i = 0; i < allPartnerRoles.length; i++) {
      const role = allPartnerRoles[i];
      const actor = seedActor(role, `R${i}`);
      const regNumber = `LIC-2026-ROLE-${i}-${actor.id.slice(0, 6).toUpperCase()}`;
      if (i === 0) firstLicenseNumber = regNumber;

      const res = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/profile', {
        token: actor.token,
        body: {
          displayName: `Partner ${role}`,
          registrationNumber: regNumber,
          licenseAuthority: 'Rajasthan State Healthcare Council',
          licenseExpiryDate: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
          qualificationSummary: `Certified ${role} Provider`,
          yearsOfExperience: 5,
          serviceCity: 'Jaipur',
          servicePincode: '302001',
          serviceRadiusKm: 20,
          clinicAddress: 'Sector 5 Malviya Nagar Jaipur',
          submitForVerification: true,
        },
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.partnerCategory, USER_ROLE_TO_PARTNER_CATEGORY[role]);
      assert.equal(res.body.data.verificationStatus, PartnerVerificationStatus.PENDING_ADMIN_REVIEW);
      // Verify raw registrationNumberEncrypted and clinicAddressEncrypted are stripped from response
      assert.equal(res.body.data.registrationNumberEncrypted, undefined);
      assert.equal(res.body.data.clinicAddressEncrypted, undefined);
      assert.ok(res.body.data.licenseNumberMasked.endsWith(regNumber.slice(-4)));

      // Verify SUPPORT_ADMIN cannot verify partner profiles (403)
      const forbiddenVerify = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/partners/${res.body.data.id}/verify`,
        {
          token: supportAdmin.token,
          body: {
            verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
          },
        }
      );
      assert.equal(forbiddenVerify.status, 403);

      // Verify OPERATIONS_ADMIN cannot approve; only the Owner can activate partners.
      const approveRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/partners/${res.body.data.id}/verify`,
        {
          token: opsAdmin.token,
          body: {
            verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
            isPubliclyListed: true,
          },
        }
      );
      assert.equal(approveRes.status, 403);

      const ownerApproveRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/partners/${res.body.data.id}/verify`,
        {
          token: ownerActor.token,
          body: {
            verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
            isPubliclyListed: true,
          },
        }
      );
      assert.equal(ownerApproveRes.status, 200);
      const approvedPartner = ownerApproveRes;
      assert.equal(
        approvedPartner.body.data.verificationStatus,
        PartnerVerificationStatus.VERIFIED_APPROVED
      );
      const isLabWithoutApprovedTest = role === UserRole.LAB;
      assert.equal(approvedPartner.body.data.isPubliclyListed, !isLabWithoutApprovedTest);
      assert.equal(approvedPartner.body.data.isAcceptingBookings, !isLabWithoutApprovedTest);
    }

    // Duplicate license number across another partner account must return 409 CONFLICT
    const duplicateDoctor = seedActor(UserRole.DOCTOR, 'DUP');
    const dupRes = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/profile', {
      token: duplicateDoctor.token,
      body: {
        displayName: 'Duplicate License Doctor',
        registrationNumber: firstLicenseNumber,
        licenseAuthority: 'NMC',
        licenseExpiryDate: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
        qualificationSummary: 'MBBS',
        yearsOfExperience: 3,
        serviceCity: 'Jaipur',
        servicePincode: '302001',
      },
    });
    assert.equal(dupRes.status, 409);
  });

  it('1b. Unpriced lab test selections remain private until priced, submitted, and approved', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });
    const createSelection = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-test-selections',
      { token: setup.partnerActor.token, body: { serviceCode: 'LAB_HBA1C' } }
    );
    assert.equal(createSelection.status, 201);
    const selectionId = createSelection.body.data.id as string;

    const patient = await seedPatientWithConsent('LAB_DRAFT_VISIBILITY');
    const catalogBeforePricing = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Jaipur',
      { token: patient.token }
    );
    assert.equal(catalogBeforePricing.status, 200);
    assert.ok(
      catalogBeforePricing.body.data.some(
        (item: any) => item.service.id === setup.serviceId
      ),
      'The fixture-approved CBC service should remain visible'
    );
    assert.equal(
      catalogBeforePricing.body.data.some(
        (item: any) => item.service.serviceCode === 'LAB_HBA1C'
      ),
      false,
      'The newly created, unpriced HbA1c selection must remain hidden'
    );

    const submitWithoutPrice = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/lab-test-selections/${selectionId}/submit`,
      { token: setup.partnerActor.token, body: {} }
    );
    assert.equal(submitWithoutPrice.status, 400);

    const priceSelection = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/partner/marketplace/lab-test-selections/${selectionId}`,
      {
        token: setup.partnerActor.token,
        body: {
          basePricePaise: 15_000,
          durationMinutes: 30,
          preparationNotes: 'Lab confirms specimen handling before collection.',
        },
      }
    );
    assert.equal(priceSelection.status, 200);

    const submitSelection = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/lab-test-selections/${selectionId}/submit`,
      { token: setup.partnerActor.token, body: {} }
    );
    assert.equal(submitSelection.status, 200);

    const reviewQueue = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/lab-test-selections',
      { token: setup.opsAdmin.token }
    );
    assert.equal(reviewQueue.status, 200);
    assert.ok(reviewQueue.body.data.some((item: any) => item.id === selectionId));

    const approveSelection = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/lab-test-selections/${selectionId}/review`,
      { token: setup.opsAdmin.token, body: { decision: 'APPROVE' } }
    );
    assert.equal(approveSelection.status, 200);
    assert.ok(approveSelection.body.data.serviceCatalog.id);

    const catalogAfterApprovalWithoutSlot = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Jaipur',
      { token: patient.token }
    );
    assert.equal(catalogAfterApprovalWithoutSlot.status, 200);
    assert.equal(
      catalogAfterApprovalWithoutSlot.body.data.some(
        (item: any) => item.service.id === approveSelection.body.data.serviceCatalog.id
      ),
      false,
      'An approved lab test remains hidden until the lab adds an available slot for it'
    );

    const testSlotStart = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const testSlot = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: approveSelection.body.data.serviceCatalog.id,
          slotStartTime: testSlotStart.toISOString(),
          slotEndTime: new Date(testSlotStart.getTime() + 60 * 60 * 1000).toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(testSlot.status, 201);

    const catalogAfterApproval = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Jaipur',
      { token: patient.token }
    );
    assert.equal(catalogAfterApproval.status, 200);
    assert.ok(
      catalogAfterApproval.body.data.some(
        (item: any) => item.service.id === approveSelection.body.data.serviceCatalog.id
      ),
      'The approved and scheduled lab test must appear in patient discovery'
    );

    // The same master test may be offered separately at the laboratory facility.
    const clinicSelection = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-test-selections',
      {
        token: setup.partnerActor.token,
        body: { serviceCode: 'LAB_HBA1C', deliveryMode: 'CLINIC_OR_FACILITY' },
      }
    );
    assert.equal(clinicSelection.status, 201);
    assert.equal(clinicSelection.body.data.deliveryMode, 'CLINIC_OR_FACILITY');

    const clinicPrice = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/partner/marketplace/lab-test-selections/${clinicSelection.body.data.id}`,
      {
        token: setup.partnerActor.token,
        body: { basePricePaise: 25_000, durationMinutes: 45 },
      }
    );
    assert.equal(clinicPrice.status, 200);

    const clinicSubmit = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/lab-test-selections/${clinicSelection.body.data.id}/submit`,
      { token: setup.partnerActor.token, body: {} }
    );
    assert.equal(clinicSubmit.status, 200);

    const clinicApprove = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/lab-test-selections/${clinicSelection.body.data.id}/review`,
      { token: setup.opsAdmin.token, body: { decision: 'APPROVE' } }
    );
    assert.equal(clinicApprove.status, 200);
    assert.equal(clinicApprove.body.data.serviceCatalog.deliveryMode, 'CLINIC_OR_FACILITY');
    assert.equal(clinicApprove.body.data.serviceCatalog.serviceCode, 'LAB_HBA1C_C');

    const clinicSlotStart = new Date(Date.now() + 10 * 60 * 60 * 1000);
    const clinicSlot = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: clinicApprove.body.data.serviceCatalog.id,
          slotStartTime: clinicSlotStart.toISOString(),
          slotEndTime: new Date(clinicSlotStart.getTime() + 60 * 60 * 1000).toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(clinicSlot.status, 201);

    const catalogWithBothModes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Jaipur',
      { token: patient.token }
    );
    assert.equal(catalogWithBothModes.status, 200);
    const visibleModes = catalogWithBothModes.body.data
      .filter((item: any) => item.service.title === 'HbA1c')
      .map((item: any) => item.service.deliveryMode);
    assert.ok(visibleModes.includes('SAMPLE_PICKUP'));
    assert.ok(visibleModes.includes('CLINIC_OR_FACILITY'));
  });

  it('1c. Laboratories without a future available slot are hidden from patient discovery', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });
    await prisma.partnerAvailabilitySlot.update({
      where: { id: setup.slotId },
      data: { isBlocked: true },
    });

    const patient = await seedPatientWithConsent('LAB_NO_AVAILABLE_SLOT');
    const catalog = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Jaipur',
      { token: patient.token }
    );

    assert.equal(catalog.status, 200);
    assert.equal(
      catalog.body.data.some((item: any) => item.service.id === setup.serviceId),
      false,
      'A laboratory test without an available future slot must not be advertised to patients'
    );
  });

  it('1c-1. Home Sample Collection discovery includes approved lab sample-pickup services', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });
    const patient = await seedPatientWithConsent('LAB_HOME_SAMPLE_DISCOVERY');

    const catalog = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?category=PHLEBOTOMIST&city=Jaipur',
      { token: patient.token }
    );

    assert.equal(catalog.status, 200);
    assert.ok(
      catalog.body.data.some((item: any) => item.service.id === setup.serviceId),
      'An approved laboratory SAMPLE_PICKUP service must appear in Home Sample Collection discovery'
    );
  });

  it('1d. Lab test selections are isolated to the owning laboratory', async () => {
    const labA = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });
    const labB = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });

    const labASelections = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/lab-test-selections',
      { token: labA.partnerActor.token }
    );
    assert.equal(labASelections.status, 200);
    assert.ok(labASelections.body.data.length > 0);
    const selectionId = labASelections.body.data[0].id as string;

    const labBSelections = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/lab-test-selections',
      { token: labB.partnerActor.token }
    );
    assert.equal(labBSelections.status, 200);
    assert.equal(
      labBSelections.body.data.some((item: any) => item.id === selectionId),
      false,
      'A different laboratory must not see another laboratory selection'
    );

    const crossLabEdit = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/partner/marketplace/lab-test-selections/${selectionId}`,
      {
        token: labB.partnerActor.token,
        body: { basePricePaise: 50000, durationMinutes: 30 },
      }
    );
    assert.equal(crossLabEdit.status, 404);
  });

  it('requires a patient address for home-visit and sample-pickup bookings', async () => {
    const doctor = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.DOCTOR });
    const patient = await seedPatientWithConsent('HomeAddressDoctor');
    const missingDoctorAddress = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-home-doctor-address-missing',
          partnerProfileId: doctor.profileId,
          serviceCatalogId: doctor.serviceId,
          availabilitySlotId: doctor.slotId,
        },
      }
    );
    assert.equal(missingDoctorAddress.status, 400);
    assert.match(String(missingDoctorAddress.body.message ?? missingDoctorAddress.body.error?.message ?? missingDoctorAddress.body.error ?? ''), /service address is required/i);

    const doctorBooking = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-home-doctor-address-present',
          partnerProfileId: doctor.profileId,
          serviceCatalogId: doctor.serviceId,
          availabilitySlotId: doctor.slotId,
          patientAddress: 'House 12, Todabhim, Rajasthan 321611',
        },
      }
    );
    assert.equal(doctorBooking.status, 201);

    const lab = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.LAB });
    const labPatient = await seedPatientWithConsent('SamplePickupAddress');
    const missingLabAddress = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: labPatient.token,
        body: {
          idempotencyKey: 'idem-sample-pickup-address-missing',
          partnerProfileId: lab.profileId,
          serviceCatalogId: lab.serviceId,
          availabilitySlotId: lab.slotId,
        },
      }
    );
    assert.equal(missingLabAddress.status, 400);
    assert.match(String(missingLabAddress.body.message ?? missingLabAddress.body.error?.message ?? missingLabAddress.body.error ?? ''), /service address is required/i);
  });

  it('2. Service Catalog Pricing, Price History Audit Trail, and 4-Tier 5% Commission Precedence', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000, // ₹1,000
      homeVisitFeePaise: 25_000, // ₹250
    });
    const patient = await seedPatientWithConsent('CommTest');

    // Retroactive commission changes are prohibited: reject the request before
    // it can rewrite any existing effective window or commission history.
    const backdatedCommissionReason = 'Reject retroactive commission rate test';
    const backdatedCommissionRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/commission-configs',
      {
        token: setup.financeAdmin.token,
        body: {
          scopeType: CommissionScopeType.GLOBAL_DEFAULT,
          commissionBasisPoints: 900,
          homeVisitFeeCommissionBps: 900,
          effectiveFrom: new Date(Date.now() - 60 * 1000).toISOString(),
          reason: backdatedCommissionReason,
        },
      }
    );
    assert.equal(backdatedCommissionRes.status, 400);
    const rejectedBackdatedRows = await prisma.platformCommissionConfig.findMany({
      where: { reason: backdatedCommissionReason },
    });
    assert.equal(rejectedBackdatedRows.length, 0);

    // Update service price and verify PartnerServicePriceHistory is created while existing booking snapshots remain immutable
    const priceUpdateRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/partner/marketplace/services/${setup.serviceId}`,
      {
        token: setup.partnerActor.token,
        body: {
          basePricePaise: 150_000,
          homeVisitFeePaise: 30_000,
          priceChangeReason: 'Updated specialist home consultation tariff',
        },
      }
    );
    assert.equal(priceUpdateRes.status, 200);
    assert.equal(priceUpdateRes.body.data.basePricePaise, 150_000);
    assert.equal(priceUpdateRes.body.data.homeVisitFeePaise, 30_000);

    const historyRows = await prisma.partnerServicePriceHistory.findMany({
      where: { serviceCatalogId: setup.serviceId },
    });
    assert.equal(historyRows.length, 1);
    assert.equal(historyRows[0].previousBasePricePaise, 100_000);
    assert.equal(historyRows[0].newBasePricePaise, 150_000);

    // Tier 4 default (GLOBAL_DEFAULT = 500 bps = 5%)
    const booking1Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-comm-tier4-global',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: setup.slotId,
          patientAddress: '22 Civil Lines, Jaipur 302006',
          clinicalNotes: 'BP monitoring required',
        },
      }
    );
    assert.equal(booking1Res.status, 201);
    assert.equal(booking1Res.body.data.appliedCommissionBps, 500);
    assert.equal(booking1Res.body.data.appliedHomeVisitCommissionBps, 500);
    assert.equal(booking1Res.body.data.grossTotalAmountPaise, 180_000);
    assert.equal(booking1Res.body.data.platformServiceCommissionPaise, 7_500); // 5% of 150,000
    assert.equal(booking1Res.body.data.platformHomeVisitCommissionPaise, 1_500); // 5% of 30,000
    assert.equal(booking1Res.body.data.platformCommissionPaise, 9_000);
    assert.equal(booking1Res.body.data.partnerNetPayablePaise, 171_000);

    // Add Tier 3 CATEGORY_OVERRIDE (700 bps), Tier 2 PARTNER_OVERRIDE (600 bps), Tier 1 SERVICE_OVERRIDE (400 bps)
    const catConfigRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/commission-configs',
      {
        token: setup.financeAdmin.token,
        body: {
          scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
          partnerCategory: PartnerCategory.DOCTOR,
          commissionBasisPoints: 700,
          homeVisitFeeCommissionBps: 700,
          reason: 'Category promotional rate',
        },
      }
    );
    assert.equal(catConfigRes.status, 201);

    const partnerConfigRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/commission-configs',
      {
        token: setup.financeAdmin.token,
        body: {
          scopeType: CommissionScopeType.PARTNER_OVERRIDE,
          partnerProfileId: setup.profileId,
          commissionBasisPoints: 600,
          homeVisitFeeCommissionBps: 600,
          reason: 'Partner volume tier rate',
        },
      }
    );
    assert.equal(partnerConfigRes.status, 201);

    const svcConfigRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/commission-configs',
      {
        token: setup.financeAdmin.token,
        body: {
          scopeType: CommissionScopeType.SERVICE_OVERRIDE,
          serviceCatalogId: setup.serviceId,
          commissionBasisPoints: 400,
          homeVisitFeeCommissionBps: 200,
          reason: 'Service specific override rate',
        },
      }
    );
    assert.equal(svcConfigRes.status, 201);

    // Create a second non-overlapping slot and verify SERVICE_OVERRIDE (400 / 200 bps) wins
    const slot2Start = new Date(Date.now() + 240 * 60 * 1000);
    const slot2End = new Date(slot2Start.getTime() + 60 * 60 * 1000);
    const slot2Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: slot2Start.toISOString(),
          slotEndTime: slot2End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(slot2Res.status, 201);

    const booking2Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-comm-tier1-service-override',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: '22 Civil Lines, Jaipur 302006',
        },
      }
    );
    assert.equal(booking2Res.status, 201);
    assert.equal(booking2Res.body.data.appliedCommissionBps, 400);
    assert.equal(booking2Res.body.data.appliedHomeVisitCommissionBps, 200);
    assert.equal(booking2Res.body.data.platformServiceCommissionPaise, 6_000); // 4% of 150,000
    assert.equal(booking2Res.body.data.platformHomeVisitCommissionPaise, 600); // 2% of 30,000
    assert.equal(booking2Res.body.data.platformCommissionPaise, 6_600);
    assert.equal(booking2Res.body.data.partnerNetPayablePaise, 173_400);
    // A future commission rate must not supersede the current rate before its start time.
    const scheduledEffectiveFrom = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const scheduledConfigRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/commission-configs',
      {
        token: setup.financeAdmin.token,
        body: {
          scopeType: CommissionScopeType.SERVICE_OVERRIDE,
          serviceCatalogId: setup.serviceId,
          commissionBasisPoints: 900,
          homeVisitFeeCommissionBps: 900,
          effectiveFrom: scheduledEffectiveFrom.toISOString(),
          reason: 'Scheduled service commission rate',
        },
      }
    );
    assert.equal(scheduledConfigRes.status, 201);

    const currentServiceConfig = await prisma.platformCommissionConfig.findFirst({
      where: {
        serviceCatalogId: setup.serviceId,
        commissionBasisPoints: 400,
      },
    });
    const scheduledServiceConfig = await prisma.platformCommissionConfig.findFirst({
      where: {
        serviceCatalogId: setup.serviceId,
        commissionBasisPoints: 900,
      },
    });
    assert.ok(currentServiceConfig);
    assert.ok(scheduledServiceConfig);
    assert.equal(currentServiceConfig.isActive, true,
      'scheduling a future rate must preserve the currently effective rate as active');
    assert.equal(scheduledServiceConfig.isActive, false,
      'a future-dated commission rate must not be marked active before its effectiveFrom');
    assert.equal(
      new Date(currentServiceConfig.effectiveTo).getTime(),
      scheduledEffectiveFrom.getTime()
    );

    const slot3Start = new Date(Date.now() + 300 * 60 * 1000);
    const slot3End = new Date(slot3Start.getTime() + 60 * 60 * 1000);
    const slot3Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: slot3Start.toISOString(),
          slotEndTime: slot3End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(slot3Res.status, 201);
    const beforeEffectiveDateRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-comm-before-scheduled-effective-date',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: slot3Res.body.data.id,
          patientAddress: '22 Civil Lines, Jaipur 302006',
        },
      }
    );
    assert.equal(beforeEffectiveDateRes.status, 201);
    assert.equal(beforeEffectiveDateRes.body.data.appliedCommissionBps, 400);

    // Move the clock-bound rows to the post-effective window to verify automatic takeover.
    await prisma.platformCommissionConfig.update({
      where: { id: currentServiceConfig.id },
      data: { effectiveTo: new Date(Date.now() - 1_000) },
    });
    await prisma.platformCommissionConfig.update({
      where: { id: scheduledServiceConfig.id },
      data: { effectiveFrom: new Date(Date.now() - 1_000) },
    });

    const slot4Start = new Date(Date.now() + 360 * 60 * 1000);
    const slot4End = new Date(slot4Start.getTime() + 60 * 60 * 1000);
    const slot4Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: slot4Start.toISOString(),
          slotEndTime: slot4End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(slot4Res.status, 201);
    const afterEffectiveDateRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-comm-after-scheduled-effective-date',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: slot4Res.body.data.id,
          patientAddress: '22 Civil Lines, Jaipur 302006',
        },
      }
    );
    assert.equal(afterEffectiveDateRes.status, 201);
    assert.equal(afterEffectiveDateRes.body.data.appliedCommissionBps, 900);
    assert.equal(afterEffectiveDateRes.body.data.appliedHomeVisitCommissionBps, 900);
  });

  it('2b. Future Global Default Keeps a Temporary 5% Fallback Until the Scheduled Rate Starts', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000,
      homeVisitFeePaise: 0,
    });
    const patient = await seedPatientWithConsent('ScheduledGlobal');

    const scheduledEffectiveFrom = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const scheduledConfigRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/commission-configs',
      {
        token: setup.financeAdmin.token,
        body: {
          scopeType: CommissionScopeType.GLOBAL_DEFAULT,
          commissionBasisPoints: 800,
          homeVisitFeeCommissionBps: 800,
          effectiveFrom: scheduledEffectiveFrom.toISOString(),
          reason: 'Scheduled global commission rate',
        },
      }
    );
    assert.equal(scheduledConfigRes.status, 201);

    const beforeEffectiveDateRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-comm-global-fallback-before-date',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: setup.slotId,
          patientAddress: '22 Civil Lines, Jaipur 302006',
        },
      }
    );
    assert.equal(beforeEffectiveDateRes.status, 201);
    assert.equal(beforeEffectiveDateRes.body.data.appliedCommissionBps, 500);

    const fallbackConfig = await prisma.platformCommissionConfig.findFirst({
      where: {
        scopeType: CommissionScopeType.GLOBAL_DEFAULT,
        commissionBasisPoints: 500,
      },
    });
    const scheduledConfig = await prisma.platformCommissionConfig.findFirst({
      where: {
        scopeType: CommissionScopeType.GLOBAL_DEFAULT,
        commissionBasisPoints: 800,
      },
    });
    assert.ok(fallbackConfig);
    assert.ok(scheduledConfig);
    assert.equal(fallbackConfig.isActive, true,
      'the temporary 5% fallback is the currently effective global rate');
    assert.equal(scheduledConfig.isActive, false,
      'the future-dated global rate must remain inactive until its effectiveFrom');
    assert.equal(
      new Date(fallbackConfig.effectiveTo).getTime(),
      scheduledEffectiveFrom.getTime()
    );

    await prisma.platformCommissionConfig.update({
      where: { id: fallbackConfig.id },
      data: { effectiveTo: new Date(Date.now() - 1_000) },
    });
    await prisma.platformCommissionConfig.update({
      where: { id: scheduledConfig.id },
      data: { effectiveFrom: new Date(Date.now() - 1_000) },
    });

    const nextSlotStart = new Date(setup.slotEnd.getTime() + 60 * 60 * 1000);
    const nextSlotEnd = new Date(nextSlotStart.getTime() + 60 * 60 * 1000);
    const nextSlotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: nextSlotStart.toISOString(),
          slotEndTime: nextSlotEnd.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(nextSlotRes.status, 201);

    const afterEffectiveDateRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-comm-global-fallback-after-date',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: nextSlotRes.body.data.id,
          patientAddress: '22 Civil Lines, Jaipur 302006',
        },
      }
    );
    assert.equal(afterEffectiveDateRes.status, 201);
    assert.equal(afterEffectiveDateRes.body.data.appliedCommissionBps, 800);
  });

  it('2c. Real-runtime manual UTR submissions fail closed without a verified AYUVDWAR collection destination', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000,
      homeVisitFeePaise: 0,
    });
    const patient = await seedPatientWithConsent('CollectionDestinationGuard');
    const bookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-collection-destination-guard',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: setup.slotId,
          patientAddress: '22 Civil Lines, Jaipur 302006',
        },
      }
    );
    assert.equal(bookingRes.status, 201);
    const bookingId = bookingRes.body.data.id as string;
    const beforeEntries = await prisma.paymentLedgerEntry.findMany({ where: { bookingId } });

    const originalNodeEnv = process.env.NODE_ENV;
    const originalCollectionVpa = process.env.AYUVDWAR_COLLECTION_UPI_VPA;
    const originalCollectionVpaVerified = process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED;
    try {
      process.env.NODE_ENV = 'staging';
      delete process.env.AYUVDWAR_COLLECTION_UPI_VPA;
      await assert.rejects(
        () =>
          marketplaceService.submitBookingPayment(
            { userId: patient.id, role: UserRole.PATIENT },
            bookingId,
            {}
          ),
        /Official AYUVDWAR collection payment instructions are not configured/
      );

      // A syntactically valid VPA alone is not proof of an approved AYUVDWAR account.
      process.env.AYUVDWAR_COLLECTION_UPI_VPA = 'ayuvdwar.staging@ybl';
      delete process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED;
      await assert.rejects(
        () => marketplaceService.submitBookingPayment(
          { userId: patient.id, role: UserRole.PATIENT }, bookingId, {}
        ),
        /Official AYUVDWAR collection payment instructions are not configured/
      );

      process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED = 'false';
      await assert.rejects(
        () => marketplaceService.submitBookingPayment(
          { userId: patient.id, role: UserRole.PATIENT }, bookingId, {}
        ),
        /Official AYUVDWAR collection payment instructions are not configured/
      );

      process.env.AYUVDWAR_COLLECTION_UPI_VPA = 'not-a-valid-vpa';
      process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED = 'true';
      await assert.rejects(
        () => marketplaceService.submitBookingPayment(
          { userId: patient.id, role: UserRole.PATIENT }, bookingId, {}
        ),
        /Official AYUVDWAR collection payment instructions are not configured/
      );

      process.env.AYUVDWAR_COLLECTION_UPI_VPA = 'ayuvdwar.staging@ybl';
      process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED = 'true';
      await assert.rejects(
        () =>
          marketplaceService.submitBookingPayment(
            { userId: patient.id, role: UserRole.PATIENT },
            bookingId,
            {}
          ),
        /Invalid input: expected string, received undefined; Invalid input: expected number, received undefined; Invalid input: expected string, received undefined/
      );
    } finally {
      if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = originalNodeEnv;
      }
      if (originalCollectionVpa === undefined) {
        delete process.env.AYUVDWAR_COLLECTION_UPI_VPA;
      } else {
        process.env.AYUVDWAR_COLLECTION_UPI_VPA = originalCollectionVpa;
      }
      if (originalCollectionVpaVerified === undefined) {
        delete process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED;
      } else {
        process.env.AYUVDWAR_COLLECTION_UPI_VPA_VERIFIED = originalCollectionVpaVerified;
      }
    }
    const afterEntries = await prisma.paymentLedgerEntry.findMany({ where: { bookingId } });
    assert.equal(afterEntries.length, beforeEntries.length);
  });

  it('3. Individual Practitioner Time-Overlap Prevention vs Facility Sweep-Line Peak Concurrency & Lexicographical Reschedule Lock Ordering', async () => {
    // Part A: Individual Practitioner (DOCTOR) cannot create overlapping slots or overlapping bookings
    const docSetup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      slotStartOffsetMinutes: 180,
      slotDurationMinutes: 60,
    });

    const overlappingSlotStart = new Date(docSetup.slotStart.getTime() + 30 * 60 * 1000);
    const overlappingSlotEnd = new Date(overlappingSlotStart.getTime() + 60 * 60 * 1000);
    const overlapSlotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: docSetup.partnerActor.token,
        body: {
          serviceCatalogId: docSetup.serviceId,
          slotStartTime: overlappingSlotStart.toISOString(),
          slotEndTime: overlappingSlotEnd.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(overlapSlotRes.status, 409);

    // Create a second non-overlapping slot for rescheduling
    const secondSlotStart = new Date(docSetup.slotEnd.getTime() + 60 * 60 * 1000);
    const secondSlotEnd = new Date(secondSlotStart.getTime() + 60 * 60 * 1000);
    const secondSlotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: docSetup.partnerActor.token,
        body: {
          serviceCatalogId: docSetup.serviceId,
          slotStartTime: secondSlotStart.toISOString(),
          slotEndTime: secondSlotEnd.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(secondSlotRes.status, 201);
    const secondSlotId = secondSlotRes.body.data.id as string;

    const patient1 = await seedPatientWithConsent('P1');
    const bookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient1.token,
        body: {
          idempotencyKey: 'idem-reschedule-test-1',
          partnerProfileId: docSetup.profileId,
          serviceCatalogId: docSetup.serviceId,
          availabilitySlotId: docSetup.slotId,
          patientAddress: '45 Vaishali Nagar, Jaipur',
        },
      }
    );
    assert.equal(bookingRes.status, 201);
    const bookingId = bookingRes.body.data.id as string;

    // Reschedule booking to secondSlotId and verify lexicographical slot locking at L9 + BookingRescheduleReceipt creation
    const reschedRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/reschedule`,
      {
        token: patient1.token,
        body: {
          rescheduleIdempotencyKey: 'resched-key-001',
          newAvailabilitySlotId: secondSlotId,
          reason: 'Patient requested afternoon slot',
        },
      }
    );
    assert.equal(reschedRes.status, 200);
    assert.equal(reschedRes.body.data.booking.availabilitySlotId, secondSlotId);
    assert.equal(reschedRes.body.data.receipt.oldAvailabilitySlotId, docSetup.slotId);
    assert.equal(reschedRes.body.data.receipt.newAvailabilitySlotId, secondSlotId);

    const lockTrace = marketplaceService.getLastLockOrderTrace();
    const l9Steps = lockTrace.filter((s) => s.entity === 'PartnerAvailabilitySlot');
    assert.equal(l9Steps.length, 2);
    assert.ok(l9Steps[0].id < l9Steps[1].id, 'L9 slot locks must be acquired in ascending UUID order');

    // Old slot capacity released (bookedCount == 0), new slot reserved (bookedCount == 1)
    const oldSlotAfter = await prisma.partnerAvailabilitySlot.findUnique({
      where: { id: docSetup.slotId },
    });
    const newSlotAfter = await prisma.partnerAvailabilitySlot.findUnique({
      where: { id: secondSlotId },
    });
    assert.equal(oldSlotAfter?.bookedCount, 0);
    assert.equal(newSlotAfter?.bookedCount, 1);

    // Part B: Facility Partner (LAB) with maxConcurrentCapacity = 2 allows 2 overlapping bookings and blocks the 3rd via Sweep-Line peak concurrency check
    const labSetup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.LAB,
      maxConcurrentCapacity: 2,
      slotStartOffsetMinutes: 300,
      slotDurationMinutes: 60,
    });
    const patient2 = await seedPatientWithConsent('P2');
    const patient3 = await seedPatientWithConsent('P3');

    const labB1 = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient1.token,
      body: {
        idempotencyKey: 'lab-cap-b1',
        partnerProfileId: labSetup.profileId,
        serviceCatalogId: labSetup.serviceId,
        availabilitySlotId: labSetup.slotId,
        patientAddress: 'Plot 10 Mansarovar Jaipur',
      },
    });
    assert.equal(labB1.status, 201);

    const labB2 = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient2.token,
      body: {
        idempotencyKey: 'lab-cap-b2',
        partnerProfileId: labSetup.profileId,
        serviceCatalogId: labSetup.serviceId,
        availabilitySlotId: labSetup.slotId,
        patientAddress: 'Plot 11 Mansarovar Jaipur',
      },
    });
    assert.equal(labB2.status, 201);

    const labB3 = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient3.token,
      body: {
        idempotencyKey: 'lab-cap-b3-overflow',
        partnerProfileId: labSetup.profileId,
        serviceCatalogId: labSetup.serviceId,
        availabilitySlotId: labSetup.slotId,
        patientAddress: 'Plot 12 Mansarovar Jaipur',
      },
    });
    assert.equal(labB3.status, 409);
  });

  it('4. Raw-Byte Webhook HMAC Verification, 5-Minute Replay Window, Deduplication, and Late-Payment Auto-Refund on Expired Booking', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 80_000,
      homeVisitFeePaise: 20_000,
    });
    const patient = await seedPatientWithConsent('WebhookP');

    const createRes = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient.token,
      body: {
        idempotencyKey: 'webhook-booking-1',
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'Bapu Nagar Jaipur',
      },
    });
    assert.equal(createRes.status, 201);
    const bookingId = createRes.body.data.id as string;

    const webhookPayload = {
      providerCode: 'NITYAAYU_PG',
      providerEventId: 'evt_pg_capture_001',
      providerMerchantId: 'NITYAAYU_MERCHANT_PROD',
      eventType: 'PAYMENT_CAPTURED',
      bookingId,
      amountPaise: 100_000,
      externalReferenceUtr: 'UTRWEBHOOK0001',
    };
    const rawBody = Buffer.from(JSON.stringify(webhookPayload), 'utf8');
    const secret = getWebhookSigningSecret('NITYAAYU_PG');

    // 4a. Stale timestamp (> 5 minutes old) must be rejected with 401
    const staleTimestamp = String(Math.floor((Date.now() - 10 * 60 * 1000) / 1000));
    const staleSig = computeWebhookHmacSignature(rawBody, staleTimestamp, secret);
    const staleRes = await sendRequest(baseUrl, 'POST', '/api/v1/webhooks/marketplace/payments', {
      rawBody,
      headers: {
        'X-Webhook-Timestamp': staleTimestamp,
        'X-Webhook-Signature': staleSig,
        'X-Webhook-Provider': 'NITYAAYU_PG',
      },
    });
    assert.equal(staleRes.status, 401);

    // 4b. Tampered signature must be rejected with 401
    const validTimestamp = String(Math.floor(Date.now() / 1000));
    const badSigRes = await sendRequest(baseUrl, 'POST', '/api/v1/webhooks/marketplace/payments', {
      rawBody,
      headers: {
        'X-Webhook-Timestamp': validTimestamp,
        'X-Webhook-Signature': 'deadbeef'.repeat(8),
        'X-Webhook-Provider': 'NITYAAYU_PG',
      },
    });
    assert.equal(badSigRes.status, 401);

    // 4c. Valid HMAC signature over raw bytes transitions booking to CONFIRMED + creates PartnerSettlementLedger
    const validSig = computeWebhookHmacSignature(rawBody, validTimestamp, secret);
    const validRes = await sendRequest(baseUrl, 'POST', '/api/v1/webhooks/marketplace/payments', {
      rawBody,
      headers: {
        'X-Webhook-Timestamp': validTimestamp,
        'X-Webhook-Signature': validSig,
        'X-Webhook-Provider': 'NITYAAYU_PG',
      },
    });
    assert.equal(validRes.status, 200);
    assert.equal(validRes.body.data.lateCaptureQueuedForRefund, false);
    assert.equal(validRes.body.data.booking.bookingStatus, MarketplaceBookingStatus.CONFIRMED);
    assert.equal(validRes.body.data.booking.paymentStatus, MarketplacePaymentStatus.PAID_VERIFIED);

    // 4d. Duplicate webhook replay returns deduplicatedReplay: true without double-crediting
    const replayRes = await sendRequest(baseUrl, 'POST', '/api/v1/webhooks/marketplace/payments', {
      rawBody,
      headers: {
        'X-Webhook-Timestamp': validTimestamp,
        'X-Webhook-Signature': validSig,
        'X-Webhook-Provider': 'NITYAAYU_PG',
      },
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.data.deduplicatedReplay, true);

    // 4e. Late payment capture on an EXPIRED_UNPAID booking automatically queues a full RefundRequest without resurrecting slot capacity
    const slot2Start = new Date(Date.now() + 400 * 60 * 1000);
    const slot2End = new Date(slot2Start.getTime() + 60 * 60 * 1000);
    const slot2Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: slot2Start.toISOString(),
          slotEndTime: slot2End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    const expiredBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'webhook-expired-booking-2',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: 'Bapu Nagar Jaipur',
        },
      }
    );
    const expiredBookingId = expiredBookingRes.body.data.id as string;

    // Force booking status to EXPIRED_UNPAID and release slot
    await prisma.marketplaceBooking.update({
      where: { id: expiredBookingId },
      data: {
        bookingStatus: MarketplaceBookingStatus.EXPIRED_UNPAID,
        paymentExpiresAt: new Date(Date.now() - 60_000),
      },
    });
    await prisma.partnerAvailabilitySlot.update({
      where: { id: slot2Res.body.data.id },
      data: { bookedCount: 0 },
    });

    const latePayload = {
      providerCode: 'NITYAAYU_PG',
      providerEventId: 'evt_pg_late_capture_002',
      providerMerchantId: 'NITYAAYU_MERCHANT_PROD',
      eventType: 'PAYMENT_CAPTURED',
      bookingId: expiredBookingId,
      amountPaise: 100_000,
      externalReferenceUtr: 'UTRLATECAPTURE002',
    };
    const lateRaw = Buffer.from(JSON.stringify(latePayload), 'utf8');
    const lateTs = String(Math.floor(Date.now() / 1000));
    const lateSig = computeWebhookHmacSignature(lateRaw, lateTs, secret);

    const lateRes = await sendRequest(baseUrl, 'POST', '/api/v1/webhooks/marketplace/payments', {
      rawBody: lateRaw,
      headers: {
        'X-Webhook-Timestamp': lateTs,
        'X-Webhook-Signature': lateSig,
        'X-Webhook-Provider': 'NITYAAYU_PG',
      },
    });
    assert.equal(lateRes.status, 200);
    assert.equal(lateRes.body.data.lateCaptureQueuedForRefund, true);
    assert.equal(
      lateRes.body.data.booking.bookingStatus,
      MarketplaceBookingStatus.EXPIRED_UNPAID
    );
    assert.equal(
      lateRes.body.data.booking.refundStatus,
      MarketplaceRefundStatus.REFUND_REQUESTED
    );
    const slotAfterLate = await prisma.partnerAvailabilitySlot.findUnique({
      where: { id: slot2Res.body.data.id },
    });
    assert.equal(slotAfterLate?.bookedCount, 0, 'Expired slot capacity must not be resurrected');
  });

  it('5. Partner rejection of a paid booking queues the remaining refund for admin processing', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 125_000,
      homeVisitFeePaise: 0,
    });
    const patient = await seedPatientWithConsent('PartnerRejectRefund');

    const bookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'partner-reject-refund-booking',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: setup.slotId,
          patientAddress: 'Todabhim Rajasthan',
        },
      }
    );
    assert.equal(bookingRes.status, 201);
    const bookingId = bookingRes.body.data.id as string;
    const grossAmountPaise = bookingRes.body.data.grossTotalAmountPaise as number;

    const paymentRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'partner-reject-refund-payment',
          amountPaise: grossAmountPaise,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: 'UTRREJECTREFUND001',
        },
      }
    );
    assert.equal(paymentRes.status, 201);

    const verifyRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${paymentRes.body.data.id}/verify`,
      {
        token: setup.financeAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    assert.equal(verifyRes.status, 200);

    const rejectRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/respond`,
      {
        token: setup.partnerActor.token,
        body: {
          decision: 'REJECT',
          rejectionReason: 'Lab cannot provide the selected test slot',
        },
      }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.bookingStatus, MarketplaceBookingStatus.PARTNER_REJECTED);
    assert.equal(rejectRes.body.data.paymentStatus, MarketplacePaymentStatus.REFUND_PENDING);
    assert.equal(rejectRes.body.data.refundStatus, MarketplaceRefundStatus.REFUND_REQUESTED);

    const queuedRefund = await prisma.refundRequest.findUnique({
      where: { idempotencyKey: `auto-partner-reject-refund:${bookingId}` },
    });
    assert.ok(queuedRefund, 'Partner rejection must create an admin-visible refund request');
    assert.equal(queuedRefund?.requestedAmountPaise, grossAmountPaise);
    assert.equal(queuedRefund?.refundStatus, MarketplaceRefundStatus.REFUND_REQUESTED);

    const settlement = await prisma.partnerSettlementLedger.findUnique({
      where: { bookingId },
    });
    assert.equal(
      settlement?.settlementStatus,
      MarketplaceSettlementStatus.HELD_IN_ESCROW,
      'Rejected booking settlement must remain held and never become payout-eligible'
    );
  });

  it('6. Completion OTP Encryption, 5-Attempt Lockout, and 48h Unresponsive Patient Escalation with High-Value Dual-Control Admin Approval', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 500_000, // ₹5,000
      homeVisitFeePaise: 100_000, // ₹1,000 -> Gross ₹6,000 (>= ₹5,000 high-value threshold)
    });
    const patient = await seedPatientWithConsent('OtpEscP');
    const superAdmin = seedActor(UserRole.SUPER_ADMIN);

    const bRes = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient.token,
      body: {
        idempotencyKey: 'otp-high-val-booking',
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'C-Scheme Jaipur',
      },
    });
    assert.equal(bRes.status, 201);
    const bookingId = bRes.body.data.id as string;

    // Submit & verify manual UTR payment
    const concurrentPaymentSubmissions = await Promise.all([
      sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
        {
          token: patient.token,
          body: {
            idempotencyKey: 'pay-otp-high-val',
            amountPaise: 600_000,
            channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
            externalReferenceUtr: 'UTROTP600000',
          },
        }
      ),
      sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
        {
          token: patient.token,
          body: {
            idempotencyKey: 'pay-otp-high-val',
            amountPaise: 600_000,
            channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
            externalReferenceUtr: 'UTROTP600000',
          },
        }
      ),
    ]);
    assert.deepEqual(
      concurrentPaymentSubmissions.map((response) => response.status),
      [201, 201],
      'Concurrent exact payment retries must both return the committed ledger entry',
    );
    const paySub = concurrentPaymentSubmissions[0];
    assert.equal(
      concurrentPaymentSubmissions[1].body.data.id,
      paySub.body.data.id,
      'Concurrent exact retries must resolve to one payment ledger row',
    );

    // Exact retry is idempotent; changed payload cannot reuse the same key.
    const payRetry = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'pay-otp-high-val',
          amountPaise: 600_000,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: 'UTROTP600000',
        },
      }
    );
    assert.equal(payRetry.status, 201);
    assert.equal(payRetry.body.data.id, paySub.body.data.id);

    const mismatchedRetry = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'pay-otp-high-val',
          amountPaise: 600_000,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: 'UTRDIFFERENT600000',
        },
      }
    );
    assert.equal(mismatchedRetry.status, 409);

    const forgedGatewaySubmission = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'pay-forged-gateway-channel',
          amountPaise: 600_000,
          channelType: PaymentChannelType.GATEWAY_WEBHOOK,
          externalReferenceUtr: 'UTRFORGED600000',
        },
      }
    );
    assert.equal(forgedGatewaySubmission.status, 400);

    const concurrentVerifications = await Promise.all([
      sendRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/marketplace/payments/${paySub.body.data.id}/verify`,
        {
          token: setup.financeAdmin.token,
          body: { decision: 'VERIFY' },
        }
      ),
      sendRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/marketplace/payments/${paySub.body.data.id}/verify`,
        {
          token: setup.financeAdmin.token,
          body: { decision: 'VERIFY' },
        }
      ),
    ]);
    assert.deepEqual(
      concurrentVerifications.map((response) => response.status).sort((a, b) => a - b),
      [200, 409],
      'Only one concurrent Finance verification may transition a payment',
    );
    const payVer = concurrentVerifications.find((response) => response.status === 200)!;
    assert.equal(
      await prisma.partnerSettlementLedger.count({ where: { bookingId } }),
      1,
      'Concurrent payment verification must create exactly one settlement ledger row',
    );

    const initialSettlement = await prisma.partnerSettlementLedger.findUnique({
      where: { bookingId },
    });
    assert.ok(initialSettlement, 'Verified payment must create a partner settlement ledger');
    assert.equal(
      initialSettlement.settlementStatus,
      MarketplaceSettlementStatus.HELD_IN_ESCROW,
      'A newly verified payment must remain held in escrow before service completion',
    );
    assert.equal(
      initialSettlement.eligibleForPayoutAt ?? null,
      null,
      'Payout eligibility must remain unset until the completion/dispute workflow assigns it',
    );

    // Partner accepts -> starts -> marks service completed
    const acceptRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/respond`,
      {
        token: setup.partnerActor.token,
        body: { decision: 'ACCEPT' },
      }
    );
    assert.equal(acceptRes.status, 200);

    const startRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/start`,
      {
        token: setup.partnerActor.token,
      }
    );
    assert.equal(startRes.status, 200);

    const compRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/complete`,
      {
        token: setup.partnerActor.token,
      }
    );
    assert.equal(compRes.status, 200);
    // Partner response must NEVER expose completionOtpForPatient
    assert.equal(compRes.body.data.completionOtpForPatient, undefined);
    assert.equal(compRes.body.data.completionOtpHmac, undefined);
    assert.equal(compRes.body.data.completionOtpCiphertext, undefined);

    // Patient GET /bookings/:id decrypts completionOtpForPatient ONLY for the patient owner
    const patientView = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/marketplace/bookings/${bookingId}`,
      {
        token: patient.token,
      }
    );
    assert.equal(patientView.status, 200);
    const issuedOtp = patientView.body.data.completionOtpForPatient as string;
    assert.match(issuedOtp, /^[0-9]{6}$/);

    // 5 failed OTP attempts by partner trigger 429 lockout
    const wrongOtp = issuedOtp === '999999' ? '111111' : '999999';
    for (let attempt = 1; attempt <= 5; attempt++) {
      const badOtpRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/partner/marketplace/bookings/${bookingId}/confirm-otp`,
        {
          token: setup.partnerActor.token,
          body: { otp: wrongOtp },
        }
      );
      if (attempt < 5) {
        assert.equal(badOtpRes.status, 401);
      } else {
        assert.equal(badOtpRes.status, 429);
      }
    }

    // Even with the correct OTP, partner is locked out for 15m (429)
    const lockedRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/confirm-otp`,
      {
        token: setup.partnerActor.token,
        body: { otp: issuedOtp },
      }
    );
    assert.equal(lockedRes.status, 429);

    // Simulate 48 hours elapsed without patient confirmation -> escalate unresponsive booking
    await prisma.marketplaceBooking.update({
      where: { id: bookingId },
      data: {
        providerCompletedAt: new Date(Date.now() - 49 * 3600 * 1000),
      },
    });

    const escRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/bookings/${bookingId}/escalate-unresponsive`,
      {
        token: setup.opsAdmin.token,
      }
    );
    assert.equal(escRes.status, 200);
    assert.equal(
      escRes.body.data.bookingStatus,
      MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW
    );

    // High-value booking (>= ₹5,000) completion approval WITHOUT secondApproverAdminUserId must fail (400)
    const singleAdminApprove = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/bookings/${bookingId}/resolve-unresponsive`,
      {
        token: setup.opsAdmin.token,
        body: {
          decision: 'APPROVE_COMPLETION',
          reason: 'Verified GPS & call logs after 48h',
        },
      }
    );
    assert.equal(singleAdminApprove.status, 400);

    // Same admin as secondApproverAdminUserId must fail (400)
    const sameAdminApprove = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/bookings/${bookingId}/resolve-unresponsive`,
      {
        token: setup.opsAdmin.token,
        body: {
          decision: 'APPROVE_COMPLETION',
          reason: 'Verified GPS & call logs after 48h',
          secondApproverAdminUserId: setup.opsAdmin.id,
        },
      }
    );
    assert.equal(sameAdminApprove.status, 400);

    // Dual-control approval with distinct SUPER_ADMIN succeeds
    const dualAdminApprove = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/bookings/${bookingId}/resolve-unresponsive`,
      {
        token: setup.opsAdmin.token,
        body: {
          decision: 'APPROVE_COMPLETION',
          reason: 'Verified clinical delivery logs and patient call attempt records',
          secondApproverAdminUserId: superAdmin.id,
        },
      }
    );
    assert.equal(dualAdminApprove.status, 200);
    assert.equal(dualAdminApprove.body.data.bookingStatus, MarketplaceBookingStatus.COMPLETED);
    assert.equal(
      dualAdminApprove.body.data.settlementStatus,
      MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW
    );
  });

  it('6. All 5 Proportional & Component-Specific (SERVICE_ONLY, HOME_VISIT_ONLY, EXPLICIT_SPLIT) Refund Math Examples + Remainder Absorption + Zero-Recovery Boundary', () => {
    // Example 1: Two sequential 50% proportional partial refunds on ₹1,000 (100,000 paise) + ₹200 (20,000 paise) = ₹1,200 (120,000 paise) @ 5%
    const bookingEx1: Record<string, any> = {
      quotedBasePricePaise: 100_000,
      quotedHomeVisitFeePaise: 20_000,
      grossTotalAmountPaise: 120_000,
      platformServiceCommissionPaise: 5_000,
      platformHomeVisitCommissionPaise: 1_000,
      platformCommissionPaise: 6_000,
      partnerServiceSharePaise: 95_000,
      partnerHomeVisitSharePaise: 19_000,
      partnerNetPayablePaise: 114_000,
      refundedGrossAmountPaise: 0,
      refundedServiceGrossPaise: 0,
      refundedHomeVisitGrossPaise: 0,
      refundedCommissionPaise: 0,
      refundedPartnerAmountPaise: 0,
    };

    const split1A = marketplaceService.computeRefundSplit({
      booking: bookingEx1,
      approvedAmountPaise: 60_000,
      allocationMode: RefundAllocationMode.PROPORTIONAL,
    });
    assert.equal(split1A.serviceGrossRefundedPaise, 50_000);
    assert.equal(split1A.homeVisitGrossRefundedPaise, 10_000);
    assert.equal(split1A.commissionReversedPaise, 3_000);
    assert.equal(split1A.partnerPayableReducedPaise, 57_000);
    assert.equal(split1A.isFullRefund, false);

    bookingEx1.refundedGrossAmountPaise = split1A.newTotalRefundedGrossPaise;
    bookingEx1.refundedServiceGrossPaise = split1A.newTotalRefundedServiceGrossPaise;
    bookingEx1.refundedHomeVisitGrossPaise = split1A.newTotalRefundedHomeVisitGrossPaise;
    bookingEx1.refundedCommissionPaise = split1A.newTotalRefundedCommissionPaise;
    bookingEx1.refundedPartnerAmountPaise = split1A.newTotalRefundedPartnerPaise;

    const split1B = marketplaceService.computeRefundSplit({
      booking: bookingEx1,
      approvedAmountPaise: 60_000,
      allocationMode: RefundAllocationMode.PROPORTIONAL,
    });
    assert.equal(split1B.serviceGrossRefundedPaise, 50_000);
    assert.equal(split1B.homeVisitGrossRefundedPaise, 10_000);
    assert.equal(split1B.commissionReversedPaise, 3_000);
    assert.equal(split1B.partnerPayableReducedPaise, 57_000);
    assert.equal(split1B.isFullRefund, true);

    // Example 2: Three odd-paisa proportional refunds on 10,001 paise @ 5% (commission = 500 paise, partner = 9,501 paise)
    const bookingEx2: Record<string, any> = {
      quotedBasePricePaise: 10_001,
      quotedHomeVisitFeePaise: 0,
      grossTotalAmountPaise: 10_001,
      platformServiceCommissionPaise: 500,
      platformHomeVisitCommissionPaise: 0,
      platformCommissionPaise: 500,
      partnerServiceSharePaise: 9_501,
      partnerHomeVisitSharePaise: 0,
      partnerNetPayablePaise: 9_501,
      refundedGrossAmountPaise: 0,
      refundedServiceGrossPaise: 0,
      refundedHomeVisitGrossPaise: 0,
      refundedCommissionPaise: 0,
      refundedPartnerAmountPaise: 0,
    };

    const r1 = marketplaceService.computeRefundSplit({
      booking: bookingEx2,
      approvedAmountPaise: 3_333,
      allocationMode: RefundAllocationMode.PROPORTIONAL,
    });
    assert.equal(r1.commissionReversedPaise, 166);
    assert.equal(r1.partnerPayableReducedPaise, 3_167);
    Object.assign(bookingEx2, {
      refundedGrossAmountPaise: r1.newTotalRefundedGrossPaise,
      refundedServiceGrossPaise: r1.newTotalRefundedServiceGrossPaise,
      refundedHomeVisitGrossPaise: r1.newTotalRefundedHomeVisitGrossPaise,
      refundedCommissionPaise: r1.newTotalRefundedCommissionPaise,
      refundedPartnerAmountPaise: r1.newTotalRefundedPartnerPaise,
    });

    const r2 = marketplaceService.computeRefundSplit({
      booking: bookingEx2,
      approvedAmountPaise: 3_333,
      allocationMode: RefundAllocationMode.PROPORTIONAL,
    });
    assert.equal(r2.commissionReversedPaise, 166);
    assert.equal(r2.partnerPayableReducedPaise, 3_167);
    Object.assign(bookingEx2, {
      refundedGrossAmountPaise: r2.newTotalRefundedGrossPaise,
      refundedServiceGrossPaise: r2.newTotalRefundedServiceGrossPaise,
      refundedHomeVisitGrossPaise: r2.newTotalRefundedHomeVisitGrossPaise,
      refundedCommissionPaise: r2.newTotalRefundedCommissionPaise,
      refundedPartnerAmountPaise: r2.newTotalRefundedPartnerPaise,
    });

    const r3 = marketplaceService.computeRefundSplit({
      booking: bookingEx2,
      approvedAmountPaise: 3_335,
      allocationMode: RefundAllocationMode.PROPORTIONAL,
    });
    // Remainder absorption: 500 - (166 + 166) = 168 paise commission reversed; 9501 - (3167 + 3167) = 3167 paise partner reduced
    assert.equal(r3.commissionReversedPaise, 168);
    assert.equal(r3.partnerPayableReducedPaise, 3_167);
    assert.equal(r3.newTotalRefundedCommissionPaise, 500);
    assert.equal(r3.newTotalRefundedPartnerPaise, 9_501);
    assert.equal(r3.isFullRefund, true);

    // Example 3: HOME_VISIT_ONLY refund of ₹200 (20,000 paise) on ₹1,000 service @ 5% + ₹200 home visit @ 0%
    const bookingEx3: Record<string, any> = {
      quotedBasePricePaise: 100_000,
      quotedHomeVisitFeePaise: 20_000,
      grossTotalAmountPaise: 120_000,
      platformServiceCommissionPaise: 5_000,
      platformHomeVisitCommissionPaise: 0,
      platformCommissionPaise: 5_000,
      partnerServiceSharePaise: 95_000,
      partnerHomeVisitSharePaise: 20_000,
      partnerNetPayablePaise: 115_000,
      refundedGrossAmountPaise: 0,
      refundedServiceGrossPaise: 0,
      refundedHomeVisitGrossPaise: 0,
      refundedCommissionPaise: 0,
      refundedPartnerAmountPaise: 0,
    };
    const hvOnly = marketplaceService.computeRefundSplit({
      booking: bookingEx3,
      approvedAmountPaise: 20_000,
      allocationMode: RefundAllocationMode.HOME_VISIT_ONLY,
    });
    assert.equal(hvOnly.serviceGrossRefundedPaise, 0);
    assert.equal(hvOnly.homeVisitGrossRefundedPaise, 20_000);
    assert.equal(hvOnly.commissionReversedPaise, 0);
    assert.equal(hvOnly.partnerPayableReducedPaise, 20_000);

    // Example 4: SERVICE_ONLY refund of ₹500 (50,000 paise) on ₹1,000 service @ 5% + ₹200 home visit @ 5%
    const bookingEx4: Record<string, any> = {
      quotedBasePricePaise: 100_000,
      quotedHomeVisitFeePaise: 20_000,
      grossTotalAmountPaise: 120_000,
      platformServiceCommissionPaise: 5_000,
      platformHomeVisitCommissionPaise: 1_000,
      platformCommissionPaise: 6_000,
      partnerServiceSharePaise: 95_000,
      partnerHomeVisitSharePaise: 19_000,
      partnerNetPayablePaise: 114_000,
      refundedGrossAmountPaise: 0,
      refundedServiceGrossPaise: 0,
      refundedHomeVisitGrossPaise: 0,
      refundedCommissionPaise: 0,
      refundedPartnerAmountPaise: 0,
    };
    const svcOnly = marketplaceService.computeRefundSplit({
      booking: bookingEx4,
      approvedAmountPaise: 50_000,
      allocationMode: RefundAllocationMode.SERVICE_ONLY,
    });
    assert.equal(svcOnly.serviceGrossRefundedPaise, 50_000);
    assert.equal(svcOnly.homeVisitGrossRefundedPaise, 0);
    assert.equal(svcOnly.commissionReversedPaise, 2_500);
    assert.equal(svcOnly.partnerPayableReducedPaise, 47_500);

    // Example 5: EXPLICIT_SPLIT refund of ₹350 (35,000 paise = 25,000 service + 10,000 home visit) on ₹1,000 @ 5% + ₹200 @ 5%
    const expSplit = marketplaceService.computeRefundSplit({
      booking: bookingEx4,
      approvedAmountPaise: 35_000,
      allocationMode: RefundAllocationMode.EXPLICIT_SPLIT,
      explicitServiceGrossRefundPaise: 25_000,
      explicitHomeVisitGrossRefundPaise: 10_000,
    });
    assert.equal(expSplit.serviceGrossRefundedPaise, 25_000);
    assert.equal(expSplit.homeVisitGrossRefundedPaise, 10_000);
    assert.equal(expSplit.commissionReversedPaise, 1_750); // 1,250 + 500
    assert.equal(expSplit.partnerPayableReducedPaise, 33_250);
  });

  it('7. End-to-End Settlement, Unpaid Payout Auto-Supersede on Dispute, Post-Payout Refund Immutability, PartnerRecoveryLedger FIFO Offset, and Reserve Liquidity Guard', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000, // ₹1,000
      homeVisitFeePaise: 20_000, // ₹200 -> Gross ₹1,200 (Commission ₹60, Partner ₹1,140)
    });
    const patient = await seedPatientWithConsent('FinP');
    const superAdmin = seedActor(UserRole.SUPER_ADMIN);

    // 7a. Top up PlatformRefundReserveAccount above ₹1,00,000 requires dual-control secondApproverAdminUserId
    const topUpFail = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/refund-reserve/top-up',
      {
        token: setup.financeAdmin.token,
        body: {
          amountPaise: 15_000_000, // ₹1,50,000
          bankTreasuryReferenceUtr: 'UTRTREASURY150K',
          reason: 'Initial marketplace refund reserve funding',
        },
      }
    );
    assert.equal(topUpFail.status, 400);

    const topUpOk = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/refund-reserve/top-up',
      {
        token: setup.financeAdmin.token,
        body: {
          amountPaise: 15_000_000,
          bankTreasuryReferenceUtr: 'UTRTREASURY150K',
          secondApproverAdminUserId: superAdmin.id,
          reason: 'Initial marketplace refund reserve funding',
        },
      }
    );
    assert.equal(topUpOk.status, 201);
    assert.equal(topUpOk.body.data.account.availableReservePaise, 15_000_000);

    // 7b. Create Booking 1, verify payment, complete via patient OTP, release mature settlement, and settle payout
    const b1Res = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient.token,
      body: {
        idempotencyKey: 'fin-booking-1',
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'Tonk Road Jaipur',
      },
    });
    const booking1Id = b1Res.body.data.id as string;

    const p1Sub = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'fin-pay-1',
          amountPaise: 120_000,
          externalReferenceUtr: 'UTRFINPAY0001',
        },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${p1Sub.body.data.id}/verify`,
      {
        token: setup.financeAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${booking1Id}/respond`,
      {
        token: setup.partnerActor.token,
        body: { decision: 'ACCEPT' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${booking1Id}/start`,
      {
        token: setup.partnerActor.token,
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${booking1Id}/complete`,
      {
        token: setup.partnerActor.token,
      }
    );
    const confirm1 = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/confirm-completion`,
      {
        token: patient.token,
        body: { confirmationChannel: 'PATIENT_APP_DIRECT' },
      }
    );
    assert.equal(confirm1.status, 200);

    // A terminal booking must still enforce ownership before returning patient data.
    const terminalBookingAttacker = await seedPatientWithConsent('TerminalBookingAttacker');
    const unauthorizedTerminalCancel = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/cancel`,
      {
        token: terminalBookingAttacker.token,
        body: { cancellationReason: 'Unauthorized access attempt' },
      }
    );
    assert.equal(unauthorizedTerminalCancel.status, 403);

    // Fast-forward 24h dispute window and release mature settlements
    await prisma.marketplaceBooking.update({
      where: { id: booking1Id },
      data: { disputeWindowEndsAt: new Date(Date.now() - 1000) },
    });
    await prisma.partnerSettlementLedger.update({
      where: { bookingId: booking1Id },
      data: { eligibleForPayoutAt: new Date(Date.now() - 1000) },
    });

    const relRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/settlements/release-mature',
      {
        token: setup.financeAdmin.token,
      }
    );
    assert.equal(relRes.status, 200);
    assert.equal(relRes.body.data.releasedCount, 1);

    // Partner requests payout #1 (₹1,140 = 114,000 paise) and Finance Admin settles it
    const payout1Req = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-requests',
      {
        token: setup.partnerActor.token,
        body: {
          idempotencyKey: 'payout-req-1',
          payoutAccountId: setup.payoutAccountId,
        },
      }
    );
    assert.equal(payout1Req.status, 201);
    const payout1Id = payout1Req.body.data.payoutRequest.id as string;
    assert.equal(payout1Req.body.data.payoutRequest.totalNetPayablePaise, 114_000);

    const settle1Res = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payout-requests/${payout1Id}/settle`,
      {
        token: setup.financeAdmin.token,
        body: {
          decision: 'SETTLE',
          bankReferenceUtr: 'UTRBANKPAYOUT001',
        },
      }
    );
    assert.equal(settle1Res.status, 200);
    assert.equal(settle1Res.body.data.payoutStatus, PayoutRequestStatus.SETTLED);

    // 7c. Post-Payout Refund on Booking 1 (50% = ₹600 = 60,000 paise: Commission ₹30, Partner share ₹570 = 57,000 paise)
    // Must keep settled PartnerSettlementLedger.finalPartnerPayablePaise IMMUTABLE at 114,000 and record PartnerRecoveryLedger for 57,000 paise
    const ref1Req = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/refunds`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'post-payout-refund-1',
          requestedAmountPaise: 60_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Post-payout partial refund approved after quality review',
        },
      }
    );
    assert.equal(ref1Req.status, 201);
    const refund1Id = ref1Req.body.data.id as string;

    const samePayloadReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/refunds`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'post-payout-refund-1',
          requestedAmountPaise: 60_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Post-payout partial refund approved after quality review',
        },
      }
    );
    assert.equal(samePayloadReplay.status, 201);
    assert.equal(samePayloadReplay.body.data.id, refund1Id);

    const changedPayloadReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/refunds`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'post-payout-refund-1',
          requestedAmountPaise: 30_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Changed amount and reason on replay',
        },
      }
    );
    assert.equal(changedPayloadReplay.status, 409);

    await assert.rejects(
      () =>
        marketplaceService.createRefundRequest(
          { userId: setup.financeAdmin.id, role: UserRole.FINANCE_ADMIN },
          booking1Id,
          {
            idempotencyKey: 'post-payout-refund-1',
            requestedAmountPaise: 60_000,
            allocationMode: RefundAllocationMode.PROPORTIONAL,
            reason: 'Post-payout partial refund approved after quality review',
          }
        ),
      /different refund request/i
    );

    // A global idempotency key must not disclose another patient's refund request.
    const refundReplayAttacker = await seedPatientWithConsent('RefundReplayAttacker');
    const unauthorizedRefundReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking1Id}/refunds`,
      {
        token: refundReplayAttacker.token,
        body: {
          idempotencyKey: 'post-payout-refund-1',
          requestedAmountPaise: 60_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Attempted idempotency replay',
        },
      }
    );
    assert.equal(unauthorizedRefundReplay.status, 403);

    const crossBookingRefundReplay = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings/not-the-original-booking/refunds',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'post-payout-refund-1',
          requestedAmountPaise: 60_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Attempted cross-booking replay',
        },
      }
    );
    assert.equal(crossBookingRefundReplay.status, 409);

    // Step 1: INITIATE_PROCESSING locks 60,000 paise in PlatformRefundReserveAccount
    const initRefRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/refunds/${refund1Id}/process`,
      {
        token: setup.financeAdmin.token,
        body: {
          action: 'INITIATE_PROCESSING',
          approvedAmountPaise: 60_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
        },
      }
    );
    assert.equal(initRefRes.status, 200);
    assert.equal(initRefRes.body.data.refundStatus, MarketplaceRefundStatus.REFUND_PROCESSING);
    assert.equal(initRefRes.body.data.reserveLocked, true);

    // Test Gateway Timeout & Reconciliation state machine before final disbursement
    const timeoutRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/refunds/${refund1Id}/process`,
      {
        token: setup.financeAdmin.token,
        body: {
          action: 'MARK_GATEWAY_TIMEOUT',
          reason: 'Gateway read timeout during IMPS refund call',
        },
      }
    );
    assert.equal(timeoutRes.status, 200);
    assert.equal(
      timeoutRes.body.data.refundStatus,
      MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED
    );

    // Reconcile confirm disbursed
    const confirmDisbRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/refunds/${refund1Id}/process`,
      {
        token: setup.financeAdmin.token,
        body: {
          action: 'RECONCILE_CONFIRM_DISBURSED',
          disbursementReferenceUtr: 'UTRREFUNDDISB001',
        },
      }
    );
    assert.equal(confirmDisbRes.status, 200);
    assert.equal(
      confirmDisbRes.body.data.refundRequest.refundStatus,
      MarketplaceRefundStatus.REFUND_COMPLETED
    );
    assert.ok(confirmDisbRes.body.data.recoveryLedger);
    const recoveryId = confirmDisbRes.body.data.recoveryLedger.id as string;
    assert.equal(confirmDisbRes.body.data.recoveryLedger.totalRecoveryAmountPaise, 57_000);
    assert.equal(confirmDisbRes.body.data.recoveryLedger.remainingAmountPaise, 57_000);

    // Verify settled PartnerSettlementLedger remained immutable at 114,000 paise
    const settledLedger1 = await prisma.partnerSettlementLedger.findUnique({
      where: { bookingId: booking1Id },
    });
    assert.equal(settledLedger1?.settlementStatus, MarketplaceSettlementStatus.SETTLED_PAID);
    assert.equal(settledLedger1?.finalPartnerPayablePaise, 114_000);
    assert.equal(settledLedger1?.refundDeductionPaise, 0);

    // 7d. Create Booking 2 on a new slot, complete it, and verify FIFO automatic recovery deduction on Payout #2
    // Also verify that if a PartnerRecoveryLedger is disputed by partner, it is skipped until upheld by Finance Admin
    const disputeRecRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/recoveries/${recoveryId}/dispute`,
      {
        token: setup.partnerActor.token,
        body: {
          disputeReason: 'Requesting review of post-payout deduction amount',
        },
      }
    );
    assert.equal(disputeRecRes.status, 200);
    assert.equal(disputeRecRes.body.data.recoveryStatus, PartnerRecoveryStatus.DISPUTED_BY_PARTNER);

    // Finance Admin upholds the recovery back to PENDING_DEDUCTION
    const upholdRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/recoveries/${recoveryId}/resolve`,
      {
        token: setup.financeAdmin.token,
        body: {
          action: 'UPHOLD_RECOVERY',
          reason: 'Verified patient refund disbursement and clinical QA audit',
        },
      }
    );
    assert.equal(upholdRes.status, 200);
    assert.equal(upholdRes.body.data.recoveryStatus, PartnerRecoveryStatus.PENDING_DEDUCTION);

    // Create Slot 2 & Booking 2 (₹1,200 gross -> ₹1,140 partner payable)
    const slot2Start = new Date(Date.now() + 600 * 60 * 1000);
    const slot2End = new Date(slot2Start.getTime() + 60 * 60 * 1000);
    const slot2Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: slot2Start.toISOString(),
          slotEndTime: slot2End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    const b2Res = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient.token,
      body: {
        idempotencyKey: 'fin-booking-2',
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: slot2Res.body.data.id,
        patientAddress: 'Tonk Road Jaipur',
      },
    });
    const booking2Id = b2Res.body.data.id as string;

    const p2Sub = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking2Id}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: 'fin-pay-2',
          amountPaise: 120_000,
          externalReferenceUtr: 'UTRFINPAY0002',
        },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${p2Sub.body.data.id}/verify`,
      {
        token: setup.financeAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${booking2Id}/respond`,
      {
        token: setup.partnerActor.token,
        body: { decision: 'ACCEPT' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${booking2Id}/start`,
      {
        token: setup.partnerActor.token,
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${booking2Id}/complete`,
      {
        token: setup.partnerActor.token,
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking2Id}/confirm-completion`,
      {
        token: patient.token,
        body: { confirmationChannel: 'PATIENT_APP_DIRECT' },
      }
    );

    await prisma.marketplaceBooking.update({
      where: { id: booking2Id },
      data: { disputeWindowEndsAt: new Date(Date.now() - 1000) },
    });
    await prisma.partnerSettlementLedger.update({
      where: { bookingId: booking2Id },
      data: { eligibleForPayoutAt: new Date(Date.now() - 1000) },
    });
    await sendRequest(baseUrl, 'POST', '/api/v1/admin/marketplace/settlements/release-mature', {
      token: setup.financeAdmin.token,
    });

    // Request Payout #2 -> Gross 114,000 - Recovery 57,000 = Net 57,000 paise
    const payout2Req = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-requests',
      {
        token: setup.partnerActor.token,
        body: {
          idempotencyKey: 'payout-req-2-fifo',
          payoutAccountId: setup.payoutAccountId,
        },
      }
    );
    assert.equal(payout2Req.status, 201);
    const payout2Id = payout2Req.body.data.payoutRequest.id as string;
    assert.equal(payout2Req.body.data.payoutRequest.grossEligiblePayablePaise, 114_000);
    assert.equal(payout2Req.body.data.payoutRequest.recoveryDeductedPaise, 57_000);
    assert.equal(payout2Req.body.data.payoutRequest.totalNetPayablePaise, 57_000);

    // A globally unique payout idempotency key must not disclose another partner's request.
    const replayPartner = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.DOCTOR });
    const unauthorizedPayoutReplay = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-requests',
      {
        token: replayPartner.partnerActor.token,
        body: {
          idempotencyKey: 'payout-req-2-fifo',
          payoutAccountId: replayPartner.payoutAccountId,
        },
      }
    );
    assert.equal(unauthorizedPayoutReplay.status, 403);

    // Settle Payout #2 and verify PlatformRefundReserveAccount is automatically replenished by 57,000 paise
    const settle2Res = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payout-requests/${payout2Id}/settle`,
      {
        token: setup.financeAdmin.token,
        body: {
          decision: 'SETTLE',
          bankReferenceUtr: 'UTRBANKPAYOUT002',
        },
      }
    );
    assert.equal(settle2Res.status, 200);

    const recoveryAfter = await prisma.partnerRecoveryLedger.findUnique({
      where: { id: recoveryId },
    });
    assert.equal(recoveryAfter?.recoveryStatus, PartnerRecoveryStatus.FULLY_RECOVERED);
    assert.equal(recoveryAfter?.recoveredAmountPaise, 57_000);
    assert.equal(recoveryAfter?.remainingAmountPaise, 0);

    const reserveAfter = await prisma.platformRefundReserveAccount.findUnique({
      where: { id: 'DEFAULT_RESERVE' },
    });
    // Initial 15,000,000 - 60,000 refund + 57,000 partner recovery replenish = 14,997,000
    assert.equal(reserveAfter?.availableReservePaise, 14_997_000);
    assert.equal(reserveAfter?.totalDisbursedRefundPaise, 60_000);
    assert.equal(reserveAfter?.totalRecoveredFromPartnersPaise, 57_000);
  });

  it('8. Unpaid Payout Batch Auto-Supersede When Refund or Dispute Freezes a Queued Settlement, Plus Security & Privacy Controls (FINANCE_ADMIN Clinical Firewall, IDOR, Continuity Flag, ON DELETE RESTRICT, Audit Sanitization)', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000,
      homeVisitFeePaise: 0,
    });
    const patientA = await seedPatientWithConsent('SecPA');
    const patientB = await seedPatientWithConsent('SecPB');
    const partnerB = seedActor(UserRole.DOCTOR, 'OtherDoc');

    const bRes = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patientA.token,
      body: {
        idempotencyKey: 'sec-booking-1',
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: '77 Secret Enclave Jaipur',
        clinicalNotes: 'Confidential HIV/Oncology clinical history notes',
      },
    });
    assert.equal(bRes.status, 201);
    const bookingId = bRes.body.data.id as string;

    // 8a. IDOR Prevention: Patient B and Partner B cannot view or mutate Patient A's booking (403)
    const idorPatientRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/marketplace/bookings/${bookingId}`,
      {
        token: patientB.token,
      }
    );
    assert.equal(idorPatientRes.status, 403);

    const idorPartnerRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/respond`,
      {
        token: partnerB.token,
        body: { decision: 'ACCEPT' },
      }
    );
    assert.equal(idorPartnerRes.status, 403);

    // 8b. FINANCE_ADMIN Clinical Firewall: FINANCE_ADMIN can view financial fields on booking but clinicalNotes and patientAddress are stripped
    const finAdminView = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/marketplace/bookings/${bookingId}`,
      {
        token: setup.financeAdmin.token,
      }
    );
    assert.equal(finAdminView.status, 200);
    assert.equal(finAdminView.body.data.grossTotalAmountPaise, 100_000);
    assert.equal(finAdminView.body.data.clinicalNotes, undefined);
    assert.equal(finAdminView.body.data.patientAddress, undefined);
    assert.equal(finAdminView.body.data.clinicalNotesEncrypted, undefined);

    // CLINICAL_ADMIN can view decrypted clinicalNotes
    const clinicalAdmin = seedActor(UserRole.CLINICAL_ADMIN);
    const clinAdminView = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/marketplace/bookings/${bookingId}`,
      {
        token: clinicalAdmin.token,
      }
    );
    assert.equal(clinAdminView.status, 200);
    assert.equal(
      clinAdminView.body.data.clinicalNotes,
      'Confidential HIV/Oncology clinical history notes'
    );

    // SUPPORT_ADMIN must not receive patient address or clinical notes from the same booking.
    const supportAdmin = seedActor(UserRole.SUPPORT_ADMIN);
    const supportView = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/marketplace/bookings/${bookingId}`,
      { token: supportAdmin.token }
    );
    assert.equal(supportView.status, 200);
    assert.equal(supportView.body.data.patientAddress, undefined);
    assert.equal(supportView.body.data.clinicalNotes, undefined);
    assert.equal(supportView.body.data.patientAddressEncrypted, undefined);
    assert.equal(supportView.body.data.clinicalNotesEncrypted, undefined);

    // 8c. Complete booking, queue it in an unpaid PartnerPayoutRequest, then open a ServiceDisputeTicket -> unpaid payout request is automatically CANCELLED_SUPERSEDED
    const paySub = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
      {
        token: patientA.token,
        body: {
          idempotencyKey: 'sec-pay-1',
          amountPaise: 100_000,
          externalReferenceUtr: 'UTRSECPAY001',
        },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${paySub.body.data.id}/verify`,
      {
        token: setup.financeAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/respond`,
      {
        token: setup.partnerActor.token,
        body: { decision: 'ACCEPT' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/start`,
      {
        token: setup.partnerActor.token,
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/complete`,
      {
        token: setup.partnerActor.token,
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/confirm-completion`,
      {
        token: patientA.token,
        body: { confirmationChannel: 'PATIENT_APP_DIRECT' },
      }
    );

    await prisma.marketplaceBooking.update({
      where: { id: bookingId },
      data: { disputeWindowEndsAt: new Date(Date.now() - 1000) },
    });
    await prisma.partnerSettlementLedger.update({
      where: { bookingId },
      data: { eligibleForPayoutAt: new Date(Date.now() - 1000) },
    });
    await sendRequest(baseUrl, 'POST', '/api/v1/admin/marketplace/settlements/release-mature', {
      token: setup.financeAdmin.token,
    });

    const unpaidPayoutRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-requests',
      {
        token: setup.partnerActor.token,
        body: {
          idempotencyKey: 'unpaid-payout-to-supersede',
          payoutAccountId: setup.payoutAccountId,
        },
      }
    );
    assert.equal(unpaidPayoutRes.status, 201);
    const unpaidPayoutId = unpaidPayoutRes.body.data.payoutRequest.id as string;

    // Patient opens a dispute ticket while payout is still REQUESTED (unpaid)
    const dispRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/disputes`,
      {
        token: patientA.token,
        body: {
          category: 'INCOMPLETE_SERVICE',
          description: 'Follow-up prescription was not uploaded',
        },
      }
    );
    assert.equal(dispRes.status, 201);
    assert.deepEqual(dispRes.body.data.supersededPayoutIds, [unpaidPayoutId]);

    const duplicateDisputeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/disputes`,
      {
        token: patientA.token,
        body: {
          category: 'INCOMPLETE_SERVICE',
          description: 'Duplicate active dispute must be rejected',
        },
      }
    );
    assert.equal(duplicateDisputeRes.status, 409);

    const supersededPayout = await prisma.partnerPayoutRequest.findUnique({
      where: { id: unpaidPayoutId },
    });
    assert.equal(supersededPayout?.payoutStatus, PayoutRequestStatus.CANCELLED_SUPERSEDED);

    // 8d. ON DELETE RESTRICT enforcement: deleting PartnerProfile or MarketplaceBooking with dependent records throws P2003
    await assert.rejects(
      async () => {
        await prisma.partnerProfile.delete({ where: { id: setup.profileId } });
      },
      (err: any) => err?.code === 'P2003'
    );
    await assert.rejects(
      async () => {
        await prisma.marketplaceBooking.delete({ where: { id: bookingId } });
      },
      (err: any) => err?.code === 'P2003'
    );

    const disputeAdmin = seedActor(UserRole.SUPER_ADMIN);
    const closeDisputeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/disputes/${dispRes.body.data.ticket.id}/resolve`,
      {
        token: disputeAdmin.token,
        body: {
          status: DisputeTicketStatus.CLOSED,
          resolutionNotes: 'Synthetic test closure for duplicate-resolution guard',
        },
      }
    );
    assert.equal(closeDisputeRes.status, 200);
    const duplicateCloseDisputeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/disputes/${dispRes.body.data.ticket.id}/resolve`,
      {
        token: disputeAdmin.token,
        body: {
          status: DisputeTicketStatus.CLOSED,
          resolutionNotes: 'Second synthetic resolution must be rejected',
        },
      }
    );
    assert.equal(duplicateCloseDisputeRes.status, 409);

    // 8e. Suspending a partner flags active bookings with continuityHandoverRequired = true without auto-cancelling IN_PROGRESS care
    const slot3Start = new Date(Date.now() + 900 * 60 * 1000);
    const slot3End = new Date(slot3Start.getTime() + 60 * 60 * 1000);
    const slot3Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: slot3Start.toISOString(),
          slotEndTime: slot3End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    const activeBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientA.token,
        body: {
          idempotencyKey: 'continuity-active-booking',
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: slot3Res.body.data.id,
          patientAddress: '77 Secret Enclave Jaipur',
        },
      }
    );
    const activeBookingId = activeBookingRes.body.data.id as string;
    await prisma.marketplaceBooking.update({
      where: { id: activeBookingId },
      data: {
        bookingStatus: MarketplaceBookingStatus.IN_PROGRESS,
        serviceStartedAt: new Date(),
      },
    });

    const suspendRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${setup.profileId}/verify`,
      {
        token: setup.ownerActor.token,
        body: {
          verificationStatus: PartnerVerificationStatus.SUSPENDED,
          rejectionReason: 'Compliance audit suspension',
        },
      }
    );
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.data.flaggedActiveBookingsForHandover, 1);

    const flaggedBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: activeBookingId },
    });
    assert.equal(flaggedBooking?.continuityHandoverRequired, true);

    // 8f. Verify AuditLog sanitization strips sensitive keys
    await auditService.record({
      actorId: setup.partnerActor.id,
      action: 'PARTNER_PAYOUT_ACCOUNT_CREATED',
      resourceType: 'PartnerPayoutAccount',
      resourceId: setup.payoutAccountId,
      details: {
        payoutMethod: 'UPI_VPA',
        upiId: 'secret@upi',
        registrationNumber: 'NMC-SECRET',
        clinicalNotes: 'Secret clinical note',
        completionOtp: '123456',
      },
    });
    const recordedEvents = auditService.getRecordedEvents();
    const lastAudit = recordedEvents[recordedEvents.length - 1];
    assert.equal(lastAudit.details?.payoutMethod, 'UPI_VPA');
    assert.equal(lastAudit.details?.accountNumber, undefined);
    assert.equal(lastAudit.details?.ifscCode, undefined);
    assert.equal(lastAudit.details?.upiId, undefined);
    assert.equal(lastAudit.details?.registrationNumber, undefined);
    assert.equal(lastAudit.details?.clinicalNotes, undefined);
    assert.equal(lastAudit.details?.completionOtp, undefined);

    // 8g. Concurrent dispute creation on one booking must produce exactly one active ticket.
    const raceSetup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000,
      homeVisitFeePaise: 0,
    });
    const raceBookingRes = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patientA.token,
      body: {
        idempotencyKey: `dispute-race-booking-${crypto.randomUUID()}`,
        partnerProfileId: raceSetup.profileId,
        serviceCatalogId: raceSetup.serviceId,
        availabilitySlotId: raceSetup.slotId,
        patientAddress: 'Synthetic test address, Todabhim 321611',
      },
    });
    assert.equal(raceBookingRes.status, 201);
    const raceBookingId = raceBookingRes.body.data.id as string;
    await prisma.marketplaceBooking.update({
      where: { id: raceBookingId },
      data: { bookingStatus: MarketplaceBookingStatus.COMPLETED },
    });
    const concurrentDisputes = await Promise.all([
      sendRequest(baseUrl, 'POST', `/api/v1/patient/marketplace/bookings/${raceBookingId}/disputes`, {
        token: patientA.token,
        body: { category: 'INCOMPLETE_SERVICE', description: 'Concurrent dispute attempt A' },
      }),
      sendRequest(baseUrl, 'POST', `/api/v1/patient/marketplace/bookings/${raceBookingId}/disputes`, {
        token: patientA.token,
        body: { category: 'INCOMPLETE_SERVICE', description: 'Concurrent dispute attempt B' },
      }),
    ]);
    assert.deepEqual(
      concurrentDisputes.map((response) => response.status).sort((a, b) => a - b),
      [201, 409]
    );
    const activeRaceDisputes = await prisma.serviceDisputeTicket.count({
      where: {
        bookingId: raceBookingId,
        status: { in: [DisputeTicketStatus.OPEN, DisputeTicketStatus.UNDER_ADMIN_REVIEW] },
      },
    });
    assert.equal(activeRaceDisputes, 1);
  });

  // ==========================================================================
  // 9. DAY 2 ADDITIVE WORKSPACE & OVERVIEW ENDPOINTS (CONSENT, BOOKINGS, PARTNER WORKSPACE, ADMIN CLINICAL FIREWALL)
  // ==========================================================================
  it('9. verifies Day 2 additive consent, patient bookings list, partner workspace OTP isolation, and admin overview FINANCE_ADMIN clinical firewall', async () => {
    const freshPatient = seedActor(UserRole.PATIENT, 'Day2Fresh');
    const setup = await seedVerifiedPartnerWithServiceAndSlot();

    // Consent must be explicit: missing or string-coerced values must never grant consent.
    const missingConsentFlagRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/consent',
      { token: freshPatient.token, body: { consentVersion: '1.0' } }
    );
    assert.equal(missingConsentFlagRes.status, 400);

    const stringConsentFlagRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/consent',
      { token: freshPatient.token, body: { isGranted: 'false', consentVersion: '1.0' } }
    );
    assert.equal(stringConsentFlagRes.status, 400);

    // 9a. Patient grants MARKETPLACE_SERVICE_DELIVERY consent via POST /api/v1/patient/marketplace/consent
    const consentRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/consent',
      {
        token: freshPatient.token,
        body: { isGranted: true, consentVersion: '1.0' },
      }
    );
    assert.equal(consentRes.status, 200);
    assert.equal(consentRes.body.data.isGranted, true);
    assert.equal(consentRes.body.data.purpose, ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY);

    // 9b. Patient creates booking and submits Manual UTR
    const bookRes = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: freshPatient.token,
      body: {
        idempotencyKey: `idem_day2_bk_${crypto.randomUUID()}`,
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'House 42, Todabhim, Rajasthan 321611',
        clinicalNotes: 'Confidential diabetes & hypertension follow-up notes',
      },
    });
    assert.equal(bookRes.status, 201);
    const bookingId = bookRes.body.data.id as string;

    const payRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/payments`,
      {
        token: freshPatient.token,
        body: {
          idempotencyKey: `idem_day2_pay_${crypto.randomUUID()}`,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          amountPaise: bookRes.body.data.grossTotalAmountPaise,
          externalReferenceUtr: 'UTRDAY2987654321',
        },
      }
    );
    assert.equal(payRes.status, 201);
    assert.equal(
      payRes.body.data.verificationStatus,
      PaymentVerificationStatus.PENDING
    );

    // 9c. Patient lists own bookings via GET /api/v1/patient/marketplace/bookings
    const listPatientBookingsRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/bookings',
      { token: freshPatient.token }
    );
    assert.equal(listPatientBookingsRes.status, 200);
    assert.equal(listPatientBookingsRes.body.data.items.length, 1);
    assert.equal(listPatientBookingsRes.body.data.items[0].id, bookingId);
    assert.equal(
      listPatientBookingsRes.body.data.items[0].paymentStatus,
      MarketplacePaymentStatus.PAYMENT_PENDING_VERIFICATION
    );

    // Verify UTR via Finance Admin, partner accepts, starts, and marks completed
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${payRes.body.data.id}/verify`,
      {
        token: setup.financeAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/respond`,
      {
        token: setup.partnerActor.token,
        body: { decision: 'ACCEPT' },
      }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/start`,
      { token: setup.partnerActor.token }
    );
    await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/complete`,
      {
        token: setup.partnerActor.token,
        body: { completionNotes: 'Completed visit' },
      }
    );

    // Patient list now contains completionOtpForPatient
    const listAfterComplete = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/bookings',
      { token: freshPatient.token }
    );
    assert.equal(listAfterComplete.status, 200);
    assert.match(listAfterComplete.body.data.items[0].completionOtpForPatient, /^[0-9]{6}$/);

    // 9d. Partner Workspace (GET /api/v1/partner/marketplace/workspace) NEVER exposes completionOtpForPatient
    const partnerWsRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/workspace',
      { token: setup.partnerActor.token }
    );
    assert.equal(partnerWsRes.status, 200);
    assert.equal(partnerWsRes.body.data.profile.id, setup.profileId);
    assert.equal(partnerWsRes.body.data.bookings.length, 1);
    assert.equal(partnerWsRes.body.data.bookings[0].completionOtpForPatient, undefined);
    assert.equal(
      partnerWsRes.body.data.bookings[0].patientAddress,
      'House 42, Todabhim, Rajasthan 321611'
    );
    assert.equal(
      partnerWsRes.body.data.bookings[0].clinicalNotes,
      'Confidential diabetes & hypertension follow-up notes'
    );

    // Patient withdraws marketplace consent: partner workspace and direct booking views
    // must immediately redact address/clinical notes, and service actions must be blocked.
    const consentWithdrawalRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/consent',
      {
        token: freshPatient.token,
        body: { isGranted: false, consentVersion: '1.0' },
      }
    );
    assert.equal(consentWithdrawalRes.status, 200);
    assert.equal(consentWithdrawalRes.body.data.isGranted, false);

    const partnerWsAfterWithdrawal = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/workspace',
      { token: setup.partnerActor.token }
    );
    assert.equal(partnerWsAfterWithdrawal.status, 200);
    assert.equal(partnerWsAfterWithdrawal.body.data.bookings[0].patientAddress, undefined);
    assert.equal(partnerWsAfterWithdrawal.body.data.bookings[0].clinicalNotes, undefined);

    const partnerActionAfterWithdrawal = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/start`,
      { token: setup.partnerActor.token }
    );
    assert.equal(partnerActionAfterWithdrawal.status, 403);

    const partnerCompletionAfterWithdrawal = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/confirm-otp`,
      {
        token: setup.partnerActor.token,
        body: {
          confirmationChannel: 'OTP_VERIFIED',
          otp: listAfterComplete.body.data.items[0].completionOtpForPatient,
        },
      }
    );
    assert.equal(partnerCompletionAfterWithdrawal.status, 403);

    const partnerDisputeAfterWithdrawal = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingId}/disputes`,
      {
        token: setup.partnerActor.token,
        body: {
          category: 'SERVICE_FOLLOW_UP',
          description: 'Partner dispute raised after consent withdrawal for testing.',
        },
      }
    );
    assert.equal(partnerDisputeAfterWithdrawal.status, 201);
    assert.equal(partnerDisputeAfterWithdrawal.body.data.booking.patientAddress, undefined);
    assert.equal(partnerDisputeAfterWithdrawal.body.data.booking.clinicalNotes, undefined);

    // A separate pending booking exercises partner cancellation after consent withdrawal.
    const cancelSetup = await seedVerifiedPartnerWithServiceAndSlot();
    const cancelPatient = await seedPatientWithConsent('PartnerCancelConsent');
    const cancelBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: cancelPatient.token,
        body: {
          idempotencyKey: `idem_partner_cancel_${crypto.randomUUID()}`,
          partnerProfileId: cancelSetup.profileId,
          serviceCatalogId: cancelSetup.serviceId,
          availabilitySlotId: cancelSetup.slotId,
          patientAddress: 'House 18, Todabhim, Rajasthan 321611',
          clinicalNotes: 'Private notes for cancellation privacy test',
        },
      }
    );
    assert.equal(cancelBookingRes.status, 201);
    const cancelBookingId = cancelBookingRes.body.data.id as string;
    const cancelConsentWithdrawal = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/consent',
      {
        token: cancelPatient.token,
        body: { isGranted: false, consentVersion: '1.0' },
      }
    );
    assert.equal(cancelConsentWithdrawal.status, 200);

    const partnerCancelAfterWithdrawal = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${cancelBookingId}/cancel`,
      {
        token: cancelSetup.partnerActor.token,
        body: { cancellationReason: 'Partner cannot proceed after consent withdrawal' },
      }
    );
    assert.equal(partnerCancelAfterWithdrawal.status, 200);
    assert.equal(partnerCancelAfterWithdrawal.body.data.patientAddress, undefined);
    assert.equal(partnerCancelAfterWithdrawal.body.data.clinicalNotes, undefined);

    // 9e. Admin Overview (GET /api/v1/admin/marketplace/overview) enforces FINANCE_ADMIN clinical firewall
    const financeOverviewRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/overview',
      { token: setup.financeAdmin.token }
    );
    assert.equal(financeOverviewRes.status, 200);
    assert.equal(financeOverviewRes.body.data.roleCapabilities.canManageFinance, true);
    assert.equal(financeOverviewRes.body.data.roleCapabilities.canVerifyPartnersAndServices, false);
    assert.equal(financeOverviewRes.body.data.bookings[0].clinicalNotes, undefined);
    assert.equal(financeOverviewRes.body.data.bookings[0].patientAddress, undefined);
    assert.equal(financeOverviewRes.body.data.bookings[0].completionOtpForPatient, undefined);

    const supportAdmin = seedActor(UserRole.SUPPORT_ADMIN);
    const supportOverviewRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/overview',
      { token: supportAdmin.token }
    );
    assert.equal(supportOverviewRes.status, 200);
    assert.equal(supportOverviewRes.body.data.roleCapabilities.canViewClinicalDetails, false);
    const supportBookingView = supportOverviewRes.body.data.bookings.find(
      (item: Record<string, unknown>) => item.id === bookingId
    );
    assert.ok(supportBookingView);
    assert.equal(supportBookingView.patientAddress, undefined);
    assert.equal(supportBookingView.clinicalNotes, undefined);
  });
});

