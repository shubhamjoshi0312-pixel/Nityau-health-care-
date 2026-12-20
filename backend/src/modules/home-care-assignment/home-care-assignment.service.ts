import crypto from 'crypto';
import { z } from 'zod';
import type {
  HomeCareAssignmentStatus as HomeCareAssignmentStatusValue,
  HomeCareBookingStatus as HomeCareBookingStatusValue,
  HomeCareServiceType as HomeCareServiceTypeValue,
  StaffAvailabilityStatus as StaffAvailabilityStatusValue,
} from '@prisma/client';

const HomeCareAssignmentStatus = { OFFERED: 'OFFERED', ACCEPTED: 'ACCEPTED', IN_PROGRESS: 'IN_PROGRESS', REJECTED: 'REJECTED', COMPLETED: 'COMPLETED' } as const;
const HomeCareBookingStatus = { PENDING_ASSIGNMENT: 'PENDING_ASSIGNMENT', ASSIGNED: 'ASSIGNED' } as const;
const HomeCareServiceType = { STAFF_NURSE: 'STAFF_NURSE', GDA: 'GDA', CRITICAL_CARE_NURSE: 'CRITICAL_CARE_NURSE', ICU_NURSE: 'ICU_NURSE', PHYSIOTHERAPY: 'PHYSIOTHERAPY' } as const;
const StaffAvailabilityStatus = { AVAILABLE: 'AVAILABLE', ASSIGNED: 'ASSIGNED' } as const;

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
import {
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
  prisma,
  runSerializableTransaction,
  type HomeCareAssignmentEntity,
} from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { parseBoundedPagination } from '../../common/types/common.types.js';
import { StaffAvailabilityService } from '../staff-availability/staff-availability.service.js';

export const ACTIVE_ASSIGNMENT_STATUSES: ReadonlySet<HomeCareAssignmentStatusValue> = new Set([
  HomeCareAssignmentStatus.OFFERED,
  HomeCareAssignmentStatus.ACCEPTED,
  HomeCareAssignmentStatus.IN_PROGRESS,
]);

export interface AssignmentRecord {
  id: string;
  bookingId: string;
  staffUserId: string;
  availabilityId: string;
  status: HomeCareAssignmentStatusValue;
  rejectionReason: string | null;
  acceptedAt?: string | null;
  rejectedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
export const AssignmentRecord = {};

const createAssignmentZodSchema = z
  .object({
    bookingId: z.string().trim().min(1, 'bookingId is required'),
    staffUserId: z.string().trim().min(1, 'staffUserId is required'),
    availabilityId: z.string().trim().min(1, 'availabilityId is required'),
  })
  .strict();

export class HomeCareAssignmentService {
  static clearTestStore(): void {
    // Persistent storage is managed via prisma / injected test adapter
  }

  static mapEntityToRecord(entity: HomeCareAssignmentEntity): AssignmentRecord {
    return {
      id: entity.id,
      bookingId: entity.bookingId,
      staffUserId: entity.staffUserId,
      availabilityId: entity.availabilityId,
      status: entity.status,
      rejectionReason: entity.rejectionReason,
      acceptedAt: entity.acceptedAt ? entity.acceptedAt.toISOString() : null,
      rejectedAt: entity.rejectedAt ? entity.rejectedAt.toISOString() : null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  async findEligibleCandidates(
    bookingId: string,
    actorUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    const booking = await prisma.homeCareBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) {
      throw AppError.notFound('Booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const rawCandidates = await StaffAvailabilityService.findEligible(
      booking.serviceType,
      booking.shiftType,
      booking.serviceDate,
      booking.genderPreference
    );
    const candidates =
      booking.shiftType === 'NIGHT' &&
      (booking.familyMemberPresentAtNight !== true || !booking.familyPresenceConfirmedAt)
        ? []
        : rawCandidates;

    await auditService.record({
      actorId: actorUserId,
      action: 'HOMECARE_MATCHING_QUERIED',
      resourceType: 'HomeCareBooking',
      resourceId: bookingId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
    });

    return { bookingId, candidates };
  }

  async createAssignment(
    rawInput: { bookingId: string; staffUserId: string; availabilityId: string },
    actorUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AssignmentRecord> {
    const parsed = createAssignmentZodSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(
        msg || 'bookingId, staffUserId, and availabilityId are required',
        parsed.error.issues
      );
    }
    const input = parsed.data;

    try {
      const created = await runSerializableTransaction(async (tx) => {
        const booking = await tx.homeCareBooking.findUnique({
          where: { id: input.bookingId },
        });
        if (!booking) {
          throw AppError.notFound('Booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (booking.status !== HomeCareBookingStatus.PENDING_ASSIGNMENT) {
          throw AppError.conflict(
            `Cannot create assignment for booking in status ${booking.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const staffUser = await tx.user.findUnique({
          where: { id: input.staffUserId },
        });
        const nurseProfile = await tx.nursingStaffProfile.findUnique({
          where: { userId: input.staffUserId },
        });
        const partnerProfile = await tx.partnerProfile.findUnique({
          where: { userId: input.staffUserId },
        });
        const expectedRoleByService: Record<HomeCareServiceTypeValue, string> = {
          [HomeCareServiceType.STAFF_NURSE]: 'STAFF_NURSE',
          [HomeCareServiceType.GDA]: 'GDA',
          [HomeCareServiceType.CRITICAL_CARE_NURSE]: 'CRITICAL_CARE_NURSE',
          [HomeCareServiceType.ICU_NURSE]: 'ICU_NURSE',
          [HomeCareServiceType.PHYSIOTHERAPY]: 'PHYSIOTHERAPIST',
        };
        const nurseGenderMatches =
          booking.genderPreference === 'ANY' ||
          String(nurseProfile?.gender) === String(booking.genderPreference);
        const profileIsEligible = isNursingService(booking.serviceType)
          ? isVerifiedNurse(nurseProfile) && nurseGenderMatches
          : isVerifiedHomeCarePartner(partnerProfile, booking.serviceType) &&
            booking.genderPreference === 'ANY';

        if (!staffUser || !staffUser.isActive || staffUser.role !== expectedRoleByService[booking.serviceType]) {
          throw AppError.conflict(
            'Staff account is inactive or its role does not match the requested home-care service',
            ErrorCodes.CONFLICT
          );
        }
        if (isNursingService(booking.serviceType) && !isVerifiedNurse(nurseProfile)) {
          throw AppError.conflict(
            'Only nurses with approved credentials, government ID, police verification, and a current registration can be assigned',
            ErrorCodes.CONFLICT
          );
        }
        if (isNursingService(booking.serviceType) && !nurseGenderMatches) {
          throw AppError.conflict(
            'Nurse gender does not match the patient gender preference',
            ErrorCodes.CONFLICT
          );
        }
        if (!isNursingService(booking.serviceType) && !partnerProfile) {
          throw AppError.conflict(
            'This service requires its own verified staff credential profile',
            ErrorCodes.CONFLICT
          );
        }
        if (!profileIsEligible) {
          throw AppError.conflict(
            'Only an approved home-care partner with a current license can be assigned',
            ErrorCodes.CONFLICT
          );
        }
        if (
          booking.shiftType === 'NIGHT' &&
          (booking.familyMemberPresentAtNight !== true || !booking.familyPresenceConfirmedAt)
        ) {
          throw AppError.conflict(
            'Night-care assignment requires confirmed adult family presence',
            ErrorCodes.CONFLICT
          );
        }
        if (!staffUser || !staffUser.isActive) {
          throw AppError.conflict(
            'Cannot assign a deactivated staff account to a booking',
            ErrorCodes.CONFLICT
          );
        }

        const availability = await tx.staffAvailability.findUnique({
          where: { id: input.availabilityId },
        });
        if (!availability) {
          throw AppError.notFound(
            'Staff availability record not found',
            ErrorCodes.RESOURCE_NOT_FOUND
          );
        }
        if (availability.staffUserId !== input.staffUserId) {
          throw AppError.badRequest(
            'Staff availability record does not belong to specified staffUserId',
            ErrorCodes.BAD_REQUEST
          );
        }
        if (availability.status !== StaffAvailabilityStatus.AVAILABLE) {
          throw AppError.conflict(
            `Staff availability slot is not available (current status: ${availability.status})`,
            ErrorCodes.CONFLICT
          );
        }

        if (
          availability.serviceType !== booking.serviceType ||
          availability.shiftType !== booking.shiftType ||
          availability.serviceDate !== booking.serviceDate
        ) {
          throw AppError.conflict(
            'Staff availability slot does not match booking serviceType, shiftType, or serviceDate',
            ErrorCodes.CONFLICT
          );
        }

        const duplicate = await tx.homeCareAssignment.findUnique({
          where: {
            bookingId_staffUserId: {
              bookingId: input.bookingId,
              staffUserId: input.staffUserId,
            },
          },
        });
        if (duplicate) {
          throw AppError.conflict(
            'Assignment offer already exists for this booking and staff member',
            ErrorCodes.CONFLICT
          );
        }

        const existingBookingAssignments = await tx.homeCareAssignment.findMany({
          where: { bookingId: input.bookingId },
        });
        const activeBookingOffer = existingBookingAssignments.find((a) =>
          ACTIVE_ASSIGNMENT_STATUSES.has(a.status)
        );
        if (activeBookingOffer) {
          throw AppError.conflict(
            `Booking already has an active assignment (${activeBookingOffer.status})`,
            ErrorCodes.CONFLICT
          );
        }

        const existingSlotAssignments = await tx.homeCareAssignment.findMany({
          where: { availabilityId: input.availabilityId },
        });
        const activeSlotOffer = existingSlotAssignments.find((a) =>
          ACTIVE_ASSIGNMENT_STATUSES.has(a.status)
        );
        if (activeSlotOffer) {
          throw AppError.conflict(
            `Staff availability slot already has an active assignment (${activeSlotOffer.status})`,
            ErrorCodes.CONFLICT
          );
        }

        const record = await tx.homeCareAssignment.create({
          data: {
            id: crypto.randomUUID(),
            bookingId: input.bookingId,
            staffUserId: input.staffUserId,
            availabilityId: input.availabilityId,
            assignedByUserId: actorUserId,
            status: HomeCareAssignmentStatus.OFFERED,
            rejectionReason: null,
            acceptedAt: null,
            rejectedAt: null,
          },
        });

        await auditService.record(
          {
            actorId: actorUserId,
            action: 'HOMECARE_ASSIGNMENT_CREATED',
            resourceType: 'HomeCareAssignment',
            resourceId: record.id,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: {
              bookingId: input.bookingId,
              staffUserId: input.staffUserId,
              availabilityId: input.availabilityId,
            },
          },
          tx
        );

        return record;
      });

      return HomeCareAssignmentService.mapEntityToRecord(created);
    } catch (err: unknown) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Assignment conflict: booking or staff availability slot already has an active assignment',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  async listStaffAssignments(
    staffUserId: string,
    statusFilter?: HomeCareAssignmentStatusValue,
    query: Record<string, unknown> = {}
  ): Promise<AssignmentRecord[]> {
    const { limit, offset } = parseBoundedPagination(query, 20, 50);
    const entities = await prisma.homeCareAssignment.findMany({
      where: {
        staffUserId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
    return entities.map((e) => HomeCareAssignmentService.mapEntityToRecord(e));
  }

  async getStaffAssignmentById(
    staffUserId: string,
    id: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AssignmentRecord> {
    const record = await prisma.homeCareAssignment.findUnique({
      where: { id },
    });
    if (!record) {
      throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (record.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'HomeCareAssignment',
        resourceId: id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'CROSS_STAFF_ASSIGNMENT_ACCESS_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: staff member is not assigned to this record',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    return HomeCareAssignmentService.mapEntityToRecord(record);
  }

  async acceptAssignment(
    staffUserId: string,
    id: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AssignmentRecord> {
    const existing = await this.getStaffAssignmentById(staffUserId, id, clientContext);

    if (existing.status !== HomeCareAssignmentStatus.OFFERED) {
      throw AppError.conflict(
        `Cannot accept assignment in status ${existing.status}`,
        ErrorCodes.CONFLICT
      );
    }

    const now = new Date();
    try {
      const updated = await runSerializableTransaction(async (tx) => {
        const currentAssignment = await tx.homeCareAssignment.findUnique({
          where: { id },
        });
        if (!currentAssignment || currentAssignment.status !== HomeCareAssignmentStatus.OFFERED) {
          throw AppError.conflict(
            `Cannot accept assignment in status ${currentAssignment?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        const booking = await tx.homeCareBooking.findUnique({
          where: { id: currentAssignment.bookingId },
        });
        if (!booking || booking.status !== HomeCareBookingStatus.PENDING_ASSIGNMENT) {
          throw AppError.conflict(
            `Cannot accept assignment: booking is in status ${booking?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        if (
          booking.serviceType !== HomeCareServiceType.STAFF_NURSE &&
          booking.serviceType !== HomeCareServiceType.CRITICAL_CARE_NURSE &&
          booking.serviceType !== HomeCareServiceType.ICU_NURSE
        ) {
          throw AppError.conflict(
            'This assignment no longer maps to a supported verified nursing service',
            ErrorCodes.CONFLICT
          );
        }
        const expectedRoleByService: Record<HomeCareServiceTypeValue, string> = {
          [HomeCareServiceType.STAFF_NURSE]: 'STAFF_NURSE',
          [HomeCareServiceType.GDA]: 'GDA',
          [HomeCareServiceType.CRITICAL_CARE_NURSE]: 'CRITICAL_CARE_NURSE',
          [HomeCareServiceType.ICU_NURSE]: 'ICU_NURSE',
          [HomeCareServiceType.PHYSIOTHERAPY]: 'PHYSIOTHERAPIST',
        };
        const staffUser = await tx.user.findUnique({ where: { id: staffUserId } });
        const nurseProfile = await tx.nursingStaffProfile.findUnique({ where: { userId: staffUserId } });
        const partnerProfile = await tx.partnerProfile.findUnique({ where: { userId: staffUserId } });
        const profileIsEligible = isNursingService(booking.serviceType)
          ? isVerifiedNurse(nurseProfile) &&
            (booking.genderPreference === 'ANY' ||
              String(nurseProfile?.gender) === String(booking.genderPreference))
          : isVerifiedHomeCarePartner(partnerProfile, booking.serviceType) &&
            booking.genderPreference === 'ANY';
        if (
          !staffUser ||
          !staffUser.isActive ||
          staffUser.role !== expectedRoleByService[booking.serviceType] ||
          !profileIsEligible ||
          (booking.shiftType === 'NIGHT' &&
            (booking.familyMemberPresentAtNight !== true || !booking.familyPresenceConfirmedAt))
        ) {
          throw AppError.conflict(
            'Staff credential verification or booking safeguards are no longer valid',
            ErrorCodes.CONFLICT
          );
        }

        const availability = await tx.staffAvailability.findUnique({
          where: { id: currentAssignment.availabilityId },
        });
        if (
          !availability ||
          availability.status !== StaffAvailabilityStatus.AVAILABLE ||
          availability.staffUserId !== staffUserId ||
          availability.serviceType !== booking.serviceType ||
          availability.shiftType !== booking.shiftType ||
          availability.serviceDate !== booking.serviceDate
        ) {
          throw AppError.conflict(
            'Cannot accept assignment: staff availability no longer matches the verified booking',
            ErrorCodes.CONFLICT
          );
        }

        const assignment = await tx.homeCareAssignment.update({
          where: { id },
          data: {
            status: HomeCareAssignmentStatus.ACCEPTED,
            acceptedAt: now,
          },
        });

        await tx.staffAvailability.update({
          where: { id: currentAssignment.availabilityId },
          data: { status: StaffAvailabilityStatus.ASSIGNED },
        });

        await tx.homeCareBooking.update({
          where: { id: currentAssignment.bookingId },
          data: { status: HomeCareBookingStatus.ASSIGNED },
        });

        await auditService.record(
          {
            actorId: staffUserId,
            action: 'HOMECARE_ASSIGNMENT_ACCEPTED',
            resourceType: 'HomeCareAssignment',
            resourceId: id,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: { bookingId: currentAssignment.bookingId },
          },
          tx
        );

        return assignment;
      });

      return HomeCareAssignmentService.mapEntityToRecord(updated);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Assignment acceptance conflict: booking or staff availability slot was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  async rejectAssignment(
    staffUserId: string,
    id: string,
    input: { rejectionReason: string },
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AssignmentRecord> {
    const existing = await this.getStaffAssignmentById(staffUserId, id, clientContext);

    if (existing.status !== HomeCareAssignmentStatus.OFFERED) {
      throw AppError.conflict(
        `Cannot reject assignment in status ${existing.status}`,
        ErrorCodes.CONFLICT
      );
    }

    const now = new Date();
    const reason =
      input.rejectionReason && String(input.rejectionReason).trim().length > 0
        ? String(input.rejectionReason).trim()
        : 'Declined by staff';

    try {
      const updated = await runSerializableTransaction(async (tx) => {
        const currentAssignment = await tx.homeCareAssignment.findUnique({
          where: { id },
        });
        if (!currentAssignment || currentAssignment.status !== HomeCareAssignmentStatus.OFFERED) {
          throw AppError.conflict(
            `Cannot reject assignment in status ${currentAssignment?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        const assignment = await tx.homeCareAssignment.update({
          where: { id },
          data: {
            status: HomeCareAssignmentStatus.REJECTED,
            rejectionReason: reason,
            rejectedAt: now,
          },
        });

        await auditService.record(
          {
            actorId: staffUserId,
            action: 'HOMECARE_ASSIGNMENT_REJECTED',
            resourceType: 'HomeCareAssignment',
            resourceId: id,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: { bookingId: existing.bookingId, rejectionReason: reason },
          },
          tx
        );

        return assignment;
      });

      return HomeCareAssignmentService.mapEntityToRecord(updated);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Assignment rejection conflict: assignment was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }
}

export const homeCareAssignmentService = new HomeCareAssignmentService();
