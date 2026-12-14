import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { beforeEach, describe, it } from 'node:test';
import {
  ConsentPurpose,
  ConsultationEncounterMode,
  ConsultationEncounterStatus,
  PartnerCategory,
  PartnerVerificationStatus,
} from '@prisma/client';
import { UserRole } from '../src/common/types/roles.enum.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { videoConsultationsService } from '../src/modules/video-consultations/video-consultations.service.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

describe('Video consultation participant-token service guards', () => {
  let doctorUserId: string;
  let patientUserId: string;
  let otherPatientUserId: string;
  let patientProfileId: string;
  let encounterId: string;
  let consentId: string;
  let consentGrantedAt: Date;

  beforeEach(async () => {
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.reset();
    doctorUserId = crypto.randomUUID();
    patientUserId = crypto.randomUUID();
    otherPatientUserId = crypto.randomUUID();
    patientProfileId = crypto.randomUUID();
    encounterId = crypto.randomUUID();
    consentId = crypto.randomUUID();
    consentGrantedAt = new Date('2026-12-14T10:00:00.000Z');

    testPrismaAdapter.seedTestUser({ id: doctorUserId, mobile: '9000000201', role: UserRole.DOCTOR });
    testPrismaAdapter.seedTestUser({ id: patientUserId, mobile: '9000000202', role: UserRole.PATIENT });
    testPrismaAdapter.seedTestUser({ id: otherPatientUserId, mobile: '9000000203', role: UserRole.PATIENT });

    await testPrismaAdapter.patient.create({
      data: { id: patientProfileId, patientId: 'AYU-TEST-VIDEO-001', userId: patientUserId, fullName: 'Video Test Patient' },
    });
    await testPrismaAdapter.patientConsent.create({
      data: {
        id: consentId, patientUserId, patientProfileId,
        purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        isGranted: true, grantedAt: consentGrantedAt, revokedAt: null,
      },
    });
    await testPrismaAdapter.partnerProfile.create({
      data: {
        id: crypto.randomUUID(), userId: doctorUserId,
        partnerCategory: PartnerCategory.DOCTOR, displayName: 'Verified Test Doctor',
        registrationNumberEncrypted: 'test-encrypted-registration',
        licenseNumberHash: crypto.randomUUID(), licenseNumberMasked: 'TEST-001',
        licenseAuthority: 'Test Medical Council',
        licenseExpiryDate: new Date('2030-12-31T00:00:00.000Z'),
        qualificationSummary: 'MBBS', serviceCity: 'Todabhim', servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
      },
    });
    await testPrismaAdapter.consultationEncounter.create({
      data: {
        id: encounterId, patientId: patientProfileId, doctorUserId, consentId,
        consentGrantedAtSnapshot: consentGrantedAt,
        mode: ConsultationEncounterMode.VIDEO,
        status: ConsultationEncounterStatus.IN_PROGRESS,
        videoCallStatus: 'ACCEPTED',
      },
    });
  });

  it('rejects a patient who is not the encounter patient', async () => {
    await assert.rejects(
      videoConsultationsService.createParticipantToken(otherPatientUserId, UserRole.PATIENT, encounterId),
      (error: any) => error?.statusCode === 403,
    );
  });

  it('rejects token issuance after clinical consultation consent is revoked', async () => {
    await testPrismaAdapter.patientConsent.upsert({
      where: { patientUserId_purpose: { patientUserId, purpose: ConsentPurpose.CLINICAL_CONSULTATION } },
      create: {
        patientUserId, patientProfileId, purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        isGranted: false, grantedAt: consentGrantedAt, revokedAt: new Date(),
      },
      update: { isGranted: false, revokedAt: new Date() },
    });
    await testPrismaAdapter.videoConsultationCallLock.create({
      data: { id: crypto.randomUUID(), doctorUserId, encounterId },
    });
    await assert.rejects(
      videoConsultationsService.createParticipantToken(patientUserId, UserRole.PATIENT, encounterId),
      (error: any) => error?.statusCode === 403,
    );
  });

  it('rejects token issuance if the assigned doctor is no longer verified', async () => {
    await testPrismaAdapter.partnerProfile.update({
      where: { userId: doctorUserId },
      data: { verificationStatus: PartnerVerificationStatus.PENDING_ADMIN_REVIEW },
    });
    await testPrismaAdapter.videoConsultationCallLock.create({
      data: { id: crypto.randomUUID(), doctorUserId, encounterId },
    });
    // The doctor-verification guard must be reached before token signing.
    // These dummy values are test-only and never connect to a LiveKit server.
    process.env.LIVEKIT_URL = 'wss://unit-test.livekit.invalid';
    process.env.LIVEKIT_API_KEY = 'unit-test-api-key';
    process.env.LIVEKIT_API_SECRET = 'unit-test-only-secret-not-used-for-signing';
    await assert.rejects(
      videoConsultationsService.createParticipantToken(patientUserId, UserRole.PATIENT, encounterId),
      (error: any) => error?.statusCode === 403,
    );
  });

  it('rejects token issuance when the doctor acceptance lock is missing', async () => {
    await assert.rejects(
      videoConsultationsService.createParticipantToken(patientUserId, UserRole.PATIENT, encounterId),
      (error: any) => error?.statusCode === 409,
    );
  });
});
