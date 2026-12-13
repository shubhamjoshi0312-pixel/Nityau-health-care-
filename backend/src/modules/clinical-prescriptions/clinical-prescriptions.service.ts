import {
  ClinicalPrescriptionStatus,
  ClinicalPrescriptionVersionStatus,
  ConsultationEncounterStatus,
  ConsentPurpose,
  PartnerCategory,
  PartnerVerificationStatus,
} from '@prisma/client';
import { prisma } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { UserRole } from '../../common/types/roles.enum.js';
import {
  createConsultationEncounterSchema,
  createPrescriptionDraftSchema,
  editPrescriptionDraftSchema,
  parsePrescriptionInput,
} from './clinical-prescriptions.schemas.js';

function requireDoctor(role: UserRole): void {
  if (role !== UserRole.DOCTOR) {
    throw AppError.forbidden('Only the assigned doctor can manage this prescription.');
  }
}

function parseContent(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw AppError.internal('Stored prescription content is invalid.');
  }
}

function serializeVersion(version: any) {
  return {
    id: version.id,
    version: version.version,
    status: version.status,
    content: parseContent(version.contentJson),
    createdAt: version.createdAt,
    confirmedAt: version.confirmedAt ?? null,
    amendmentReason: version.amendmentReason ?? null,
  };
}

export class ClinicalPrescriptionsService {
  async lookupPatientForConsultation(doctorUserId: string, role: UserRole, rawPatientCode: string) {
    requireDoctor(role);
    const doctorProfile = await prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } });
    if (
      !doctorProfile ||
      doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
      doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
    ) {
      throw AppError.forbidden('A verified doctor partner profile is required to start a consultation.');
    }
    const patientCode = rawPatientCode.trim().toUpperCase();
    if (!/^NA-P-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(patientCode)) {
      throw AppError.validation('Enter the patient ID in the format NA-P-XXXXXXXX.');
    }
    const patient = await prisma.patient.findUnique({ where: { patientId: patientCode } });
    if (!patient) throw AppError.notFound('Patient not found, or active consultation consent is unavailable.');
    const consent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: patient.userId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
    });
    if (!consent || !consent.isGranted || !consent.grantedAt || consent.revokedAt) {
      throw AppError.notFound('Patient not found, or active consultation consent is unavailable.');
    }
    return {
      patientId: patient.id,
      patientCode: patient.patientId,
      displayName: patient.fullName,
      consentActive: true,
    };
  }

  async listActiveEncounters(doctorUserId: string, role: UserRole) {
    requireDoctor(role);
    const doctorProfile = await prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } });
    if (!doctorProfile || doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
        doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED) {
      throw AppError.forbidden('An actively verified doctor partner profile is required to view recoverable consultations.');
    }
    const encounters = await prisma.consultationEncounter.findMany({
      where: {
        doctorUserId,
        status: { in: [ConsultationEncounterStatus.IN_PROGRESS, ConsultationEncounterStatus.COMPLETED] },
      },
      orderBy: { startedAt: 'desc' },
      take: 50,
    });
    const recoverable = await Promise.all(encounters.map(async (encounter) => {
      const prescription = await prisma.clinicalPrescription.findUnique({
        where: { encounterId: encounter.id },
      });
      return prescription ? null : encounter;
    }));
    const items = await Promise.all(recoverable.filter((item): item is NonNullable<typeof item> => item !== null).map(async (encounter) => {
      const patient = await prisma.patient.findUnique({ where: { id: encounter.patientId } });
      return {
        id: encounter.id,
        patientId: encounter.patientId,
        patientCode: patient?.patientId ?? null,
        patientDisplayName: patient?.fullName ?? 'Patient',
        doctorUserId: encounter.doctorUserId,
        mode: encounter.mode,
        status: encounter.status,
        startedAt: encounter.startedAt,
      };
    }));
    return { items, totalCount: items.length };
  }

  async createEncounter(doctorUserId: string, role: UserRole, rawInput: unknown) {
    requireDoctor(role);
    const input = parsePrescriptionInput(createConsultationEncounterSchema, rawInput);
    const [patient, doctorProfile] = await Promise.all([
      prisma.patient.findUnique({ where: { id: input.patientId } }),
      prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } }),
    ]);
    if (!patient) throw AppError.notFound('Patient profile not found.');
    if (
      !doctorProfile ||
      doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
      doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
    ) {
      throw AppError.forbidden('A verified doctor partner profile is required to start a consultation.');
    }
    const activeConsent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: patient.userId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
    });
    if (!activeConsent || !activeConsent.isGranted || !activeConsent.grantedAt || activeConsent.revokedAt) {
      throw AppError.forbidden('The patient must first grant active clinical consultation consent.');
    }

    const encounter = await prisma.consultationEncounter.create({
      data: {
        patientId: patient.id,
        doctorUserId,
        consentId: activeConsent.id,
        consentGrantedAtSnapshot: activeConsent.grantedAt,
        mode: input.mode,
        status: ConsultationEncounterStatus.IN_PROGRESS,
      },
    });
    return {
      id: encounter.id,
      patientId: encounter.patientId,
      doctorUserId: encounter.doctorUserId,
      mode: encounter.mode,
      status: encounter.status,
      startedAt: encounter.startedAt,
    };
  }

  async completeEncounter(doctorUserId: string, role: UserRole, encounterId: string) {
    requireDoctor(role);
    const doctorProfile = await prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } });
    if (!doctorProfile || doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
        doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED) {
      throw AppError.forbidden('An actively verified doctor partner profile is required to complete a consultation.');
    }
    const encounter = await prisma.consultationEncounter.findUnique({
      where: { id: encounterId },
    });
    if (!encounter) throw AppError.notFound('Consultation encounter not found.');
    if (encounter.doctorUserId !== doctorUserId) {
      throw AppError.forbidden('This consultation is assigned to another doctor.');
    }
    if (encounter.status !== ConsultationEncounterStatus.IN_PROGRESS) {
      throw AppError.conflict('Only an in-progress consultation can be completed.');
    }
    const updated = await prisma.consultationEncounter.update({
      where: { id: encounterId },
      data: {
        status: ConsultationEncounterStatus.COMPLETED,
        endedAt: new Date(),
      },
    });
    return {
      id: updated.id,
      status: updated.status,
      endedAt: updated.endedAt,
      canCreatePrescriptionDraft: true,
    };
  }

  async createDraft(doctorUserId: string, role: UserRole, rawInput: unknown) {
    requireDoctor(role);
    const input = parsePrescriptionInput(createPrescriptionDraftSchema, rawInput);

    const encounter = await prisma.consultationEncounter.findUnique({
      where: { id: input.encounterId },
    });
    if (!encounter) throw AppError.notFound('Consultation encounter not found.');
    if (encounter.doctorUserId !== doctorUserId) {
      throw AppError.forbidden('This consultation is not assigned to the signed-in doctor.');
    }
    if (encounter.status !== ConsultationEncounterStatus.COMPLETED || !encounter.endedAt) {
      throw AppError.conflict('The consultation must be completed before creating a prescription draft.');
    }

    const doctorProfile = await prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } });
    if (!doctorProfile || doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
        doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED) {
      throw AppError.forbidden('An actively verified doctor partner profile is required to create a prescription.');
    }
    const patient = await prisma.patient.findUnique({ where: { id: encounter.patientId } });
    if (!patient) throw AppError.notFound('Consultation patient profile not found.');
    const consent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: patient.userId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
    });
    if (!patient || !consent || !consent.isGranted || !consent.grantedAt || consent.id !== encounter.consentId || consent.revokedAt) {
      throw AppError.forbidden('Active patient clinical consultation consent is required.');
    }

    const existing = await prisma.clinicalPrescription.findUnique({
      where: { encounterId: encounter.id },
    });
    if (existing) {
      if (existing.doctorUserId !== doctorUserId || existing.patientUserId !== patient.userId) {
        throw AppError.forbidden('This consultation prescription belongs to a different clinical record.');
      }
      const existingVersion = await prisma.clinicalPrescriptionVersion.findUnique({
        where: {
          prescriptionId_version: {
            prescriptionId: existing.id,
            version: existing.currentVersion,
          },
        },
      });
      if (existing.status === ClinicalPrescriptionStatus.DRAFT &&
          existingVersion?.status === ClinicalPrescriptionVersionStatus.DRAFT) {
        return {
          id: existing.id,
          encounterId: existing.encounterId,
          status: existing.status,
          currentVersion: existing.currentVersion,
          version: serializeVersion(existingVersion),
          patientNotificationSent: false,
          alreadyExists: true,
        };
      }
      throw AppError.conflict('A prescription record has already been issued for this consultation.');
    }

    const { created, firstVersion } = await prisma.$transaction(async (tx) => {
      const created = await tx.clinicalPrescription.create({
        data: {
          encounterId: encounter.id,
          patientUserId: patient.userId,
          doctorUserId,
          status: ClinicalPrescriptionStatus.DRAFT,
          currentVersion: 1,
        },
      });
      const firstVersion = await tx.clinicalPrescriptionVersion.create({
        data: {
          prescriptionId: created.id,
          version: 1,
          status: ClinicalPrescriptionVersionStatus.DRAFT,
          contentJson: JSON.stringify(input.content),
          createdByUserId: doctorUserId,
        },
      });
      return { created, firstVersion };
    });

    return {
      id: created.id,
      encounterId: created.encounterId,
      status: created.status,
      currentVersion: created.currentVersion,
      version: serializeVersion(firstVersion),
      patientNotificationSent: false,
    };
  }

  async listDoctorPrescriptions(doctorUserId: string, role: UserRole) {
    requireDoctor(role);
    const rows = await prisma.clinicalPrescription.findMany({
      where: { doctorUserId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });

    // Resolve the current version explicitly; never return another clinician's drafts.
    const results = await Promise.all(rows.map(async (row) => {
      const version = await prisma.clinicalPrescriptionVersion.findUnique({
        where: {
          prescriptionId_version: {
            prescriptionId: row.id,
            version: row.currentVersion,
          },
        },
      });
      const issuedHistory = await prisma.clinicalPrescriptionVersion.findMany({
        where: {
          prescriptionId: row.id,
          status: {
            in: [
              ClinicalPrescriptionVersionStatus.ISSUED,
              ClinicalPrescriptionVersionStatus.SUPERSEDED,
            ],
          },
        },
        take: 1,
      });
      const encounter = await prisma.consultationEncounter.findUnique({
        where: { id: row.encounterId },
      });
      const patient = encounter
        ? await prisma.patient.findUnique({ where: { id: encounter.patientId } })
        : null;
      return {
        id: row.id,
        encounterId: row.encounterId,
        patientDisplayName: patient?.fullName ?? 'Patient',
        patientCode: patient?.patientId ?? null,
        status: row.status,
        currentVersion: row.currentVersion,
        updatedAt: row.updatedAt,
        hasIssuedHistory: issuedHistory.length > 0,
        version: version ? serializeVersion(version) : null,
      };
    }));
    return { items: results, totalCount: results.length };
  }

  async editDraft(
    doctorUserId: string,
    role: UserRole,
    prescriptionId: string,
    rawInput: unknown
  ) {
    requireDoctor(role);
    const input = parsePrescriptionInput(editPrescriptionDraftSchema, rawInput);

    return prisma.$transaction(async (tx) => {
      const doctorProfile = await tx.partnerProfile.findUnique({ where: { userId: doctorUserId } });
      if (!doctorProfile || doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
          doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED) {
        throw AppError.forbidden('An actively verified doctor partner profile is required to manage prescriptions.');
      }
      const prescription = await tx.clinicalPrescription.findUnique({
        where: { id: prescriptionId },
      });
      if (!prescription) throw AppError.notFound('Prescription not found.');
      if (prescription.doctorUserId !== doctorUserId) {
        throw AppError.forbidden('This prescription belongs to another doctor.');
      }
      if (prescription.status === ClinicalPrescriptionStatus.VOIDED) {
        throw AppError.conflict('A voided prescription cannot be edited.');
      }

      const currentVersion = await tx.clinicalPrescriptionVersion.findUnique({
        where: {
          prescriptionId_version: {
            prescriptionId,
            version: prescription.currentVersion,
          },
        },
      });
      if (!currentVersion) throw AppError.notFound('Current prescription version not found.');

      const previouslyIssuedVersions = await tx.clinicalPrescriptionVersion.findMany({
        where: {
          prescriptionId,
          status: {
            in: [
              ClinicalPrescriptionVersionStatus.ISSUED,
              ClinicalPrescriptionVersionStatus.SUPERSEDED,
            ],
          },
        },
        take: 1,
      });
      const isAmendment = previouslyIssuedVersions.length > 0;
      if (isAmendment && !input.amendmentReason) {
        throw AppError.validation('An amendment reason is required for every change after a prescription has been issued.');
      }

      // Repeated saves to an unissued draft (including a pending amendment)
      // update that draft in place. A new version is created only after the
      // previous version has actually been issued.
      if (currentVersion.status === ClinicalPrescriptionVersionStatus.DRAFT) {
        const updatedVersion = await tx.clinicalPrescriptionVersion.update({
          where: { id: currentVersion.id },
          data: {
            contentJson: JSON.stringify(input.content),
            amendmentReason: isAmendment ? input.amendmentReason : null,
          },
        });
        return {
          id: prescriptionId,
          status: ClinicalPrescriptionStatus.DRAFT,
          currentVersion: prescription.currentVersion,
          version: serializeVersion(updatedVersion),
          patientNotificationSent: false,
        };
      }

      const nextVersion = prescription.currentVersion + 1;
      const version = await tx.clinicalPrescriptionVersion.create({
        data: {
          prescriptionId,
          version: nextVersion,
          status: ClinicalPrescriptionVersionStatus.DRAFT,
          contentJson: JSON.stringify(input.content),
          createdByUserId: doctorUserId,
          amendmentReason: input.amendmentReason ?? null,
        },
      });
      await tx.clinicalPrescription.update({
        where: { id: prescriptionId },
        data: {
          currentVersion: nextVersion,
          status: ClinicalPrescriptionStatus.DRAFT,
        },
      });

      return {
        id: prescriptionId,
        status: ClinicalPrescriptionStatus.DRAFT,
        currentVersion: nextVersion,
        version: serializeVersion(version),
        patientNotificationSent: false,
      };
    });
  }

  async confirmPrescription(
    doctorUserId: string,
    role: UserRole,
    prescriptionId: string
  ) {
    requireDoctor(role);

    return prisma.$transaction(async (tx) => {
      const doctorProfile = await tx.partnerProfile.findUnique({ where: { userId: doctorUserId } });
      if (!doctorProfile || doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
          doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED) {
        throw AppError.forbidden('An actively verified doctor partner profile is required to confirm prescriptions.');
      }
      const prescription = await tx.clinicalPrescription.findUnique({
        where: { id: prescriptionId },
      });
      if (!prescription) throw AppError.notFound('Prescription not found.');
      if (prescription.doctorUserId !== doctorUserId) {
        throw AppError.forbidden('This prescription belongs to another doctor.');
      }
      if (prescription.status === ClinicalPrescriptionStatus.VOIDED) {
        throw AppError.conflict('A voided prescription cannot be confirmed.');
      }

      // Consent may have been revoked after draft creation. Re-check it inside
      // the same transaction that issues the prescription and queues notice.
      const encounter = await tx.consultationEncounter.findUnique({
        where: { id: prescription.encounterId },
      });
      if (!encounter) throw AppError.notFound('Consultation encounter not found.');
      if (encounter.doctorUserId !== doctorUserId ||
          encounter.status !== ConsultationEncounterStatus.COMPLETED) {
        throw AppError.forbidden('Only the assigned doctor can confirm a completed consultation.');
      }
      const patient = await tx.patient.findUnique({
        where: { id: encounter.patientId },
      });
      if (!patient || patient.userId !== prescription.patientUserId) {
        throw AppError.forbidden('Prescription patient ownership could not be verified.');
      }
      const consent = await tx.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId: patient.userId,
            purpose: ConsentPurpose.CLINICAL_CONSULTATION,
          },
        },
      });
      if (!consent || consent.id !== encounter.consentId || !consent.isGranted ||
          !consent.grantedAt || consent.revokedAt || !encounter.consentGrantedAtSnapshot ||
          consent.grantedAt.getTime() !== encounter.consentGrantedAtSnapshot.getTime()) {
        throw AppError.forbidden('Active patient clinical consultation consent is required at confirmation.');
      }

      const version = await tx.clinicalPrescriptionVersion.findUnique({
        where: {
          prescriptionId_version: {
            prescriptionId,
            version: prescription.currentVersion,
          },
        },
      });
      if (!version) throw AppError.notFound('Current prescription version not found.');
      if (version.status === ClinicalPrescriptionVersionStatus.ISSUED) {
        return {
          id: prescription.id,
          status: ClinicalPrescriptionStatus.ISSUED,
          currentVersion: prescription.currentVersion,
          alreadyConfirmed: true,
          patientNotificationCreated: true,
        };
      }

      await tx.clinicalPrescriptionVersion.updateMany({
        where: {
          prescriptionId,
          status: ClinicalPrescriptionVersionStatus.ISSUED,
        },
        data: { status: ClinicalPrescriptionVersionStatus.SUPERSEDED },
      });
      const confirmed = await tx.clinicalPrescriptionVersion.update({
        where: { id: version.id },
        data: {
          status: ClinicalPrescriptionVersionStatus.ISSUED,
          confirmedByUserId: doctorUserId,
          confirmedAt: new Date(),
        },
      });
      await tx.clinicalPrescription.update({
        where: { id: prescriptionId },
        data: { status: ClinicalPrescriptionStatus.ISSUED },
      });
      const notification = await tx.clinicalPrescriptionNotification.upsert({
        where: { prescriptionVersionId: version.id },
        create: {
          prescriptionVersionId: version.id,
          patientUserId: prescription.patientUserId,
        },
        update: {},
      });
      await tx.clinicalNotificationOutbox.upsert({
        where: { idempotencyKey: `clinical-prescription:${version.id}:push` },
        create: {
          notificationId: notification.id,
          idempotencyKey: `clinical-prescription:${version.id}:push`,
          status: 'PENDING',
        },
        update: {},
      });

      return {
        id: prescription.id,
        status: ClinicalPrescriptionStatus.ISSUED,
        currentVersion: prescription.currentVersion,
        version: serializeVersion(confirmed),
        patientNotificationCreated: true,
      };
    });
  }

  async listPatientPrescriptions(patientUserId: string, role: UserRole) {
    if (role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only patients can view their issued prescriptions here.');
    }
    const rows = await prisma.clinicalPrescription.findMany({
      where: { patientUserId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    if (!rows.length) return { items: [] };
    const versions = await prisma.clinicalPrescriptionVersion.findMany({
      where: {
        prescriptionId: { in: rows.map((row) => row.id) },
        status: {
          in: [
            ClinicalPrescriptionVersionStatus.ISSUED,
            ClinicalPrescriptionVersionStatus.SUPERSEDED,
          ],
        },
      },
      orderBy: { version: 'desc' },
      take: 300,
    });
    const byPrescription = new Map(rows.map((row) => [row.id, row]));
    return {
      items: versions.map((version) => {
        const row = byPrescription.get(version.prescriptionId)!;
        return {
          id: row.id,
          encounterId: row.encounterId,
          status: version.status,
          isLatestIssuedVersion: version.version === row.currentVersion &&
            row.status === ClinicalPrescriptionStatus.ISSUED,
          version: serializeVersion(version),
        };
      }),
    };
  }

  async listPatientNotifications(patientUserId: string, role: UserRole) {
    if (role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only patients can view prescription notifications.');
    }
    const rows = await prisma.clinicalPrescriptionNotification.findMany({
      where: { patientUserId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const items = await Promise.all(rows.map(async (row) => {
      const version = await prisma.clinicalPrescriptionVersion.findUnique({
        where: { id: row.prescriptionVersionId },
      });
      if (!version) return null;
      return {
        id: row.id,
        type: 'CLINICAL_PRESCRIPTION_CONFIRMED',
        title: 'डॉक्टर ने आपकी पर्ची कन्फर्म कर दी है',
        message: 'आपकी नई डिजिटल पर्ची देखने के लिए AYUVDWAR खोलें।',
        prescriptionId: version.prescriptionId,
        version: version.version,
        readAt: row.readAt,
        createdAt: row.createdAt,
      };
    }));
    const visibleItems = items.filter(Boolean);
    return {
      items: visibleItems,
      unreadCount: rows.filter((row) => !row.readAt).length,
    };
  }

  async markPatientNotificationRead(
    patientUserId: string,
    role: UserRole,
    notificationId: string
  ) {
    if (role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only patients can update their notifications.');
    }
    const updated = await prisma.clinicalPrescriptionNotification.updateMany({
      where: { id: notificationId, patientUserId },
      data: { readAt: new Date() },
    });
    if (!updated.count) {
      throw AppError.notFound('Prescription notification not found.');
    }
    return { id: notificationId, read: true };
  }
}

export const clinicalPrescriptionsService = new ClinicalPrescriptionsService();
