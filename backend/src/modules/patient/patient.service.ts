import { AuditAction, BloodGroup, ConsentPurpose, Gender } from '@prisma/client';
import { prisma } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { assertActivePatientConsent } from '../../common/middleware/consent.middleware.js';
import { auditService } from '../../common/services/audit.service.js';
import { generatePatientId } from '../../common/utils/patient-id.util.js';
import { logger } from '../../common/utils/logger.util.js';
import {
  AllergyRecord,
  EmergencyContact,
  ImportantMedicalInfo,
  PatientProfileResponse,
  ProfileCompletionDetails,
} from './patient.types.js';
import {
  UpdatePatientConsentInput,
  UpdatePatientProfileInput,
} from './patient.schemas.js';

export class PatientService {
  /**
   * Helper to convert database BloodGroup enum to patient-friendly display string
   */
  static bloodGroupToDisplay(group: BloodGroup): string {
    const map: Record<BloodGroup, string> = {
      [BloodGroup.A_POSITIVE]: 'A+',
      [BloodGroup.A_NEGATIVE]: 'A-',
      [BloodGroup.B_POSITIVE]: 'B+',
      [BloodGroup.B_NEGATIVE]: 'B-',
      [BloodGroup.AB_POSITIVE]: 'AB+',
      [BloodGroup.AB_NEGATIVE]: 'AB-',
      [BloodGroup.O_POSITIVE]: 'O+',
      [BloodGroup.O_NEGATIVE]: 'O-',
      [BloodGroup.UNKNOWN]: 'Unknown',
      [BloodGroup.NOT_SPECIFIED]: 'Not Specified',
    };
    return map[group] ?? 'Not Specified';
  }

  /**
   * Calculates deterministic profile completion based strictly on 9 core required fields
   */
  static calculateCompletion(data: {
    firstName?: string | null;
    lastName?: string | null;
    dateOfBirth?: Date | string | null;
    gender?: Gender | null;
    bloodGroup?: BloodGroup | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    emergencyContacts?: EmergencyContact[] | null;
  }): ProfileCompletionDetails {
    const fields: { key: string; isComplete: boolean }[] = [
      { key: 'firstName', isComplete: Boolean(data.firstName && data.firstName.trim().length > 0) },
      { key: 'lastName', isComplete: Boolean(data.lastName && data.lastName.trim().length > 0) },
      { key: 'dateOfBirth', isComplete: Boolean(data.dateOfBirth) },
      {
        key: 'gender',
        isComplete: Boolean(data.gender && data.gender !== Gender.NOT_SPECIFIED),
      },
      {
        key: 'bloodGroup',
        isComplete: Boolean(
          data.bloodGroup &&
            data.bloodGroup !== BloodGroup.NOT_SPECIFIED &&
            data.bloodGroup !== BloodGroup.UNKNOWN
        ),
      },
      { key: 'city', isComplete: Boolean(data.city && data.city.trim().length > 0) },
      { key: 'state', isComplete: Boolean(data.state && data.state.trim().length > 0) },
      {
        key: 'pincode',
        isComplete: Boolean(data.pincode && /^[1-9][0-9]{5}$/.test(data.pincode.trim())),
      },
      {
        key: 'emergencyContact',
        isComplete: Boolean(
          data.emergencyContacts &&
            data.emergencyContacts.length > 0 &&
            data.emergencyContacts.some((c) => c.isActive && c.name && c.mobile)
        ),
      },
    ];

    const completedFields = fields.filter((f) => f.isComplete).map((f) => f.key);
    const missingFields = fields.filter((f) => !f.isComplete).map((f) => f.key);
    const percentage = Math.round((completedFields.length / fields.length) * 100);

    return {
      percentage,
      isComplete: percentage === 100,
      completedFields,
      missingFields,
      totalFieldsCount: fields.length,
    };
  }

  /**
   * Retrieves authenticated patient profile from Prisma repository.
   * Never returns hardcoded demo profiles.
   */
  async getProfile(userId: string): Promise<PatientProfileResponse> {
    let patient = await prisma.patient.findUnique({
      where: { userId },
      include: { user: true },
    });

    if (!patient) {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw AppError.notFound('Patient user account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }

      // Concurrency & Collision Resilient Creation Loop
      let attempts = 0;
      const maxAttempts = 3;
      while (attempts < maxAttempts) {
        try {
          const patientId = generatePatientId();
          patient = await prisma.patient.create({
            data: {
              userId,
              patientId,
              fullName: user.fullName || `Patient ${user.mobile.slice(-4)}`,
            },
            include: { user: true },
          });

          await auditService.record({
            actorId: userId,
            action: AuditAction.PATIENT_PROFILE_CREATED,
            resourceType: 'PatientProfile',
            resourceId: patient.patientId,
            details: {
              patientId: patient.patientId,
            },
          });

          break;
        } catch (error: any) {
          if (error?.code === 'P2002') {
            const target = (error?.meta?.target as string[]) || [];
            if (target.includes('user_id') || target.includes('userId')) {
              patient = await prisma.patient.findUnique({
                where: { userId },
                include: { user: true },
              });
              if (patient) break;
            }
            attempts++;
            if (attempts >= maxAttempts) {
              logger.error('Failed to allocate unique Patient ID after max retries', {
                userId,
                attempts,
              });
              throw AppError.internal(
                'Could not complete patient profile creation due to unique identifier allocation. Please retry.'
              );
            }
          } else {
            logger.error('Database error during patient creation', {
              error: error?.message,
              userId,
            });
            throw AppError.internal('Failed to initialize patient profile');
          }
        }
      }
    }

    if (!patient) {
      throw AppError.internal('Unable to initialize patient profile');
    }

    return this.mapToResponse(patient, patient.user.mobile);
  }

  /**
   * Updates allowed patient profile fields.
   * - Clinical fields (bloodGroup, allergies, importantMedicalInfo) require active CARE_RECORD_PROCESSING consent.
   * - Emergency contacts (emergencyContacts) require active EMERGENCY_CONTACT_DISCLOSURE consent.
   * - Basic demographic updates proceed without requiring clinical or emergency-contact consent.
   */
  async updateProfile(
    userId: string,
    input: UpdatePatientProfileInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<PatientProfileResponse> {
    if (!userId || typeof userId !== 'string' || userId.trim().length === 0) {
      throw AppError.unauthorized(
        'Authenticated patient identity is required to update profile',
        ErrorCodes.UNAUTHORIZED
      );
    }

    const requiresCareRecordConsent =
      input.bloodGroup !== undefined ||
      input.allergies !== undefined ||
      input.importantMedicalInfo !== undefined;

    const requiresEmergencyContactConsent = input.emergencyContacts !== undefined;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.patient.findUnique({
        where: { userId },
        include: { user: true },
      });

      if (!existing) {
        throw AppError.notFound('Patient record not found for update', ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (requiresCareRecordConsent) {
        await assertActivePatientConsent(tx, userId, ConsentPurpose.CARE_RECORD_PROCESSING);
      }

      if (requiresEmergencyContactConsent) {
        await assertActivePatientConsent(tx, userId, ConsentPurpose.EMERGENCY_CONTACT_DISCLOSURE);
      }

      const firstName = input.firstName !== undefined ? input.firstName : existing.firstName;
      const middleName = input.middleName !== undefined ? input.middleName : existing.middleName;
      const lastName = input.lastName !== undefined ? input.lastName : existing.lastName;

      const nameParts = [firstName, middleName, lastName].filter(Boolean);
      const fullName = nameParts.length > 0 ? nameParts.join(' ') : existing.fullName;

      let emergencyContacts: EmergencyContact[] = [];
      if (input.emergencyContacts) {
        emergencyContacts = input.emergencyContacts;
      } else if (existing.emergencyContactsJson) {
        try {
          emergencyContacts = JSON.parse(existing.emergencyContactsJson);
        } catch (_) {
          emergencyContacts = [];
        }
      }

      const completion = PatientService.calculateCompletion({
        firstName,
        lastName,
        dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : existing.dateOfBirth,
        gender: input.gender ?? existing.gender,
        bloodGroup: input.bloodGroup ?? existing.bloodGroup,
        city: input.city !== undefined ? input.city : existing.city,
        state: input.state !== undefined ? input.state : existing.state,
        pincode: input.pincode !== undefined ? input.pincode : existing.pincode,
        emergencyContacts,
      });

      const saved = await tx.patient.update({
        where: { userId },
        data: {
          firstName: input.firstName !== undefined ? input.firstName : undefined,
          middleName: input.middleName !== undefined ? input.middleName : undefined,
          lastName: input.lastName !== undefined ? input.lastName : undefined,
          fullName,
          dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : undefined,
          gender: input.gender,
          bloodGroup: input.bloodGroup,
          addressLine1: input.addressLine1 !== undefined ? input.addressLine1 : undefined,
          addressLine2: input.addressLine2 !== undefined ? input.addressLine2 : undefined,
          city: input.city !== undefined ? input.city : undefined,
          state: input.state !== undefined ? input.state : undefined,
          pincode: input.pincode !== undefined ? input.pincode : undefined,
          emergencyContactsJson: input.emergencyContacts
            ? JSON.stringify(input.emergencyContacts)
            : undefined,
          allergiesJson: input.allergies ? JSON.stringify(input.allergies) : undefined,
          importantMedicalInfoJson: input.importantMedicalInfo
            ? JSON.stringify({ ...input.importantMedicalInfo, classification: 'PATIENT_REPORTED' })
            : undefined,
          preferredLanguage: input.preferredLanguage,
          profileCompletionPercentage: completion.percentage,
        },
        include: { user: true },
      });

      await auditService.record(
        {
          actorId: userId,
          action: AuditAction.PATIENT_PROFILE_UPDATED,
          resourceType: 'PatientProfile',
          resourceId: saved.patientId,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            completionPercentage: completion.percentage,
            updatedFieldsCount: Object.keys(input).length,
            updatedFieldNames: Object.keys(input),
          },
        },
        tx
      );

      return saved;
    });

    logger.info('Patient profile successfully updated', { userId, patientId: updated.patientId });

    return this.mapToResponse(updated, updated.user.mobile);
  }

  /**
   * Returns completion statistics
   */
  async getProfileCompletion(userId: string): Promise<ProfileCompletionDetails> {
    const profile = await this.getProfile(userId);
    return PatientService.calculateCompletion({
      firstName: profile.firstName,
      lastName: profile.lastName,
      dateOfBirth: profile.dateOfBirth,
      gender: profile.gender,
      bloodGroup: profile.bloodGroup,
      city: profile.address.city,
      state: profile.address.state,
      pincode: profile.address.pincode,
      emergencyContacts: profile.emergencyContacts,
    });
  }

  /**
   * Lists patient consent records scoped strictly to the authenticated patient user.
   */
  async listConsents(userId: string) {
    const records = await prisma.patientConsent.findMany({
      where: { patientUserId: userId },
      orderBy: { updatedAt: 'desc' },
    });
    return records.map((c) => ({
      id: c.id,
      patientUserId: c.patientUserId,
      purpose: c.purpose,
      isGranted: c.isGranted,
      consentVersion: c.consentVersion,
      grantedAt: c.grantedAt ? c.grantedAt.toISOString() : null,
      revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  /**
   * Grants or revokes a specific patient consent purpose and records an audit event.
   */
  async upsertConsent(
    userId: string,
    input: UpdatePatientConsentInput,
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    const patient = await prisma.patient.findUnique({ where: { userId } });
    const now = new Date();
    const version = input.consentVersion || '1.0';

    const record = await prisma.$transaction(async (tx) => {
      const existingConsent = await tx.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId: userId,
            purpose: input.purpose,
          },
        },
      });
      // Re-saving an unchanged grant must not invalidate active encounter snapshots.
      // A fresh timestamp is required only for a new grant or an accepted consent version.
      const needsNewGrantTimestamp =
        input.isGranted &&
        (!existingConsent ||
          !existingConsent.isGranted ||
          !existingConsent.grantedAt ||
          existingConsent.consentVersion !== version);
      const needsRevocationTimestamp =
        !input.isGranted && (!existingConsent || existingConsent.isGranted || !existingConsent.revokedAt);

      const saved = await tx.patientConsent.upsert({
        where: {
          patientUserId_purpose: {
            patientUserId: userId,
            purpose: input.purpose,
          },
        },
        create: {
          patientUserId: userId,
          patientProfileId: patient?.id ?? null,
          purpose: input.purpose,
          isGranted: input.isGranted,
          consentVersion: version,
          grantedAt: input.isGranted ? now : null,
          revokedAt: input.isGranted ? null : now,
        },
        update: {
          patientProfileId: patient?.id ?? null,
          isGranted: input.isGranted,
          consentVersion: version,
          grantedAt: needsNewGrantTimestamp ? now : undefined,
          revokedAt: input.isGranted ? null : needsRevocationTimestamp ? now : undefined,
        },
      });

      await auditService.record(
        {
          actorId: userId,
          action: input.isGranted
            ? AuditAction.PATIENT_CONSENT_GRANTED
            : AuditAction.PATIENT_CONSENT_REVOKED,
          resourceType: 'PatientConsent',
          resourceId: saved.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            purpose: input.purpose,
            isGranted: input.isGranted,
            consentVersion: version,
          },
        },
        tx
      );

      return saved;
    });

    return {
      id: record.id,
      patientUserId: record.patientUserId,
      purpose: record.purpose,
      isGranted: record.isGranted,
      consentVersion: record.consentVersion,
      grantedAt: record.grantedAt ? record.grantedAt.toISOString() : null,
      revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private mapToResponse(patient: any, mobile: string): PatientProfileResponse {
    let emergencyContacts: EmergencyContact[] = [];
    if (patient.emergencyContactsJson) {
      try {
        emergencyContacts = JSON.parse(patient.emergencyContactsJson);
      } catch (_) {
        emergencyContacts = [];
      }
    }

    let allergies: AllergyRecord[] = [];
    if (patient.allergiesJson) {
      try {
        allergies = JSON.parse(patient.allergiesJson);
      } catch (_) {
        allergies = [];
      }
    }

    let importantMedicalInfo: ImportantMedicalInfo = {
      conditions: [],
      surgeries: [],
      implants: [],
      alerts: [],
      classification: 'PATIENT_REPORTED',
    };
    if (patient.importantMedicalInfoJson) {
      try {
        importantMedicalInfo = JSON.parse(patient.importantMedicalInfoJson);
      } catch (_) {
        // Fallback default
      }
    }

    return {
      id: patient.id,
      patientId: patient.patientId,
      userId: patient.userId,
      mobile,
      firstName: patient.firstName,
      middleName: patient.middleName,
      lastName: patient.lastName,
      fullName: patient.fullName,
      dateOfBirth: patient.dateOfBirth ? patient.dateOfBirth.toISOString().split('T')[0] : null,
      gender: patient.gender ?? Gender.NOT_SPECIFIED,
      bloodGroup: patient.bloodGroup ?? BloodGroup.NOT_SPECIFIED,
      bloodGroupDisplay: PatientService.bloodGroupToDisplay(
        patient.bloodGroup ?? BloodGroup.NOT_SPECIFIED
      ),
      profilePhotoUrl: patient.profilePhotoUrl,
      address: {
        line1: patient.addressLine1,
        line2: patient.addressLine2,
        city: patient.city,
        state: patient.state,
        pincode: patient.pincode,
      },
      emergencyContacts,
      allergies,
      importantMedicalInfo,
      preferredLanguage: patient.preferredLanguage ?? 'en',
      profileCompletionPercentage: patient.profileCompletionPercentage ?? 0,
      abhaLinked: patient.abhaLinked ?? false,
      createdAt: patient.createdAt.toISOString(),
      updatedAt: patient.updatedAt.toISOString(),
    };
  }
}

export const patientService = new PatientService();
