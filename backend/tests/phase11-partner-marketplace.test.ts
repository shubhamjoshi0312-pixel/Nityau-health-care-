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
  const originalNodeEnv = process.env.NODE_ENV;

  before(async () => {
    process.env.NODE_ENV = 'test';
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
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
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
    const serviceId = svcRes.body.data.id as string;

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

  it('0b. Video consultation and medicine delivery modes enforce partner-category eligibility', async () => {
    const doctorSetup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.DOCTOR });
    const allowedVideo = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/services',
      {
        token: doctorSetup.partnerActor.token,
        body: {
          serviceCode: `VID_${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          title: 'Doctor Video Consultation',
          description: 'Encrypted video teleconsultation with verified doctor.',
          deliveryMode: ServiceDeliveryMode.TELECONSULTATION,
          basePricePaise: 40000,
          homeVisitFeePaise: 0,
          durationMinutes: 20,
        },
      }
    );
    assert.equal(allowedVideo.status, 201);

    const rejectedMedForDoctor = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/services',
      {
        token: doctorSetup.partnerActor.token,
        body: {
          serviceCode: `MED_${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          title: 'Medicine Delivery by Doctor',
          description: 'Doctors cannot register pharmacy medicine delivery.',
          deliveryMode: ServiceDeliveryMode.MEDICINE_DELIVERY,
          basePricePaise: 10000,
          homeVisitFeePaise: 0,
          durationMinutes: 30,
        },
      }
    );
    assert.equal(rejectedMedForDoctor.status, 403);

    const pharmacySetup = await seedVerifiedPartnerWithServiceAndSlot({ role: UserRole.PHARMACY });
    const allowedMedDelivery = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/services',
      {
        token: pharmacySetup.partnerActor.token,
        body: {
          serviceCode: `RX_${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          title: 'Prescription Medicine Delivery',
          description: 'Verified pharmacy doorstep medicine delivery.',
          deliveryMode: ServiceDeliveryMode.MEDICINE_DELIVERY,
          basePricePaise: 25000,
          homeVisitFeePaise: 5000,
          durationMinutes: 45,
        },
      }
    );
    assert.equal(allowedMedDelivery.status, 201);

    const rejectedVideoForPharmacy = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/services',
      {
        token: pharmacySetup.partnerActor.token,
        body: {
          serviceCode: `PVID_${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          title: 'Pharmacy Video Consult',
          description: 'Pharmacies cannot offer doctor video teleconsultation.',
          deliveryMode: ServiceDeliveryMode.TELECONSULTATION,
          basePricePaise: 10000,
          homeVisitFeePaise: 0,
          durationMinutes: 20,
        },
      }
    );
    assert.equal(rejectedVideoForPharmacy.status, 403);
  });

  it('0. UTR submission fails closed outside the automated test runtime', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot();
    const patient = await seedPatientWithConsent('PaymentGate');
    const booking = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient.token,
      body: {
        idempotencyKey: `payment-gate-booking-${crypto.randomUUID()}`,
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'Test Address, Jaipur',
      },
    });
    assert.equal(booking.status, 201);
    const previousNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await assert.rejects(
        marketplaceService.submitBookingPayment(
          { userId: patient.id, role: UserRole.PATIENT },
          booking.body.data.id,
          {
            idempotencyKey: `payment-gate-utr-${crypto.randomUUID()}`,
            amountPaise: booking.body.data.grossTotalAmountPaise,
            channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
            externalReferenceUtr: 'UTRTESTGATE0001',
          }
        ),
        (error: any) => error.statusCode === 503 && error.code === 'SERVICE_UNAVAILABLE'
      );
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it('0b. Cross-workflow UTR collision rejects marketplace submission and rolls back its ledger row', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot();
    const patient = await seedPatientWithConsent('CrossWorkflowUtr');
    const booking = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patient.token,
      body: {
        idempotencyKey: `cross-workflow-booking-${crypto.randomUUID()}`,
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'Test Address, Jaipur',
      },
    });
    assert.equal(booking.status, 201);

    await (testPrismaAdapter as any).manualPaymentReferenceClaim.create({
      data: {
        normalizedReference: 'UTRCROSSWORKFLOW01',
        workflow: 'DOCTOR_CONSULTATION',
        status: 'REJECTED',
        amountPaise: booking.body.data.grossTotalAmountPaise,
        currency: 'INR',
        submittedByUserId: patient.id,
        consultationPaymentId: 'existing-consultation-payment',
        rejectionReason: 'Reference already reviewed',
        reviewedByAdminUserId: setup.financeAdmin.id,
        reviewedAt: new Date(),
      },
    });

    const submission = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${booking.body.data.id}/payments`,
      {
        token: patient.token,
        body: {
          idempotencyKey: `cross-workflow-payment-${crypto.randomUUID()}`,
          amountPaise: booking.body.data.grossTotalAmountPaise,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: 'UTRCROSSWORKFLOW01',
        },
      }
    );
    assert.equal(submission.status, 409);
    const ledgerEntry = await prisma.paymentLedgerEntry.findUnique({
      where: { externalReferenceUtr: 'UTRCROSSWORKFLOW01' },
    });
    assert.equal(ledgerEntry, null);
    const unchangedBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: booking.body.data.id },
    });
    assert.equal(unchangedBooking?.bookingStatus, MarketplaceBookingStatus.PENDING_PAYMENT);
  });

  it('0c. Payment idempotency replay is restricted to the original booking owner and booking', async () => {
    const setupA = await seedVerifiedPartnerWithServiceAndSlot();
    const setupB = await seedVerifiedPartnerWithServiceAndSlot();
    const patientA = await seedPatientWithConsent('PaymentReplayOwner');
    const patientB = await seedPatientWithConsent('PaymentReplayOther');
    const createBooking = async (patient: any, setup: any, suffix: string) =>
      sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
        token: patient.token,
        body: {
          idempotencyKey: `payment-replay-booking-${suffix}-${crypto.randomUUID()}`,
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: setup.slotId,
          patientAddress: 'Test Address, Jaipur',
        },
      });

    const bookingA = await createBooking(patientA, setupA, 'A');
    const bookingB = await createBooking(patientB, setupB, 'B');
    assert.equal(bookingA.status, 201);
    assert.equal(bookingB.status, 201);

    const idempotencyKey = `payment-replay-${crypto.randomUUID()}`;
    const firstPayment = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingA.body.data.id}/payments`,
      {
        token: patientA.token,
        body: {
          idempotencyKey,
          amountPaise: bookingA.body.data.grossTotalAmountPaise,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: `UTRREPLAY${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        },
      }
    );
    assert.equal(firstPayment.status, 201);

    const crossBookingReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingB.body.data.id}/payments`,
      {
        token: patientA.token,
        body: {
          idempotencyKey,
          amountPaise: bookingB.body.data.grossTotalAmountPaise,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: `UTRREPLAY${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        },
      }
    );
    assert.equal(crossBookingReplay.status, 409);

    const crossUserReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingA.body.data.id}/payments`,
      {
        token: patientB.token,
        body: {
          idempotencyKey,
          amountPaise: bookingA.body.data.grossTotalAmountPaise,
          channelType: PaymentChannelType.MANUAL_UTR_VERIFIED,
          externalReferenceUtr: `UTRREPLAY${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        },
      }
    );
    assert.equal(crossUserReplay.status, 403);
  });

  it('0d. Refund idempotency replay is restricted to the original booking owner and booking', async () => {
    const setupA = await seedVerifiedPartnerWithServiceAndSlot();
    const setupB = await seedVerifiedPartnerWithServiceAndSlot();
    const patientA = await seedPatientWithConsent('RefundReplayOwner');
    const patientB = await seedPatientWithConsent('RefundReplayOther');
    const createBooking = async (patient: any, setup: any, suffix: string) =>
      sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
        token: patient.token,
        body: {
          idempotencyKey: `refund-replay-booking-${suffix}-${crypto.randomUUID()}`,
          partnerProfileId: setup.profileId,
          serviceCatalogId: setup.serviceId,
          availabilitySlotId: setup.slotId,
          patientAddress: 'Test Address, Jaipur',
        },
      });

    const bookingA = await createBooking(patientA, setupA, 'A');
    const bookingB = await createBooking(patientB, setupB, 'B');
    assert.equal(bookingA.status, 201);
    assert.equal(bookingB.status, 201);

    // Mark the test bookings as paid through the isolated in-memory adapter;
    // no real payment or gateway is involved in this authorization regression.
    await prisma.marketplaceBooking.update({
      where: { id: bookingA.body.data.id },
      data: { paymentStatus: MarketplacePaymentStatus.PAID_VERIFIED },
    });
    await prisma.marketplaceBooking.update({
      where: { id: bookingB.body.data.id },
      data: { paymentStatus: MarketplacePaymentStatus.PAID_VERIFIED },
    });

    const idempotencyKey = `refund-replay-${crypto.randomUUID()}`;
    const firstRefund = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingA.body.data.id}/refunds`,
      {
        token: patientA.token,
        body: {
          idempotencyKey,
          requestedAmountPaise: 1_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Authorization replay regression test',
        },
      }
    );
    assert.equal(firstRefund.status, 201);

    const crossUserReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingA.body.data.id}/refunds`,
      {
        token: patientB.token,
        body: {
          idempotencyKey,
          requestedAmountPaise: 1_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Must not disclose another patient refund',
        },
      }
    );
    assert.equal(crossUserReplay.status, 403);

    const crossBookingReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingB.body.data.id}/refunds`,
      {
        token: patientA.token,
        body: {
          idempotencyKey,
          requestedAmountPaise: 1_000,
          allocationMode: RefundAllocationMode.PROPORTIONAL,
          reason: 'Must not replay refund against another booking',
        },
      }
    );
    assert.equal(crossBookingReplay.status, 409);
  });

  it('0a. New bank-account payout registration is rejected', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot();
    const rejected = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/payout-accounts',
      {
        token: setup.partnerActor.token,
        body: {
          payoutMethod: PayoutMethodType.BANK_IMPS_NEFT,
          beneficiaryName: 'Legacy Bank Destination',
          accountNumber: '123456789012',
          ifscCode: 'HDFC0001234',
        },
      }
    );
    assert.equal(rejected.status, 400);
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
      assert.equal(approvedPartner.body.data.isPubliclyListed, true);
      assert.equal(approvedPartner.body.data.isAcceptingBookings, true);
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

  it('2. Service Catalog Pricing, Price History Audit Trail, and 4-Tier 5% Commission Precedence', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      basePricePaise: 100_000, // ₹1,000
      homeVisitFeePaise: 25_000, // ₹250
    });
    const patient = await seedPatientWithConsent('CommTest');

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

  it('5. Completion OTP Encryption, 5-Attempt Lockout, and 48h Unresponsive Patient Escalation with High-Value Dual-Control Admin Approval', async () => {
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
    const paySub = await sendRequest(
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
    assert.equal(paySub.status, 201);
    const pendingUtrClaim = await prisma.manualPaymentReferenceClaim.findUnique({
      where: { normalizedReference: 'UTROTP600000' },
    });
    assert.equal(pendingUtrClaim?.workflow, 'MARKETPLACE_BOOKING');
    assert.equal(pendingUtrClaim?.status, 'PENDING');
    assert.equal(pendingUtrClaim?.amountPaise, 600_000);
    assert.equal(pendingUtrClaim?.marketplacePaymentLedgerEntryId, paySub.body.data.id);

    const payVer = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${paySub.body.data.id}/verify`,
      {
        token: setup.financeAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    assert.equal(payVer.status, 200);
    const verifiedUtrClaim = await prisma.manualPaymentReferenceClaim.findUnique({
      where: { normalizedReference: 'UTROTP600000' },
    });
    assert.equal(verifiedUtrClaim?.status, 'VERIFIED');
    assert.equal(verifiedUtrClaim?.reviewedByAdminUserId, setup.financeAdmin.id);
    assert.ok(verifiedUtrClaim?.reviewedAt instanceof Date);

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
  });

  // ==========================================================================
  // 9. DAY 2 ADDITIVE WORKSPACE & OVERVIEW ENDPOINTS (CONSENT, BOOKINGS, PARTNER WORKSPACE, ADMIN CLINICAL FIREWALL)
  // ==========================================================================
  it('9. verifies Day 2 additive consent, patient bookings list, partner workspace OTP isolation, and admin overview FINANCE_ADMIN clinical firewall', async () => {
    const freshPatient = seedActor(UserRole.PATIENT, 'Day2Fresh');
    const setup = await seedVerifiedPartnerWithServiceAndSlot();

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
  });

  it('0e. Reschedule receipt replay and cancellation are restricted to authorized booking actors', async () => {
    const setup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      slotStartOffsetMinutes: 240,
      slotDurationMinutes: 60,
    });
    const patientA = await seedPatientWithConsent('RescheduleOwner');
    const patientB = await seedPatientWithConsent('RescheduleOther');

    const targetSlotStart = new Date(setup.slotEnd.getTime() + 60 * 60 * 1000);
    const targetSlotEnd = new Date(targetSlotStart.getTime() + 60 * 60 * 1000);
    const targetSlot = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: setup.partnerActor.token,
        body: {
          serviceCatalogId: setup.serviceId,
          slotStartTime: targetSlotStart.toISOString(),
          slotEndTime: targetSlotEnd.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(targetSlot.status, 201);

    const booking = await sendRequest(baseUrl, 'POST', '/api/v1/patient/marketplace/bookings', {
      token: patientA.token,
      body: {
        idempotencyKey: `reschedule-auth-booking-${crypto.randomUUID()}`,
        partnerProfileId: setup.profileId,
        serviceCatalogId: setup.serviceId,
        availabilitySlotId: setup.slotId,
        patientAddress: 'Test Address, Jaipur',
      },
    });
    assert.equal(booking.status, 201);
    const bookingId = booking.body.data.id as string;
    const rescheduleKey = `reschedule-auth-${crypto.randomUUID()}`;

    const ownerReschedule = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/reschedule`,
      {
        token: patientA.token,
        body: {
          rescheduleIdempotencyKey: rescheduleKey,
          newAvailabilitySlotId: targetSlot.body.data.id,
          reason: 'Owner requested a different time',
        },
      }
    );
    assert.equal(ownerReschedule.status, 200);

    const unauthorizedRescheduleReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/reschedule`,
      {
        token: patientB.token,
        body: {
          rescheduleIdempotencyKey: rescheduleKey,
          newAvailabilitySlotId: targetSlot.body.data.id,
          reason: 'Unauthorized receipt replay',
        },
      }
    );
    assert.equal(unauthorizedRescheduleReplay.status, 403);

    const cancelSetup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      slotStartOffsetMinutes: 360,
      slotDurationMinutes: 60,
    });
    const cancelOwner = await seedPatientWithConsent('CancelOwner');
    const cancelOther = await seedPatientWithConsent('CancelOther');
    const cancelBooking = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: cancelOwner.token,
        body: {
          idempotencyKey: `cancel-auth-booking-${crypto.randomUUID()}`,
          partnerProfileId: cancelSetup.profileId,
          serviceCatalogId: cancelSetup.serviceId,
          availabilitySlotId: cancelSetup.slotId,
          patientAddress: 'Test Address, Jaipur',
        },
      }
    );
    assert.equal(cancelBooking.status, 201);
    const cancelBookingId = cancelBooking.body.data.id as string;

    const unauthorizedCancellation = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${cancelBookingId}/cancel`,
      {
        token: cancelOther.token,
        body: { cancellationReason: 'Unauthorized cancellation attempt' },
      }
    );
    assert.equal(unauthorizedCancellation.status, 403);

    const unchangedBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: cancelBookingId },
    });
    assert.equal(unchangedBooking?.bookingStatus, MarketplaceBookingStatus.PENDING_PAYMENT);

    const partnerCancelSetup = await seedVerifiedPartnerWithServiceAndSlot({
      role: UserRole.DOCTOR,
      slotStartOffsetMinutes: 480,
      slotDurationMinutes: 60,
    });
    const partnerCancelPatient = await seedPatientWithConsent('PartnerCancelPatient');
    const partnerCancelBooking = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: partnerCancelPatient.token,
        body: {
          idempotencyKey: `partner-cancel-booking-${crypto.randomUUID()}`,
          partnerProfileId: partnerCancelSetup.profileId,
          serviceCatalogId: partnerCancelSetup.serviceId,
          availabilitySlotId: partnerCancelSetup.slotId,
          patientAddress: 'Test Address, Jaipur',
        },
      }
    );
    assert.equal(partnerCancelBooking.status, 201);
    const partnerCancelBookingId = partnerCancelBooking.body.data.id as string;

    const partnerCancellation = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${partnerCancelBookingId}/cancel`,
      {
        token: partnerCancelSetup.partnerActor.token,
        body: { cancellationReason: 'Partner requested cancellation' },
      }
    );
    assert.equal(partnerCancellation.status, 200);
    assert.equal(
      partnerCancellation.body.data.bookingStatus,
      MarketplaceBookingStatus.CANCELLED_BY_PARTNER
    );

    const unauthorizedTerminalReplay = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${partnerCancelBookingId}/cancel`,
      {
        token: cancelOther.token,
        body: { cancellationReason: 'Probe terminal booking state' },
      }
    );
    assert.equal(unauthorizedTerminalReplay.status, 403);
  });

});

