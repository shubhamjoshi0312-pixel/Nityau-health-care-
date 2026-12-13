import {
  ClinicalPrescriptionStatus,
  ClinicalPrescriptionVersionStatus,
  MarketplaceBookingStatus,
  PartnerCategory,
  ServiceDeliveryMode,
} from '@prisma/client';
import { prisma } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { UserRole } from '../../common/types/roles.enum.js';
import {
  createPrescriptionDraftSchema,
  editPrescriptionDraftSchema,
  parsePrescriptionInput,
} from './clinical-prescriptions.schemas.js';

const ISSUABLE_BOOKING_STATUSES = new Set<MarketplaceBookingStatus>([
  MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
  MarketplaceBookingStatus.COMPLETED,
]);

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
  async createDraft(doctorUserId: string, role: UserRole, rawInput: unknown) {
    requireDoctor(role);
    const input = parsePrescriptionInput(createPrescriptionDraftSchema, rawInput);

    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: input.bookingId },
    });

    if (!booking) {
      throw AppError.notFound('Consultation booking not found.');
    }
    const patient = await prisma.patient.findUnique({ where: { id: booking.patientId } });
    const partnerProfile = await prisma.partnerProfile.findUnique({
      where: { id: booking.partnerProfileId },
    });
    if (!patient || !partnerProfile) {
      throw AppError.notFound('Consultation patient or doctor profile not found.');
    }
    if (
      booking.partnerCategorySnapshot !== PartnerCategory.DOCTOR ||
      booking.deliveryMode !== ServiceDeliveryMode.TELECONSULTATION ||
      !ISSUABLE_BOOKING_STATUSES.has(booking.bookingStatus)
    ) {
      throw AppError.forbidden(
        'A prescription can only be drafted for a completed doctor teleconsultation booking.'
      );
    }
    if (partnerProfile.userId !== doctorUserId) {
      throw AppError.forbidden('This consultation is not assigned to the signed-in doctor.');
    }

    const existing = await prisma.clinicalPrescription.findUnique({
      where: { bookingId: booking.id },
    });
    if (existing) {
      throw AppError.conflict('A prescription record already exists for this consultation.');
    }

    const { created, firstVersion } = await prisma.$transaction(async (tx) => {
      const created = await tx.clinicalPrescription.create({
        data: {
          bookingId: booking.id,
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
      bookingId: created.bookingId,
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
      return {
        id: row.id,
        bookingId: row.bookingId,
        status: row.status,
        currentVersion: row.currentVersion,
        updatedAt: row.updatedAt,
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
      await tx.clinicalPrescriptionNotification.upsert({
        where: { prescriptionVersionId: version.id },
        create: {
          prescriptionVersionId: version.id,
          patientUserId: prescription.patientUserId,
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
          bookingId: row.bookingId,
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
