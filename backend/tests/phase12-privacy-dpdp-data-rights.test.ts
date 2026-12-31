import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  AuditAction,
  ConsentPurpose,
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
} from '@prisma/client';
import { createApp } from '../src/app.js';
import { auditService } from '../src/common/services/audit.service.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil, decryptPrivacyPayload } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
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
    headers?: Record<string, string>;
  }
): Promise<HttpResponse> {
  const url = new URL(path, baseUrl);
  const payloadBuffer =
    options?.body !== undefined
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
            // Keep raw string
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

let mobileCounter = 9500000000;
function nextMobile(): string {
  mobileCounter += 1;
  return String(mobileCounter);
}

describe('Phase 12 (Day 3): Privacy, DPDP Consent Management, Account Deactivation/Deletion & Data Rights Suite [IN_MEMORY_ADAPTER]', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    injectTestDatabaseAdapter(testPrismaAdapter);
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    injectTestDatabaseAdapter(null);
  });

  beforeEach(() => {
    testPrismaAdapter.reset();
    auditService.clearTestStore();
  });

  async function seedActor(role: UserRole, fullName: string) {
    const userId = crypto.randomUUID();
    const mobile = nextMobile();
    testPrismaAdapter.seedTestUser({
      id: userId,
      mobile,
      role,
      fullName,
    });
    if (role === UserRole.PATIENT) {
      await prisma.patient.create({
        data: {
          userId,
          patientId: `PAT-D3-${mobile.slice(-5)}`,
          fullName,
          firstName: fullName.split(' ')[0] ?? fullName,
          lastName: fullName.split(' ')[1] ?? 'Patient',
          city: 'Todabhim',
          state: 'Rajasthan',
          pincode: '321611',
          addressLine1: 'Ward 4, Todabhim',
          allergiesJson: JSON.stringify([{ allergen: 'Penicillin', severity: 'MODERATE' }]),
          emergencyContactsJson: JSON.stringify([
            { name: 'Ramesh Family', relationship: 'Brother', mobile: '9876543210', isActive: true },
          ]),
        },
      });
    }
    const token = cryptoUtil.signAccessToken({
      userId,
      mobile,
      role,
    });
    return { userId, mobile, role, token };
  }

  it('1. Bilingual Privacy Policy & Terms and Conditions: Truthful Owner Confirmation Placeholders and Non-Emergency Medical Disclaimer', async () => {
    const docsRes = await sendRequest(baseUrl, 'GET', '/api/v1/privacy/documents');
    assert.equal(docsRes.status, 200);
    const { privacyPolicy, termsAndConditions } = docsRes.body.data;

    // Must contain bilingual sections (English + Hindi)
    assert.ok(privacyPolicy.sections.length >= 7);
    for (const sec of privacyPolicy.sections) {
      assert.ok(sec.title.en.length > 3);
      assert.ok(sec.title.hi.length > 3);
      assert.ok(sec.body.en.length > 20);
      assert.ok(sec.body.hi.length > 20);
    }

    // Must NOT invent company registration details; must mark unknown business details as placeholders requiring owner confirmation
    assert.ok(privacyPolicy.placeholdersRequiringOwnerConfirmation.length >= 4);
    assert.ok(
      privacyPolicy.placeholdersRequiringOwnerConfirmation.some((p: string) =>
        p.includes('OWNER_CONFIRMATION_REQUIRED')
      )
    );

    // Terms must explicitly state NityaAyu is NOT a hospital or emergency medical provider
    assert.ok(termsAndConditions.nonEmergencyMedicalDisclaimer.en.includes('NOT a hospital'));
    assert.ok(termsAndConditions.nonEmergencyMedicalDisclaimer.en.includes('108'));
    assert.ok(termsAndConditions.nonEmergencyMedicalDisclaimer.hi.includes('108'));
    assert.ok(termsAndConditions.sections.length >= 6);
  });

  it('2. Granular Patient Consent Management: Independent Grant/Withdraw, Versioned History, and Operational Enforcement on Withdrawal', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Sita Devi');

    // 2a. Initial consent dashboard lists all 4 unbundled purposes
    const initDashboard = await sendRequest(baseUrl, 'GET', '/api/v1/patient/privacy/consents', {
      token: patient.token,
    });
    assert.equal(initDashboard.status, 200);
    assert.equal(initDashboard.body.data.consents.length, 4);
    for (const c of initDashboard.body.data.consents) {
      assert.equal(c.isOptional, true);
      assert.equal(c.currentStatus.isGranted, false);
    }

    // 2b. Grant HOME_CARE_CLINICAL_DELIVERY independently (other consents remain false — never bundled)
    const grantHc = await sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
      },
    });
    assert.equal(grantHc.status, 200);
    assert.equal(grantHc.body.data.consent.isGranted, true);

    const afterGrantDashboard = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/privacy/consents',
      { token: patient.token }
    );
    const hcStatus = afterGrantDashboard.body.data.consents.find(
      (c: any) => c.purpose === ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY
    );
    const mpStatus = afterGrantDashboard.body.data.consents.find(
      (c: any) => c.purpose === ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY
    );
    assert.equal(hcStatus.currentStatus.isGranted, true);
    assert.equal(mpStatus.currentStatus.isGranted, false);

    // 2c. Withdraw HOME_CARE_CLINICAL_DELIVERY and verify history records GRANTED then REVOKED
    const withdrawHc = await sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
        isGranted: false,
        consentVersion: '1.0',
        withdrawalReason: 'Testing granular consent withdrawal',
      },
    });
    assert.equal(withdrawHc.status, 200);
    assert.equal(withdrawHc.body.data.consent.isGranted, false);
    assert.ok(withdrawHc.body.data.consent.revokedAt);

    const historyRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/privacy/consents/history',
      { token: patient.token }
    );
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.body.data.items.length, 2);
    const actions = historyRes.body.data.items.map((e: any) => e.action).sort();
    assert.deepEqual(actions, ['GRANTED', 'REVOKED']);
  });

  it('3. Cross-Patient IDOR, Unauthorized Account Deletion, and Non-Patient Role Protection', async () => {
    const patientA = await seedActor(UserRole.PATIENT, 'Patient Alpha');
    const patientB = await seedActor(UserRole.PATIENT, 'Patient Bravo');
    const nurseActor = await seedActor(UserRole.STAFF_NURSE, 'Nurse Kiran');

    // 3a. Unauthenticated account deletion request must fail with 401
    const unauthDel = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/account-requests',
      {
        body: {
          requestType: 'PERMANENT_DELETION',
          reason: 'Unauthenticated deletion attempt',
          confirmUnderstandConsequences: true,
        },
      }
    );
    assert.equal(unauthDel.status, 401);

    // 3b. Patient B attempting to delete Patient A's account via targetUserId must be blocked with 403
    const crossDel = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/account-requests',
      {
        token: patientB.token,
        body: {
          requestType: 'PERMANENT_DELETION',
          reason: 'Malicious cross-patient account deletion attempt',
          confirmUnderstandConsequences: true,
          targetUserId: patientA.userId,
        },
      }
    );
    assert.equal(crossDel.status, 403);

    // 3c. Patient B attempting to export Patient A's personal data via query parameter must be blocked with 403
    const crossExport = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/privacy/data-export?userId=${patientA.userId}`,
      { token: patientB.token }
    );
    assert.equal(crossExport.status, 403);

    // 3d. Patient B attempting to withdraw Patient A's consent must be blocked with 403
    const crossConsent = await sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/consents', {
      token: patientB.token,
      body: {
        purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
        isGranted: false,
        consentVersion: '1.0',
        targetUserId: patientA.userId,
      },
    });
    assert.equal(crossConsent.status, 403);

    // 3e. Non-patient role (STAFF_NURSE) attempting to call patient data-export or account deletion must be blocked with 403
    const nurseExport = await sendRequest(baseUrl, 'GET', '/api/v1/patient/privacy/data-export', {
      token: nurseActor.token,
    });
    assert.equal(nurseExport.status, 403);

    // Verify UNAUTHORIZED_ACCESS_BLOCKED audit events were recorded
    const blockedAudits = await prisma.auditLog.findMany({
      where: { action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED },
    });
    assert.ok(blockedAudits.length >= 4);
  });

  it('4. Account Deactivation & Permanent Deletion Workflow: Confirmation Gate, Active Booking Hold, Anonymization, and Legal Retention of Clinical/Financial Records', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Mohan Lal');
    const opsAdmin = await seedActor(UserRole.OPERATIONS_ADMIN, 'Ops Admin Rajesh');
    const financeAdmin = await seedActor(UserRole.FINANCE_ADMIN, 'Finance Admin Meera');

    // 4a. Submitting deletion without confirmation checkbox must fail with 422
    const unconfirmedRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/account-requests',
      {
        token: patient.token,
        body: {
          requestType: 'PERMANENT_DELETION',
          reason: 'Want to delete my account without checking confirmation',
          confirmUnderstandConsequences: false,
        },
      }
    );
    assert.equal(unconfirmedRes.status, 422);

    // 4b. Seed one ACTIVE Home-Care booking and one COMPLETED Home-Care booking for the patient
    const activeBooking = await prisma.homeCareBooking.create({
      data: {
        bookingReference: 'HC-D3-ACTIVE-01',
        patientUserId: patient.userId,
        serviceType: HomeCareServiceType.STAFF_NURSE,
        shiftType: HomeCareShiftType.MORNING,
        serviceDate: '2027-10-15',
        startDateTime: new Date('2027-10-15T08:00:00.000Z'),
        endDateTime: new Date('2027-10-15T16:00:00.000Z'),
        addressLine: 'Ward 4, Todabhim',
        landmark: null,
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Active shift note',
        careRequirements: 'Vitals check',
        status: HomeCareBookingStatus.IN_PROGRESS,
        cancellationReason: null,
        cancelledAt: null,
      },
    });

    const completedBooking = await prisma.homeCareBooking.create({
      data: {
        bookingReference: 'HC-D3-COMPLETED-01',
        patientUserId: patient.userId,
        serviceType: HomeCareServiceType.GDA,
        shiftType: HomeCareShiftType.AFTERNOON,
        serviceDate: '2026-10-10',
        startDateTime: new Date('2026-10-10T08:00:00.000Z'),
        endDateTime: new Date('2026-10-10T16:00:00.000Z'),
        addressLine: 'Ward 4, Todabhim',
        landmark: null,
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Historical completed shift',
        careRequirements: 'Mobility care',
        status: HomeCareBookingStatus.COMPLETED,
        cancellationReason: null,
        cancelledAt: null,
      },
    });

    // 4c. Submit PERMANENT_DELETION while an active booking exists -> status is HOLD_ACTIVE_BOOKINGS_OR_DISPUTES
    const delReqRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/account-requests',
      {
        token: patient.token,
        body: {
          requestType: 'PERMANENT_DELETION',
          reason: 'Requesting permanent erasure of personal profile',
          confirmUnderstandConsequences: true,
        },
      }
    );
    assert.equal(delReqRes.status, 201);
    const referenceId = delReqRes.body.data.referenceId as string;
    assert.match(referenceId, /^ACR-DEL-[A-Z0-9]{8}$/);
    assert.equal(delReqRes.body.data.status, 'HOLD_ACTIVE_BOOKINGS_OR_DISPUTES');
    assert.equal(delReqRes.body.data.retentionSummary.activeHomeCareBookingsCount, 1);
    assert.equal(delReqRes.body.data.retentionSummary.completedClinicalVisitsRetainedCount, 1);

    // 4d. FINANCE_ADMIN Clinical Firewall: FINANCE_ADMIN cannot view privacy overview or review patient account deletion
    const financeOverview = await sendRequest(baseUrl, 'GET', '/api/v1/admin/privacy/overview', {
      token: financeAdmin.token,
    });
    assert.equal(financeOverview.status, 403);

    const financeReview = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/privacy/account-requests/${referenceId}/review`,
      {
        token: financeAdmin.token,
        body: {
          decision: 'APPROVE',
          reviewNotes: 'Finance Admin attempting to approve clinical account deletion',
        },
      }
    );
    assert.equal(financeReview.status, 403);

    // 4e. OPERATIONS_ADMIN cannot approve PERMANENT_DELETION while the active booking is still IN_PROGRESS (409 CONFLICT)
    const prematureApprove = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/privacy/account-requests/${referenceId}/review`,
      {
        token: opsAdmin.token,
        body: {
          decision: 'APPROVE',
          reviewNotes: 'Attempting approval before active shift completes',
        },
      }
    );
    assert.equal(prematureApprove.status, 409);

    // 4f. Complete the active booking, then OPERATIONS_ADMIN approves PERMANENT_DELETION
    await prisma.homeCareBooking.update({
      where: { id: activeBooking.id },
      data: { status: HomeCareBookingStatus.COMPLETED },
    });

    const approveRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/privacy/account-requests/${referenceId}/review`,
      {
        token: opsAdmin.token,
        body: {
          decision: 'APPROVE',
          reviewNotes: 'Active shift completed; approved PII anonymization with statutory clinical retention',
        },
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.status, 'APPROVED_ANONYMIZED_WITH_RETENTION');

    // Verify personal profile fields were anonymized, user account deactivated, AND completed clinical records were retained (never hard-deleted)
    const afterPatient = await prisma.patient.findUnique({ where: { userId: patient.userId } });
    assert.ok(afterPatient);
    assert.equal(afterPatient!.firstName, null);
    assert.equal(afterPatient!.lastName, null);
    assert.equal(afterPatient!.addressLine1, null);
    assert.equal(afterPatient!.allergiesJson, null);
    assert.equal(afterPatient!.emergencyContactsJson, null);
    assert.ok(afterPatient!.fullName.startsWith('Anonymized Patient'));

    const afterUser = await prisma.user.findUnique({ where: { id: patient.userId } });
    assert.equal(afterUser!.isActive, false);

    // Completed clinical records remain intact for statutory retention
    const retainedBooking1 = await prisma.homeCareBooking.findUnique({
      where: { id: activeBooking.id },
    });
    const retainedBooking2 = await prisma.homeCareBooking.findUnique({
      where: { id: completedBooking.id },
    });
    assert.ok(retainedBooking1);
    assert.ok(retainedBooking2);
  });

  it('5. Patient Data Rights (Export, Correction, Erasure, Grievance), Session Expiry Guard, and Audit Log Redaction', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Kavita Meena');

    // 5a. Export Personal Data (Right to Access & Portability)
    const exportRes = await sendRequest(baseUrl, 'GET', '/api/v1/patient/privacy/data-export', {
      token: patient.token,
    });
    assert.equal(exportRes.status, 200);
    assert.match(exportRes.body.data.exportReferenceId, /^EXP-PAT-D3-/);
    assert.equal(exportRes.body.data.dataPrincipal.fullName, 'Kavita Meena');
    assert.equal(exportRes.body.data.dataPrincipal.passwordHash, undefined);
    assert.equal(exportRes.body.data.dataPrincipal.passwordSalt, undefined);

    // 5b. Submit Data Correction Request (Right to Correction)
    const corrRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/data-rights-requests',
      {
        token: patient.token,
        body: {
          requestType: 'DATA_CORRECTION',
          targetFields: ['city', 'pincode'],
          details: 'Moved from Todabhim to Jaipur city',
          proposedCorrections: {
            city: 'Jaipur',
            pincode: '302001',
          },
        },
      }
    );
    assert.equal(corrRes.status, 201);
    assert.match(corrRes.body.data.referenceId, /^DRR-[A-Z0-9]{8}$/);
    assert.equal(corrRes.body.data.status, 'COMPLETED');

    const updatedProfile = await prisma.patient.findUnique({ where: { userId: patient.userId } });
    assert.equal(updatedProfile!.city, 'Jaipur');
    assert.equal(updatedProfile!.pincode, '302001');

    // 5c. Submit Privacy Grievance Ticket (Right to Grievance Redressal)
    const grvRes = await sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/grievances', {
      token: patient.token,
      body: {
        category: 'CONSENT_AND_DATA_SHARING',
        subject: 'Clarification on partner data access window',
        description: 'Please confirm when partner access to my home visit address expires after completion.',
      },
    });
    assert.equal(grvRes.status, 201);
    assert.match(grvRes.body.data.referenceId, /^GRV-[A-Z0-9]{8}$/);
    assert.equal(grvRes.body.data.status, 'OPEN');

    // 5d. Audit Log Redaction: Forbidden keys must never appear in AuditLog detailsJson
    await auditService.record({
      actorId: patient.userId,
      action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: 'RedactionVerification',
      resourceId: 'redaction-check-1',
      details: {
        safeNote: 'Allowed metadata',
        password: 'super-secret-password',
        passwordHash: 'scrypt-hash',
        token: 'jwt-token',
        otp: '123456',
        completionOtp: '654321',
        clinicalNotes: 'Confidential diagnosis',
        patientAddress: 'Secret home address',
        accountNumber: '123456789012',
        events: [
          { label: 'safe event', password: 'array-secret', nested: [{ patientAddress: 'array-address', safe: true }] },
          [{ clinicalNotes: 'array-clinical-secret', safe: 'nested-array-safe' }],
        ],
      },
    });
    const redactionLogs = await prisma.auditLog.findMany({
      where: { resourceType: 'RedactionVerification' },
    });
    assert.equal(redactionLogs.length, 1);
    const parsedDetails = JSON.parse(redactionLogs[0].detailsJson!);
    assert.equal(parsedDetails.safeNote, 'Allowed metadata');
    assert.equal(parsedDetails.password, undefined);
    assert.equal(parsedDetails.passwordHash, undefined);
    assert.equal(parsedDetails.token, undefined);
    assert.equal(parsedDetails.otp, undefined);
    assert.equal(parsedDetails.completionOtp, undefined);
    assert.equal(parsedDetails.clinicalNotes, undefined);
    assert.equal(parsedDetails.patientAddress, undefined);
    assert.equal(parsedDetails.accountNumber, undefined);
    assert.deepEqual(parsedDetails.events, [
      { label: 'safe event', nested: [{ safe: true }] },
      [{ safe: 'nested-array-safe' }],
    ]);

    // 5e. Session Expiry / Revocation during account requests must return 401 UNAUTHORIZED
    const logoutRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/logout', {
      token: patient.token,
    });
    assert.equal(logoutRes.status, 200);

    const postLogoutAccountReq = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/account-requests',
      {
        token: patient.token,
        body: {
          requestType: 'TEMPORARY_DEACTIVATION',
          reason: 'Attempting request with revoked session token',
          confirmUnderstandConsequences: true,
        },
      }
    );
    assert.equal(postLogoutAccountReq.status, 401);
  });

  it('6. Phase 1C SG-01: Home-Care Booking Creation Enforces Active HOME_CARE_CLINICAL_DELIVERY Consent (403 Missing, 403 Revoked, 201 Granted)', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Gopal Sharma');

    const bookingPayload = {
      serviceType: HomeCareServiceType.STAFF_NURSE,
      shiftType: HomeCareShiftType.MORNING,
      serviceDate: '2027-11-20',
      address: 'Ward 7, Todabhim',
      city: 'Todabhim',
      state: 'Rajasthan',
      pincode: '321611',
      patientNotes: 'Daily vitals and dressing check',
    };

    // 6a. Missing consent -> 403 INSUFFICIENT_PERMISSIONS
    const missingConsentRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/home-care/bookings',
      {
        token: patient.token,
        body: bookingPayload,
      }
    );
    assert.equal(missingConsentRes.status, 403);
    assert.equal(missingConsentRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 6b. Grant consent -> 201 Created
    const grantRes = await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
      },
    });
    assert.equal(grantRes.status, 200);

    const grantedBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/home-care/bookings',
      {
        token: patient.token,
        body: bookingPayload,
      }
    );
    assert.equal(grantedBookingRes.status, 201);
    assert.ok(grantedBookingRes.body.data.id);

    // 6c. Revoke consent -> subsequent booking fails with 403 INSUFFICIENT_PERMISSIONS
    const revokeRes = await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
        isGranted: false,
        consentVersion: '1.0',
      },
    });
    assert.equal(revokeRes.status, 200);

    const revokedBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/home-care/bookings',
      {
        token: patient.token,
        body: {
          ...bookingPayload,
          serviceDate: '2027-11-21',
        },
      }
    );
    assert.equal(revokedBookingRes.status, 403);
    assert.equal(revokedBookingRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  it('7. Phase 1C SG-02: Patient Profile Update Enforces CARE_RECORD_PROCESSING for Clinical Fields and EMERGENCY_CONTACT_DISCLOSURE for Emergency Contacts Without Partial Writes', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Radha Bai');

    // 7a. Basic demographic update succeeds without clinical or emergency consent (200)
    const demoRes = await sendRequest(baseUrl, 'PATCH', '/api/v1/patient/profile', {
      token: patient.token,
      body: {
        firstName: 'Radha',
        lastName: 'Bai',
        dateOfBirth: '1988-04-12',
        gender: 'FEMALE',
        addressLine1: 'Near Subhash Chowk',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      },
    });
    assert.equal(demoRes.status, 200);
    assert.equal(demoRes.body.data.firstName, 'Radha');
    assert.equal(demoRes.body.data.gender, 'FEMALE');

    // 7b. Missing CARE_RECORD_PROCESSING blocks bloodGroup, allergies, and importantMedicalInfo (403) and does not partially write demographic fields in the same request
    const missingClinicalRes = await sendRequest(baseUrl, 'PATCH', '/api/v1/patient/profile', {
      token: patient.token,
      body: {
        firstName: 'ShouldNotWrite',
        bloodGroup: 'B+',
        allergies: [{ allergen: 'Sulfa', severity: 'SEVERE' }],
      },
    });
    assert.equal(missingClinicalRes.status, 403);
    assert.equal(missingClinicalRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    const profileAfterBlockedClinical = await prisma.patient.findUnique({
      where: { userId: patient.userId },
    });
    assert.equal(profileAfterBlockedClinical!.firstName, 'Radha');

    // 7c. Missing EMERGENCY_CONTACT_DISCLOSURE blocks emergencyContacts (403)
    const missingEmergencyRes = await sendRequest(baseUrl, 'PATCH', '/api/v1/patient/profile', {
      token: patient.token,
      body: {
        emergencyContacts: [
          {
            name: 'Suresh Meena',
            relationship: 'Spouse',
            mobile: '9812345678',
            priority: 1,
            isActive: true,
          },
        ],
      },
    });
    assert.equal(missingEmergencyRes.status, 403);
    assert.equal(missingEmergencyRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 7d. Grant CARE_RECORD_PROCESSING and EMERGENCY_CONTACT_DISCLOSURE -> clinical & emergency updates succeed (200)
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        isGranted: true,
        consentVersion: '1.0',
      },
    });
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.EMERGENCY_CONTACT_DISCLOSURE,
        isGranted: true,
        consentVersion: '1.0',
      },
    });

    const grantedUpdateRes = await sendRequest(baseUrl, 'PATCH', '/api/v1/patient/profile', {
      token: patient.token,
      body: {
        bloodGroup: 'B+',
        allergies: [{ allergen: 'Sulfa', severity: 'SEVERE', reaction: 'Rash' }],
        importantMedicalInfo: {
          conditions: ['Type 2 Diabetes'],
          surgeries: [],
          implants: [],
          alerts: [],
        },
        emergencyContacts: [
          {
            name: 'Suresh Meena',
            relationship: 'Spouse',
            mobile: '9812345678',
            priority: 1,
            isActive: true,
          },
        ],
      },
    });
    assert.equal(grantedUpdateRes.status, 200);
    assert.equal(grantedUpdateRes.body.data.bloodGroupDisplay, 'B+');
    assert.equal(grantedUpdateRes.body.data.allergies[0].allergen, 'Sulfa');
    assert.equal(grantedUpdateRes.body.data.emergencyContacts[0].name, 'Suresh Meena');

    // 7e. Revoke CARE_RECORD_PROCESSING -> subsequent clinical field update fails with 403
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        isGranted: false,
        consentVersion: '1.0',
      },
    });
    const revokedClinicalRes = await sendRequest(baseUrl, 'PATCH', '/api/v1/patient/profile', {
      token: patient.token,
      body: {
        importantMedicalInfo: {
          conditions: ['Updated Condition After Revocation'],
        },
      },
    });
    assert.equal(revokedClinicalRes.status, 403);
  });

  it('8. Phase 1C SG-03: Marketplace Booking Reschedule Enforces Active MARKETPLACE_SERVICE_DELIVERY Consent (403 Missing, 403 Revoked, 200 Granted)', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Anil Kumar');
    const doctor = await seedActor(UserRole.DOCTOR, 'Dr. Verma');
    const opsAdmin = await seedActor(UserRole.OPERATIONS_ADMIN, 'Ops Admin');
    const ownerAdmin = await seedActor(UserRole.SUPER_ADMIN, 'NityaAyu Owner');

    // Grant initial marketplace consent so booking creation succeeds
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
      },
    });

    // Register & verify partner profile, service, and two slots
    const regProfile = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/profile', {
      token: doctor.token,
      body: {
        displayName: 'Dr. Verma Clinic',
        legalBusinessName: 'Dr. Verma Healthcare LLP',
        registrationNumber: 'NMC-SG03-9988',
        licenseAuthority: 'National Medical Commission',
        licenseExpiryDate: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
        qualificationSummary: 'MBBS, MD',
        yearsOfExperience: 10,
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        serviceRadiusKm: 15,
        clinicAddress: 'Main Road, Todabhim',
        submitForVerification: true,
      },
    });
    assert.equal(regProfile.status, 201);
    const partnerProfileId = regProfile.body.data.id as string;

    await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${partnerProfileId}/verify`,
      {
        token: ownerAdmin.token,
        body: {
          verificationStatus: 'VERIFIED_APPROVED',
          isPubliclyListed: true,
        },
      }
    );

    const svcRes = await sendRequest(baseUrl, 'POST', '/api/v1/partner/marketplace/services', {
      token: doctor.token,
      body: {
        serviceCode: 'CONSULT_SG03',
        title: 'Home Consultation',
        titleHindi: 'गृह परामर्श',
        description: 'Home physician consultation',
        deliveryMode: 'HOME_VISIT',
        basePricePaise: 50_000,
        homeVisitFeePaise: 10_000,
        durationMinutes: 60,
      },
    });
    assert.equal(svcRes.status, 201);
    const serviceId = svcRes.body.data.id as string;

    await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/services/${serviceId}/approve`,
      {
        token: opsAdmin.token,
        body: { approvalStatus: 'APPROVED' },
      }
    );

    const slot1Start = new Date(Date.now() + 48 * 3600 * 1000);
    const slot1End = new Date(slot1Start.getTime() + 60 * 60 * 1000);
    const slot2Start = new Date(Date.now() + 72 * 3600 * 1000);
    const slot2End = new Date(slot2Start.getTime() + 60 * 60 * 1000);

    const slot1Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: doctor.token,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: slot1Start.toISOString(),
          slotEndTime: slot1End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    const slot2Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: doctor.token,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: slot2Start.toISOString(),
          slotEndTime: slot2End.toISOString(),
          maxConcurrentCapacity: 1,
        },
      }
    );
    assert.equal(slot1Res.status, 201);
    assert.equal(slot2Res.status, 201);
    const slot1Id = slot1Res.body.data.id as string;
    const slot2Id = slot2Res.body.data.id as string;

    const createBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patient.token,
        body: {
          idempotencyKey: 'idem-sg03-create-0001',
          partnerProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot1Id,
          patientAddress: 'Ward 4, Todabhim, Rajasthan 321611',
        },
      }
    );
    assert.equal(createBookingRes.status, 201);
    const bookingId = createBookingRes.body.data.id as string;

    // 8a. Revoke MARKETPLACE_SERVICE_DELIVERY consent -> rescheduling is blocked with 403
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: false,
        consentVersion: '1.0',
      },
    });

    const revokedRescheduleRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/reschedule`,
      {
        token: patient.token,
        body: {
          rescheduleIdempotencyKey: 'idem-sg03-resched-revoked',
          newAvailabilitySlotId: slot2Id,
          reason: 'Attempting reschedule after revoking marketplace consent',
        },
      }
    );
    assert.equal(revokedRescheduleRes.status, 403);
    assert.equal(revokedRescheduleRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    // 8b. Re-grant MARKETPLACE_SERVICE_DELIVERY consent -> rescheduling succeeds with 200
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
      },
    });

    const grantedRescheduleRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${bookingId}/reschedule`,
      {
        token: patient.token,
        body: {
          rescheduleIdempotencyKey: 'idem-sg03-resched-granted',
          newAvailabilitySlotId: slot2Id,
          reason: 'Valid reschedule with active marketplace consent',
        },
      }
    );
    assert.equal(grantedRescheduleRes.status, 200);
    assert.equal(grantedRescheduleRes.body.data.booking.availabilitySlotId, slot2Id);
  });

  it('9. Phase 1C SG-04 & SG-05: Duplicate Open Request Prevention (409), Patient Isolation, Unbounded Admin Lookup, Complete PII/PHI Anonymization, Pseudonymized Mobile, and Session Invalidation', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Laxmi Narayan');
    const otherPatient = await seedActor(UserRole.PATIENT, 'Other Patient');
    const opsAdmin = await seedActor(UserRole.OPERATIONS_ADMIN, 'Ops Admin');

    // Populate all PII/PHI fields on Patient (including dateOfBirth, gender, bloodGroup, profilePhotoUrl, city, state, pincode)
    await prisma.patient.update({
      where: { userId: patient.userId },
      data: {
        firstName: 'Laxmi',
        middleName: 'Prasad',
        lastName: 'Narayan',
        dateOfBirth: new Date('1980-05-15T00:00:00.000Z'),
        gender: 'MALE',
        bloodGroup: 'A_POSITIVE',
        profilePhotoUrl: 'https://cdn.nityaayu.example/profiles/laxmi.jpg',
        addressLine1: '108 Temple Road',
        addressLine2: 'Near Post Office',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        allergiesJson: JSON.stringify([{ allergen: 'Pollen', severity: 'MILD' }]),
        emergencyContactsJson: JSON.stringify([
          { name: 'Kishan', relationship: 'Son', mobile: '9876501234', isActive: true },
        ]),
        importantMedicalInfoJson: JSON.stringify({
          conditions: ['Asthma'],
          classification: 'PATIENT_REPORTED',
        }),
        profileCompletionPercentage: 100,
      },
    });

    // Grant a consent and create a completed booking to verify consent revocation & completed booking retention
    await sendRequest(baseUrl, 'PUT', '/api/v1/patient/consents', {
      token: patient.token,
      body: {
        purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
      },
    });

    const completedBooking = await prisma.homeCareBooking.create({
      data: {
        bookingReference: 'HC-SG04-COMP-01',
        patientUserId: patient.userId,
        serviceType: HomeCareServiceType.STAFF_NURSE,
        shiftType: HomeCareShiftType.MORNING,
        serviceDate: '2026-09-10',
        startDateTime: new Date('2026-09-10T08:00:00.000Z'),
        endDateTime: new Date('2026-09-10T14:00:00.000Z'),
        addressLine: '108 Temple Road',
        landmark: null,
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        patientNotes: 'Completed visit note',
        careRequirements: 'Vitals check',
        status: HomeCareBookingStatus.COMPLETED,
        cancellationReason: null,
        cancelledAt: null,
      },
    });

    // 9a. Submit two concurrent PERMANENT_DELETION requests -> exactly one 201 and one 409 CONFLICT
    const [req1, req2] = await Promise.all([
      sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/account-requests', {
        token: patient.token,
        body: {
          requestType: 'PERMANENT_DELETION',
          reason: 'Concurrent permanent deletion request 1',
          confirmUnderstandConsequences: true,
        },
      }),
      sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/account-requests', {
        token: patient.token,
        body: {
          requestType: 'PERMANENT_DELETION',
          reason: 'Concurrent permanent deletion request 2',
          confirmUnderstandConsequences: true,
        },
      }),
    ]);
    const statuses = [req1.status, req2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const createdReq = req1.status === 201 ? req1.body.data : req2.body.data;
    const referenceId = createdReq.referenceId as string;
    const encryptedAccountRequest = await prisma.privacyRequestRecord.findUnique({ where: { referenceId } });
    assert.ok(encryptedAccountRequest);
    assert.match(encryptedAccountRequest!.payloadEncrypted, /^p1:/);
    assert.ok(!encryptedAccountRequest!.payloadEncrypted.includes('Requesting permanent erasure'));
    const accountAudit = await prisma.auditLog.findMany({
      where: { resourceType: 'PrivacyRequestRecord', resourceId: referenceId },
    });
    assert.ok(accountAudit.length >= 1);
    for (const entry of accountAudit) assert.ok(!entry.detailsJson?.includes('Requesting permanent erasure'));

    // Sequential duplicate open request also fails with 409 CONFLICT
    const dupSeqRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/account-requests',
      {
        token: patient.token,
        body: {
          requestType: 'TEMPORARY_DEACTIVATION',
          reason: 'Attempting another open request while one is pending review',
          confirmUnderstandConsequences: true,
        },
      }
    );
    assert.equal(dupSeqRes.status, 409);

    // 9b. Seed 215 account lifecycle audit records for otherPatient to exceed old take: 100 / take: 200 limits
    for (let i = 0; i < 215; i += 1) {
      await auditService.record({
        actorId: otherPatient.userId,
        action: AuditAction.ADMIN_USER_STATUS_CHANGED,
        resourceType: 'PatientAccountLifecycleRequest',
        resourceId: `ACR-DEACT-OTHER${String(i).padStart(4, '0')}`,
        details: {
          referenceId: `ACR-DEACT-OTHER${String(i).padStart(4, '0')}`,
          requestId: `req-other-${i}`,
          patientUserId: otherPatient.userId,
          patientId: 'PAT-OTHER',
          requestType: 'TEMPORARY_DEACTIVATION',
          status: 'SUBMITTED_PENDING_REVIEW',
          reason: 'Bulk other patient request',
        },
      });
    }

    // Patient's own list endpoint still returns their request isolated from otherPatient's 215 records
    const patientListRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/privacy/account-requests',
      { token: patient.token }
    );
    assert.equal(patientListRes.status, 200);
    assert.equal(patientListRes.body.data.items.length, 1);
    assert.equal(patientListRes.body.data.items[0].referenceId, referenceId);

    // 9c. Admin can locate and approve the patient's request even after >200 newer records were written
    const approveRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/privacy/account-requests/${referenceId}/review`,
      {
        token: opsAdmin.token,
        body: {
          decision: 'APPROVE',
          reviewNotes: 'Approved permanent deletion and full DPDP anonymization',
        },
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.status, 'APPROVED_ANONYMIZED_WITH_RETENTION');

    // 9d. Verify all required Patient PII/PHI fields are null
    const anonymizedPatient = await prisma.patient.findUnique({
      where: { userId: patient.userId },
    });
    assert.ok(anonymizedPatient);
    assert.equal(anonymizedPatient!.firstName, null);
    assert.equal(anonymizedPatient!.middleName, null);
    assert.equal(anonymizedPatient!.lastName, null);
    assert.equal(anonymizedPatient!.dateOfBirth, null);
    assert.equal(anonymizedPatient!.gender, null);
    assert.equal(anonymizedPatient!.bloodGroup, null);
    assert.equal(anonymizedPatient!.profilePhotoUrl, null);
    assert.equal(anonymizedPatient!.addressLine1, null);
    assert.equal(anonymizedPatient!.addressLine2, null);
    assert.equal(anonymizedPatient!.city, null);
    assert.equal(anonymizedPatient!.state, null);
    assert.equal(anonymizedPatient!.pincode, null);
    assert.equal(anonymizedPatient!.emergencyContactsJson, null);
    assert.equal(anonymizedPatient!.allergiesJson, null);
    assert.equal(anonymizedPatient!.importantMedicalInfoJson, null);
    assert.equal(anonymizedPatient!.profileCompletionPercentage, 0);

    // 9e. Verify User.mobile is pseudonymized, fullName is null, isActive is false, and active consents are revoked
    const anonymizedUser = await prisma.user.findUnique({
      where: { id: patient.userId },
    });
    assert.ok(anonymizedUser);
    assert.equal(anonymizedUser!.isActive, false);
    assert.equal(anonymizedUser!.fullName, null);
    assert.notEqual(anonymizedUser!.mobile, patient.mobile);
    assert.match(anonymizedUser!.mobile, /^DELETED_[A-Z0-9]{12}_[A-F0-9]{16}$/);

    const activeConsents = await prisma.patientConsent.findMany({
      where: { patientUserId: patient.userId, isGranted: true },
    });
    assert.equal(activeConsents.length, 0);

    // 9f. Completed booking record remains intact for statutory retention
    const retainedBooking = await prisma.homeCareBooking.findUnique({
      where: { id: completedBooking.id },
    });
    assert.ok(retainedBooking);
    assert.equal(retainedBooking!.status, HomeCareBookingStatus.COMPLETED);

    // 9g. Patient session is invalidated (subsequent authenticated calls return 401)
    const postDeletionProfileRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/profile',
      { token: patient.token }
    );
    assert.equal(postDeletionProfileRes.status, 401);
  });
  it('5e. Admin privacy dashboard lists data-rights requests and supports audited grievance review with finance firewall', async () => {
    const patient = await seedActor(UserRole.PATIENT, 'Meena Devi');
    const opsAdmin = await seedActor(UserRole.OPERATIONS_ADMIN, 'Privacy Operations');
    const financeAdmin = await seedActor(UserRole.FINANCE_ADMIN, 'Finance Only');
    const grievance = await sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/grievances', {
      token: patient.token,
      body: {
        category: 'CONSENT_AND_DATA_SHARING',
        subject: 'Please review data access',
        description: 'I need confirmation about access to my personal health information.',
      },
    });
    assert.equal(grievance.status, 201);
    const referenceId = grievance.body.data.referenceId as string;
    const encryptedGrievance = await prisma.privacyRequestRecord.findUnique({ where: { referenceId } });
    assert.ok(encryptedGrievance);
    assert.match(encryptedGrievance!.payloadEncrypted, /^p1:/);
    assert.ok(!encryptedGrievance!.payloadEncrypted.includes('Please review data access'));
    const decryptedGrievance = JSON.parse(decryptPrivacyPayload(encryptedGrievance!.payloadEncrypted));
    assert.equal(decryptedGrievance.subject, 'Please review data access');
    assert.throws(() => decryptPrivacyPayload(encryptedGrievance!.payloadEncrypted + '00'));
    const grievanceAudit = await prisma.auditLog.findMany({
      where: { resourceType: 'PrivacyRequestRecord', resourceId: referenceId },
    });
    assert.ok(grievanceAudit.length >= 1);
    for (const entry of grievanceAudit) {
      assert.ok(!entry.detailsJson?.includes('Please review data access'));
      assert.ok(!entry.detailsJson?.includes('personal health information'));
    }
    const dataRights = await sendRequest(baseUrl, 'POST', '/api/v1/patient/privacy/data-rights-requests', {
      token: patient.token,
      body: {
        requestType: 'DATA_PORTABILITY_COPY',
        targetFields: ['profile', 'consents'],
        details: 'Please provide a copy of my personal data.',
      },
    });
    assert.equal(dataRights.status, 201);
    const encryptedDataRights = await prisma.privacyRequestRecord.findUnique({
      where: { referenceId: dataRights.body.data.referenceId },
    });
    assert.ok(encryptedDataRights);
    assert.match(encryptedDataRights!.payloadEncrypted, /^p1:/);
    assert.ok(!encryptedDataRights!.payloadEncrypted.includes('Please provide a copy'));
    const legacyPrivacyAudit = await auditService.record({
      actorId: patient.userId,
      action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: 'PrivacyGrievanceTicket',
      resourceId: 'GRV-LEGACY-PII',
      details: {
        referenceId: 'GRV-LEGACY-PII',
        subject: 'Legacy private subject',
        description: 'Legacy sensitive description',
        preferredContactMobile: '9876543210',
      },
    });
    assert.ok(legacyPrivacyAudit.details?.subject);
    const legacyAuditResponse = await sendRequest(
      baseUrl, 'GET', '/api/v1/admin/audit-logs?resourceType=PrivacyGrievanceTicket',
      { token: opsAdmin.token }
    );
    assert.equal(legacyAuditResponse.status, 200);
    const legacyAuditItem = legacyAuditResponse.body.data.items.find(
      (item: any) => item.resourceId === 'GRV-LEGACY-PII'
    );
    assert.ok(legacyAuditItem);
    assert.equal(legacyAuditItem.details, null);

    // Generic Admin Audit API must recursively redact nested array payloads too.
    await prisma.auditLog.create({
      data: {
        actorId: patient.userId,
        action: AuditAction.PATIENT_PROFILE_UPDATED,
        resourceType: 'AuditArrayVerification',
        resourceId: 'audit-array-check-1',
        detailsJson: JSON.stringify({
          safe: 'visible',
          events: [
            { label: 'event', password: 'legacy-array-password', nested: [{ patientAddress: 'legacy-array-address', safe: true }] },
            [{ clinicalNotes: 'legacy-array-clinical', safe: 'nested-array-value' }],
          ],
        }),
      },
    });
    const arrayAuditResponse = await sendRequest(
      baseUrl, 'GET', '/api/v1/admin/audit-logs?resourceType=AuditArrayVerification',
      { token: opsAdmin.token }
    );
    assert.equal(arrayAuditResponse.status, 200);
    const arrayAuditItem = arrayAuditResponse.body.data.items.find(
      (item: any) => item.resourceId === 'audit-array-check-1'
    );
    assert.deepEqual(arrayAuditItem.details, {
      safe: 'visible',
      events: [
        { label: 'event', nested: [{ safe: true }] },
        [{ safe: 'nested-array-value' }],
      ],
    });

    const overview = await sendRequest(baseUrl, 'GET', '/api/v1/admin/privacy/overview', { token: opsAdmin.token });
    assert.equal(overview.status, 200);
    assert.ok(overview.body.data.grievances.some((item: any) => item.referenceId === referenceId));
    assert.ok(overview.body.data.dataRightsRequests.some((item: any) => item.referenceId === dataRights.body.data.referenceId));
    const financeOverview = await sendRequest(baseUrl, 'GET', '/api/v1/admin/privacy/overview', { token: financeAdmin.token });
    assert.equal(financeOverview.status, 403);
    const financeReview = await sendRequest(baseUrl, 'POST', `/api/v1/admin/privacy/grievances/${referenceId}/review`, {
      token: financeAdmin.token,
      body: { status: 'RESOLVED', resolutionNotes: 'Finance role must not access patient privacy records' },
    });
    assert.equal(financeReview.status, 403);
    const markInReview = await sendRequest(baseUrl, 'POST', `/api/v1/admin/privacy/grievances/${referenceId}/review`, {
      token: opsAdmin.token,
      body: { status: 'IN_REVIEW', resolutionNotes: 'Assigned to privacy operations for review' },
    });
    assert.equal(markInReview.status, 200);
    assert.equal(markInReview.body.data.status, 'IN_REVIEW');
    assert.equal(markInReview.body.data.revision, 2);
    const resolve = await sendRequest(baseUrl, 'POST', `/api/v1/admin/privacy/grievances/${referenceId}/review`, {
      token: opsAdmin.token,
      body: { status: 'RESOLVED', resolutionNotes: 'Reviewed and responded to the patient request' },
    });
    assert.equal(resolve.status, 200);
    assert.equal(resolve.body.data.status, 'RESOLVED');
    assert.equal(resolve.body.data.revision, 3);

    const resolvedOverview = await sendRequest(baseUrl, 'GET', '/api/v1/admin/privacy/overview', {
      token: opsAdmin.token,
    });
    const latestGrievance = resolvedOverview.body.data.grievances.find(
      (item: any) => item.referenceId === referenceId
    );
    assert.equal(latestGrievance.status, 'RESOLVED');
    assert.equal(latestGrievance.revision, 3);
    const reopened = await sendRequest(baseUrl, 'POST', `/api/v1/admin/privacy/grievances/${referenceId}/review`, {
      token: opsAdmin.token,
      body: { status: 'IN_REVIEW', resolutionNotes: 'Attempt to reopen a resolved grievance' },
    });
    assert.equal(reopened.status, 409);
  });

});

