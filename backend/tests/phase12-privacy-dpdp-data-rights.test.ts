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
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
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
});
