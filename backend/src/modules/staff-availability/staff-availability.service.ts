import crypto from 'crypto';
import { z } from 'zod';
import type {
  HomeCareServiceType as HomeCareServiceTypeValue,
  HomeCareShiftType as HomeCareShiftTypeValue,
  HomeCareGenderPreference as HomeCareGenderPreferenceValue,
  StaffAvailabilityStatus as StaffAvailabilityStatusValue,
} from '@prisma/client';

const HomeCareServiceType = {
  STAFF_NURSE: 'STAFF_NURSE',
  GDA: 'GDA',
  CRITICAL_CARE_NURSE: 'CRITICAL_CARE_NURSE',
  ICU_NURSE: 'ICU_NURSE',
  PHYSIOTHERAPY: 'PHYSIOTHERAPY',
} as const;
const HomeCareShiftType = { MORNING: 'MORNING', AFTERNOON: 'AFTERNOON', NIGHT: 'NIGHT' } as const;
const HomeCareGenderPreference = { ANY: 'ANY', FEMALE: 'FEMALE', MALE: 'MALE' } as const;
const StaffAvailabilityStatus = { AVAILABLE: 'AVAILABLE', ASSIGNED: 'ASSIGNED', CANCELLED: 'CANCELLED' } as const;

type NurseVerificationProfile = {
  verificationStatus: string;
  qualification: string;
  governmentIdStatus: string;
  policeVerificationStatus: string;
  registrationExpiryDate: Date | null;
  gender: string;
};
type HomeCarePartnerProfile = {
  partnerCategory: string;
  verificationStatus: string;
  licenseExpiryDate: Date;
  isAcceptingBookings: boolean;
};
const isNursingService = (serviceType: HomeCareServiceTypeValue) =>
  ['STAFF_NURSE', 'CRITICAL_CARE_NURSE', 'ICU_NURSE'].includes(serviceType);
const isVerifiedNurse = (profile: NurseVerificationProfile | null) =>
  !!profile &&
  profile.verificationStatus === 'VERIFIED' &&
  ['ANM', 'GNM', 'BSC_NURSING'].includes(profile.qualification) &&
  profile.governmentIdStatus === 'VERIFIED' &&
  profile.policeVerificationStatus === 'VERIFIED' &&
  !!profile.registrationExpiryDate &&
  profile.registrationExpiryDate.getTime() > Date.now();
const isVerifiedHomeCarePartner = (
  profile: HomeCarePartnerProfile | null,
  serviceType: HomeCareServiceTypeValue
) => {
  const expectedCategory = serviceType === 'GDA' ? 'GDA_CAREGIVER' : 'PHYSIOTHERAPIST';
  return !!profile &&
    profile.partnerCategory === expectedCategory &&
    profile.verificationStatus === 'VERIFIED_APPROVED' &&
    profile.licenseExpiryDate.getTime() > Date.now() &&
    profile.isAcceptingBookings;
};
import type {
  CreateStaffAvailabilityInput,
  StaffAvailabilityResponse,
} from './staff-availability.types.js';
import {
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
  prisma,
  runSerializableTransaction,
  type StaffAvailabilityEntity,
} from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { parseBoundedPagination } from '../../common/types/common.types.js';
import {
  getShiftWindow,
  validateServiceDateInIst,
} from '../home-care/home-care.service.js';

const createAvailabilityZodSchema = z
  .object({
    serviceDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'serviceDate must be in YYYY-MM-DD format'),
    shiftType: z.enum(['MORNING', 'AFTERNOON', 'NIGHT']),
    serviceType: z.enum(['STAFF_NURSE', 'GDA', 'CRITICAL_CARE_NURSE', 'ICU_NURSE', 'PHYSIOTHERAPY']),
  })
  .strict();

const AVAILABILITY_STATUS_LABELS: Record<StaffAvailabilityStatusValue, string> = {
  [StaffAvailabilityStatus.AVAILABLE]: 'Available',
  [StaffAvailabilityStatus.ASSIGNED]: 'Assigned',
  [StaffAvailabilityStatus.CANCELLED]: 'Cancelled',
};

export class StaffAvailabilityService {
  static clearTestStore(): void {
    // Persistent storage is managed via prisma / injected test adapter
  }

  static mapEntityToResponse(entity: StaffAvailabilityEntity): StaffAvailabilityResponse {
    const { shiftDisplay } = getShiftWindow(entity.serviceDate, entity.shiftType);

    return {
      id: entity.id,
      userId: entity.staffUserId,
      professionalId: entity.professionalId,
      serviceType: entity.serviceType,
      serviceTypeLabel: String(entity.serviceType),
      shiftType: entity.shiftType,
      shiftTypeLabel: String(entity.shiftType),
      serviceDate: entity.serviceDate,
      startDateTime: entity.startDateTime.toISOString(),
      endDateTime: entity.endDateTime.toISOString(),
      shiftDisplay,
      status: entity.status,
      statusLabel: AVAILABILITY_STATUS_LABELS[entity.status] || String(entity.status),
      cancellationReason: entity.cancellationReason,
      cancelledAt: entity.cancelledAt ? entity.cancelledAt.toISOString() : null,
      isCancellable: entity.status === StaffAvailabilityStatus.AVAILABLE,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  static async findEligible(
    serviceType: HomeCareServiceTypeValue,
    shiftType: HomeCareShiftTypeValue,
    serviceDate: string,
    genderPreference: HomeCareGenderPreferenceValue = HomeCareGenderPreference.ANY
  ): Promise<StaffAvailabilityResponse[]> {
    const records = await prisma.staffAvailability.findMany({
      where: {
        serviceType,
        shiftType,
        serviceDate,
        status: StaffAvailabilityStatus.AVAILABLE,
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });

    const eligible: StaffAvailabilityResponse[] = [];
    for (const r of records) {
      const [staffUser, nurseProfile, partnerProfile, existingAssignments] = await Promise.all([
        prisma.user.findUnique({ where: { id: r.staffUserId } }),
        prisma.nursingStaffProfile.findUnique({ where: { userId: r.staffUserId } }),
        prisma.partnerProfile.findUnique({ where: { userId: r.staffUserId } }),
        prisma.homeCareAssignment.findMany({
          where: { availabilityId: r.id },
        }),
      ]);

      const expectedRoleByService: Record<HomeCareServiceTypeValue, string> = {
        [HomeCareServiceType.STAFF_NURSE]: 'STAFF_NURSE',
        [HomeCareServiceType.GDA]: 'GDA',
        [HomeCareServiceType.CRITICAL_CARE_NURSE]: 'CRITICAL_CARE_NURSE',
        [HomeCareServiceType.ICU_NURSE]: 'ICU_NURSE',
        [HomeCareServiceType.PHYSIOTHERAPY]: 'PHYSIOTHERAPIST',
      };

      const profileIsEligible = isNursingService(serviceType)
        ? isVerifiedNurse(nurseProfile) &&
          (genderPreference === HomeCareGenderPreference.ANY ||
            String(nurseProfile?.gender) === String(genderPreference))
        : isVerifiedHomeCarePartner(partnerProfile, serviceType) &&
          genderPreference === HomeCareGenderPreference.ANY;

      if (
        !staffUser ||
        !staffUser.isActive ||
        staffUser.role !== expectedRoleByService[serviceType] ||
        !profileIsEligible
      ) {
        continue;
      }

      const hasActiveOfferOrAcceptance = existingAssignments.some(
        (a) =>
          a.status === 'OFFERED' ||
          a.status === 'ACCEPTED' ||
          a.status === 'IN_PROGRESS'
      );
      if (hasActiveOfferOrAcceptance) {
        continue;
      }

      eligible.push(StaffAvailabilityService.mapEntityToResponse(r));
    }

    return eligible;
  }

  async createAvailability(
    staffUserId: string,
    rawInput: CreateStaffAvailabilityInput
  ): Promise<StaffAvailabilityResponse> {
    const parsed = createAvailabilityZodSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid staff availability payload', parsed.error.issues);
    }
    const input = parsed.data;

    // FIND-CP4-004: Enforce identical Asia/Kolkata (IST) calendar & past-date validation as HomeCareService
    validateServiceDateInIst(input.serviceDate);

    const existing = await prisma.staffAvailability.findUnique({
      where: {
        staffUserId_serviceDate_shiftType: {
          staffUserId,
          serviceDate: input.serviceDate,
          shiftType: input.shiftType,
        },
      },
    });
    if (existing) {
      throw AppError.conflict(
        'Staff availability already registered for this date and shift',
        ErrorCodes.CONFLICT
      );
    }

    // FIND-CP4-004: Compute shift window using shared getShiftWindow() so booking and availability
    // startDateTime and endDateTime are 100% identical across MORNING, AFTERNOON, and NIGHT shifts.
    const { startDateTime, endDateTime } = getShiftWindow(input.serviceDate, input.shiftType);
    const professionalId = `NA-S-${staffUserId.slice(0, 6).toUpperCase()}`;

    try {
      const created = await runSerializableTransaction(async (tx) => {
        const existingInTx = await tx.staffAvailability.findUnique({
          where: {
            staffUserId_serviceDate_shiftType: {
              staffUserId,
              serviceDate: input.serviceDate,
              shiftType: input.shiftType,
            },
          },
        });
        if (existingInTx) {
          throw AppError.conflict(
            'Staff availability already registered for this date and shift',
            ErrorCodes.CONFLICT
          );
        }

        const record = await tx.staffAvailability.create({
          data: {
            id: crypto.randomUUID(),
            staffUserId,
            professionalId,
            serviceType: input.serviceType,
            shiftType: input.shiftType,
            serviceDate: input.serviceDate,
            startDateTime,
            endDateTime,
            status: StaffAvailabilityStatus.AVAILABLE,
            cancellationReason: null,
            cancelledAt: null,
          },
        });

        await auditService.record(
          {
            actorId: staffUserId,
            action: 'STAFF_AVAILABILITY_CREATED',
            resourceType: 'StaffAvailability',
            resourceId: record.id,
            details: {
              serviceDate: record.serviceDate,
              shiftType: record.shiftType,
              serviceType: record.serviceType,
            },
          },
          tx
        );

        return record;
      });

      return StaffAvailabilityService.mapEntityToResponse(created);
    } catch (err: unknown) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Staff availability already registered for this date and shift',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  async listStaffAvailabilities(
    staffUserId: string,
    query: Record<string, unknown> = {}
  ): Promise<StaffAvailabilityResponse[]> {
    const { limit, offset } = parseBoundedPagination(query, 20, 50);
    const records = await prisma.staffAvailability.findMany({
      where: { staffUserId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
    return records.map((r) => StaffAvailabilityService.mapEntityToResponse(r));
  }
}

export const staffAvailabilityService = new StaffAvailabilityService();
