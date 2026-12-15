import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, beforeEach, describe, it } from 'node:test';
import {
  ConsentPurpose,
  PartnerCategory,
  PartnerVerificationStatus,
} from '@prisma/client';
import { AppError } from '../src/common/errors/app-error.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { clinicalPrescriptionsService } from '../src/modules/clinical-prescriptions/clinical-prescriptions.service.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

const validContent = {
  investigations: [{ name: 'CBC', code: 'CBC' }],
  medicines: [{
    name: 'Example medicine',
    strength: '500 mg',
    dosageForm: 'tablet',
    dose: '1 tablet',
    route: 'oral',
    frequency: 'twice daily',
    duration: '5 days',
  }],
  injectables: [{
    name: 'Example injection',
    strength: '1 g',
    dose: '1 g',
    route: 'intravenous',
    frequency: 'once',
    duration: 'single dose',
    administrationBy: 'QUALIFIED_HEALTHCARE_PROFESSIONAL',
  }],
  followUp: {
    required: true,
    reason: 'Clinical reassessment requested',
    facilityName: 'Doctor clinic',
  },
  advice: 'Follow the clinician-approved instructions.',
};

describe('Clinical encounter and prescription lifecycle', () => {
  beforeEach(() => {
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.reset();
  });

  after(() => {
    injectTestDatabaseAdapter(null);
  });

  async function seedActors(withConsent = true) {
    const doctorId = crypto.randomUUID();
    const patientUserId = crypto.randomUUID();
    testPrismaAdapter.seedTestUser({
      id: doctorId, mobile: '9000000201', role: UserRole.DOCTOR,
    });
    testPrismaAdapter.seedTestUser({
      id: patientUserId, mobile: '9000000202', role: UserRole.PATIENT,
    });

    const patient = await prisma.patient.create({
      data: {
        id: crypto.randomUUID(),
        patientId: 'NA-P-ABCDEFGH',
        userId: patientUserId,
        fullName: 'Test Patient',
      },
    });
    await prisma.partnerProfile.create({
      data: {
        id: crypto.randomUUID(),
        userId: doctorId,
        partnerCategory: PartnerCategory.DOCTOR,
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        displayName: 'Verified Test Doctor',
      },
    });
    if (withConsent) {
      await prisma.patientConsent.create!({
        data: {
          patientUserId,
          patientProfileId: patient.id,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
          isGranted: true,
          consentVersion: '1.0',
          grantedAt: new Date(),
          revokedAt: null,
        },
      });
    }
    return { doctorId, patientUserId, patient };
  }

  it('allows a verified doctor to look up only a patient with active clinical consultation consent', async () => {
    const actors = await seedActors(true);
    const match = await clinicalPrescriptionsService.lookupPatientForConsultation(
      actors.doctorId,
      UserRole.DOCTOR,
      actors.patient.patientId
    );
    assert.equal(match.patientId, actors.patient.id);
    assert.equal(match.patientCode, actors.patient.patientId);
    assert.equal(match.consentActive, true);

    await prisma.patientConsent.upsert!({
      where: {
        patientUserId_purpose: {
          patientUserId: actors.patientUserId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
      create: {
        patientUserId: actors.patientUserId,
        purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        isGranted: false,
        consentVersion: '1.0',
        revokedAt: new Date(),
      },
      update: { isGranted: false, revokedAt: new Date() },
    });
    await assert.rejects(
      clinicalPrescriptionsService.lookupPatientForConsultation(
        actors.doctorId,
        UserRole.DOCTOR,
        actors.patient.patientId
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 404
    );
  });

  it('requires patient consultation consent before an encounter can start', async () => {
    const actors = await seedActors(false);
    await assert.rejects(
      clinicalPrescriptionsService.createEncounter(
        actors.doctorId,
        UserRole.DOCTOR,
        { patientId: actors.patient.id, mode: 'VIDEO' }
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
  });

  it('allows a doctor to recover their own in-progress encounters after leaving the page', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'AUDIO' }
    );
    const active = await clinicalPrescriptionsService.listActiveEncounters(
      actors.doctorId,
      UserRole.DOCTOR
    );
    assert.equal(active.totalCount, 1);
    assert.equal(active.items[0].id, encounter.id);
    assert.equal(active.items[0].patientDisplayName, actors.patient.fullName);
    assert.equal(active.items[0].patientCode, actors.patient.patientId);

    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const afterCompletion = await clinicalPrescriptionsService.listActiveEncounters(
      actors.doctorId,
      UserRole.DOCTOR
    );
    assert.equal(afterCompletion.totalCount, 1);
    assert.equal(afterCompletion.items[0].status, 'COMPLETED');

    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );
    assert.equal(draft.status, 'DRAFT');
    const afterDraft = await clinicalPrescriptionsService.listActiveEncounters(
      actors.doctorId,
      UserRole.DOCTOR
    );
    assert.equal(afterDraft.totalCount, 0);
  });

  it('does not let a later re-grant reactivate an encounter created under revoked consent', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'IN_CLINIC' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );

    const consent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: actors.patientUserId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
    });
    assert.ok(consent?.grantedAt);
    const consentKey = {
      patientUserId_purpose: {
        patientUserId: actors.patientUserId,
        purpose: ConsentPurpose.CLINICAL_CONSULTATION,
      },
    };
    await prisma.patientConsent.upsert!({
      where: consentKey,
      create: {
        patientUserId: actors.patientUserId,
        purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        isGranted: false,
        consentVersion: '1.0',
        revokedAt: new Date(),
        grantedAt: null,
      },
      update: { isGranted: false, revokedAt: new Date(), grantedAt: null },
    });
    await prisma.patientConsent.upsert!({
      where: consentKey,
      create: {
        patientUserId: actors.patientUserId,
        purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        isGranted: true,
        consentVersion: '1.0',
        revokedAt: null,
        grantedAt: new Date(Date.now() + 1000),
      },
      update: { isGranted: true, revokedAt: null, grantedAt: new Date(Date.now() + 1000) },
    });

    await assert.rejects(
      clinicalPrescriptionsService.confirmPrescription(
        actors.doctorId,
        UserRole.DOCTOR,
        draft.id
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
  });

  it('creates a draft after encounter completion and issues it only on doctor confirmation', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'VIDEO' }
    );
    assert.equal(encounter.status, 'IN_PROGRESS');

    const completed = await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    assert.equal(completed.status, 'COMPLETED');

    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );
    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.patientNotificationSent, false);

    const doctorWorklist = await clinicalPrescriptionsService.listDoctorPrescriptions(
      actors.doctorId,
      UserRole.DOCTOR
    );
    assert.equal(doctorWorklist.items[0].patientDisplayName, actors.patient.fullName);
    assert.equal(doctorWorklist.items[0].patientCode, actors.patient.patientId);

    const confirmed = await clinicalPrescriptionsService.confirmPrescription(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id
    );
    assert.equal(confirmed.status, 'ISSUED');
    assert.equal(confirmed.patientNotificationCreated, true);

    const patientPrescriptions = await clinicalPrescriptionsService.listPatientPrescriptions(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(patientPrescriptions.items.length, 1);
    assert.equal(patientPrescriptions.items[0].isLatestIssuedVersion, true);

    const notifications = await clinicalPrescriptionsService.listPatientNotifications(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(notifications.items.length, 1);
    assert.equal(notifications.unreadCount, 1);

    const repeatedConfirmation = await clinicalPrescriptionsService.confirmPrescription(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id
    );
    assert.equal(repeatedConfirmation.alreadyConfirmed, true);

    const outbox = await prisma.clinicalNotificationOutbox.findMany({
      where: { idempotencyKey: `clinical-prescription:${confirmed.version.id}:push` },
    });
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].status, 'PENDING');
  });

  it('returns the existing unissued draft when a create request is retried', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'VIDEO' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const first = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );
    const retry = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: { ...validContent, advice: 'Retry payload must not overwrite the saved draft.' } }
    );
    assert.equal(retry.id, first.id);
    assert.equal(retry.version.id, first.version.id);
    assert.equal(retry.currentVersion, 1);
    assert.equal(retry.version.content.advice, validContent.advice);
  });

  it('updates an unissued draft in place instead of creating a new version on every save', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'IN_CLINIC' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );
    const edited = await clinicalPrescriptionsService.editDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id,
      { content: { ...validContent, advice: 'Saved once.' } }
    );
    const editedAgain = await clinicalPrescriptionsService.editDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id,
      { content: { ...validContent, advice: 'Saved twice.' } }
    );
    assert.equal(edited.currentVersion, 1);
    assert.equal(editedAgain.currentVersion, 1);
    assert.equal(edited.version.id, draft.version.id);
    assert.equal(editedAgain.version.id, draft.version.id);
    assert.equal(editedAgain.version.content.advice, 'Saved twice.');
  });

  it('preserves the issued version and exposes only doctor-confirmed amendments to the patient', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'IN_CLINIC' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );

    const beforeIssue = await clinicalPrescriptionsService.listPatientPrescriptions(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(beforeIssue.items.length, 0);

    const firstIssue = await clinicalPrescriptionsService.confirmPrescription(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id
    );
    const revisedContent = {
      ...validContent,
      advice: 'Updated clinician-approved advice.',
    };
    const amendment = await clinicalPrescriptionsService.editDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id,
      {
        content: revisedContent,
        amendmentReason: 'Correction after reviewing the consultation notes.',
      }
    );
    assert.equal(amendment.status, 'DRAFT');
    assert.equal(amendment.currentVersion, 2);

    const amendedAgain = await clinicalPrescriptionsService.editDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id,
      {
        content: { ...revisedContent, advice: 'Final amendment text.' },
        amendmentReason: 'Minor wording correction after review.',
      }
    );
    assert.equal(amendedAgain.currentVersion, 2);
    assert.equal(amendedAgain.version.id, amendment.version.id);

    await assert.rejects(
      clinicalPrescriptionsService.editDraft(
        actors.doctorId,
        UserRole.DOCTOR,
        draft.id,
        { content: { ...revisedContent, advice: 'Another unreasoned change.' } }
      ),
      (error: unknown) => error instanceof AppError &&
        error.statusCode === 422 &&
        String(error.message).includes('amendment reason')
    );

    const whileAmendmentPending = await clinicalPrescriptionsService.listPatientPrescriptions(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(whileAmendmentPending.items.length, 1);
    assert.equal(whileAmendmentPending.items[0].version.id, firstIssue.version.id);
    assert.equal(whileAmendmentPending.items[0].isLatestIssuedVersion, false);

    const secondIssue = await clinicalPrescriptionsService.confirmPrescription(
      actors.doctorId,
      UserRole.DOCTOR,
      draft.id
    );
    assert.equal(secondIssue.status, 'ISSUED');
    assert.equal(secondIssue.currentVersion, 2);

    const patientHistory = await clinicalPrescriptionsService.listPatientPrescriptions(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(patientHistory.items.length, 2);
    const latest = patientHistory.items.find((item) => item.version.version === 2);
    const previous = patientHistory.items.find((item) => item.version.version === 1);
    assert.ok(latest);
    assert.ok(previous);
    assert.equal(latest!.status, 'ISSUED');
    assert.equal(latest!.isLatestIssuedVersion, true);
    assert.equal((latest!.version.content as { advice: string }).advice, 'Final amendment text.');
    assert.equal(previous!.status, 'SUPERSEDED');
    assert.equal(previous!.isLatestIssuedVersion, false);
  });

  it('blocks confirmation and notification if patient consent is revoked after draft creation', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'VIDEO' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );

    await prisma.patientConsent.upsert!({
      where: {
        patientUserId_purpose: {
          patientUserId: actors.patientUserId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
      create: {
        patientUserId: actors.patientUserId,
        purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        isGranted: false,
        consentVersion: '1.0',
        revokedAt: new Date(),
      },
      update: { isGranted: false, revokedAt: new Date() },
    });

    await assert.rejects(
      clinicalPrescriptionsService.confirmPrescription(
        actors.doctorId,
        UserRole.DOCTOR,
        draft.id
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
    const notifications = await prisma.clinicalPrescriptionNotification.findMany({
      where: { patientUserId: actors.patientUserId },
    });
    const outbox = await prisma.clinicalNotificationOutbox.findMany();
    assert.equal(notifications.length, 0);
    assert.equal(outbox.length, 0);
  });

  it('does not let a different doctor complete another doctor\'s encounter', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'IN_CLINIC' }
    );
    const otherDoctorId = crypto.randomUUID();
    testPrismaAdapter.seedTestUser({
      id: otherDoctorId, mobile: '9000000203', role: UserRole.DOCTOR,
    });
    await assert.rejects(
      clinicalPrescriptionsService.completeEncounter(
        otherDoctorId,
        UserRole.DOCTOR,
        encounter.id
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
  });

  it('blocks editing and issuing when the assigned doctor loses verified approval', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'IN_CLINIC' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );

    const profile = await prisma.partnerProfile.findUnique({ where: { userId: actors.doctorId } });
    assert.ok(profile);
    await prisma.partnerProfile.update({
      where: { id: profile!.id },
      data: { verificationStatus: PartnerVerificationStatus.CHANGES_REQUESTED },
    });

    await assert.rejects(
      clinicalPrescriptionsService.listActiveEncounters(
        actors.doctorId,
        UserRole.DOCTOR
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
    await assert.rejects(
      clinicalPrescriptionsService.editDraft(
        actors.doctorId,
        UserRole.DOCTOR,
        draft.id,
        { content: validContent }
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
    await assert.rejects(
      clinicalPrescriptionsService.confirmPrescription(
        actors.doctorId,
        UserRole.DOCTOR,
        draft.id
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );

    const patientView = await clinicalPrescriptionsService.listPatientPrescriptions(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(patientView.items.length, 0);
  });

  it('prevents a different doctor from editing or confirming an assigned doctor\'s prescription', async () => {
    const actors = await seedActors(true);
    const encounter = await clinicalPrescriptionsService.createEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      { patientId: actors.patient.id, mode: 'VIDEO' }
    );
    await clinicalPrescriptionsService.completeEncounter(
      actors.doctorId,
      UserRole.DOCTOR,
      encounter.id
    );
    const draft = await clinicalPrescriptionsService.createDraft(
      actors.doctorId,
      UserRole.DOCTOR,
      { encounterId: encounter.id, content: validContent }
    );

    const otherDoctorId = crypto.randomUUID();
    testPrismaAdapter.seedTestUser({
      id: otherDoctorId, mobile: '9000000204', role: UserRole.DOCTOR,
    });

    await assert.rejects(
      clinicalPrescriptionsService.editDraft(
        otherDoctorId,
        UserRole.DOCTOR,
        draft.id,
        { content: validContent }
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );
    await assert.rejects(
      clinicalPrescriptionsService.confirmPrescription(
        otherDoctorId,
        UserRole.DOCTOR,
        draft.id
      ),
      (error: unknown) => error instanceof AppError && error.statusCode === 403
    );

    const patientView = await clinicalPrescriptionsService.listPatientPrescriptions(
      actors.patientUserId,
      UserRole.PATIENT
    );
    assert.equal(patientView.items.length, 0);
  });
});
