import crypto from 'crypto';
import { z } from 'zod';
import {
  AuditAction,
  ConsentPurpose,
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
  ShiftAttendanceStatus,
  StaffAvailabilityStatus,
} from '@prisma/client';
import type { HomeCareGenderPreference as HomeCareGenderPreferenceValue } from '@prisma/client';
import type { CreateHomeCareBookingInput, HomeCareBookingResponse } from './home-care.types.js';

const HomeCareGenderPreference = { ANY: 'ANY', FEMALE: 'FEMALE', MALE: 'MALE' } as const;
import {
  prisma,
  runSerializableTransaction,
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
  type HomeCareBookingEntity,
} from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { assertActivePatientConsent } from '../../common/middleware/consent.middleware.js';
import { auditService } from '../../common/services/audit.service.js';
import { parseBoundedPagination } from '../../common/types/common.types.js';

const createBookingZodSchema = z
  .object({
    serviceType: z.nativeEnum(HomeCareServiceType),
    shiftType: z.nativeEnum(HomeCareShiftType),
    genderPreference: z.enum(['ANY', 'FEMALE', 'MALE']).default('ANY'),
    familyMemberPresentAtNight: z.boolean().optional(),
    serviceDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'serviceDate must be in YYYY-MM-DD format'),
    address: z.string().trim().min(3, 'address is required').max(250),
    landmark: z.string().trim().max(150).nullable().optional(),
    city: z.string().trim().min(2, 'city is required').max(100),
    state: z.string().trim().min(2, 'state is required').max(100),
    pincode: z
      .string()
      .trim()
      .regex(/^[1-9][0-9]{5}$/, 'Invalid Indian pincode format (must be 6 digits)'),
    patientNotes: z.string().trim().max(500).nullable().optional(),
    careRequirements: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.shiftType === HomeCareShiftType.NIGHT && value.familyMemberPresentAtNight !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['familyMemberPresentAtNight'],
        message: 'An adult family member must be confirmed present for night home-care shifts',
      });
    }
  });

const cancelBookingZodSchema = z
  .object({
    reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
  })
  .strict();

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

const ACTIVE_BOOKING_STATUSES: ReadonlySet<HomeCareBookingStatus> = new Set([
  HomeCareBookingStatus.PENDING_ASSIGNMENT,
  HomeCareBookingStatus.ASSIGNED,
  HomeCareBookingStatus.IN_PROGRESS,
]);

export function validateServiceDateInIst(serviceDate: string, now: Date = new Date()): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(serviceDate);
  if (!match) {
    throw AppError.validation('serviceDate must be in YYYY-MM-DD format', [
      { code: 'custom', path: ['serviceDate'], message: 'serviceDate must be in YYYY-MM-DD format' },
    ]);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw AppError.validation('serviceDate is not a valid calendar date', [
      { code: 'custom', path: ['serviceDate'], message: 'serviceDate is not a valid calendar date' },
    ]);
  }

  const parsedUtc = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(parsedUtc.getTime()) ||
    parsedUtc.getUTCFullYear() !== year ||
    parsedUtc.getUTCMonth() !== month - 1 ||
    parsedUtc.getUTCDate() !== day
  ) {
    throw AppError.validation('serviceDate is not a valid calendar date', [
      { code: 'custom', path: ['serviceDate'], message: 'serviceDate is not a valid calendar date' },
    ]);
  }

  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const todayIst = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
  if (serviceDate < todayIst) {
    throw AppError.validation(
      `serviceDate (${serviceDate}) cannot be in the past relative to Asia/Kolkata (${todayIst})`,
      [
        {
          code: 'custom',
          path: ['serviceDate'],
          message: 'serviceDate cannot be in the past (Asia/Kolkata IST)',
        },
      ]
    );
  }
}

export function addDaysToIsoDate(serviceDate: string, daysToAdd: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(serviceDate);
  if (!match) {
    throw AppError.validation('serviceDate must be in YYYY-MM-DD format', [
      { code: 'custom', path: ['serviceDate'], message: 'serviceDate must be in YYYY-MM-DD format' },
    ]);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, month - 1, day + daysToAdd));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

export function validateShiftStartTimeInIst(
  serviceDate: string,
  shiftType: HomeCareShiftType,
  now: Date = new Date()
): void {
  const { startDateTime } = getShiftWindow(serviceDate, shiftType);
  if (startDateTime.getTime() <= now.getTime()) {
    throw AppError.validation(
      'Selected home-care shift has already started or passed. Choose a future shift.',
      [
        {
          code: 'custom',
          path: ['serviceDate'],
          message: 'Selected shift must start in the future (Asia/Kolkata IST)',
        },
      ]
    );
  }
}

export function getShiftWindow(serviceDate: string, shiftType: HomeCareShiftType) {
  if (shiftType === HomeCareShiftType.MORNING) {
    return {
      startDateTime: new Date(`${serviceDate}T08:00:00.000+05:30`),
      endDateTime: new Date(`${serviceDate}T14:00:00.000+05:30`),
      shiftDisplay: { startTime: '08:00 AM', endTime: '02:00 PM', durationHours: 6 },
    };
  }
  if (shiftType === HomeCareShiftType.AFTERNOON) {
    return {
      startDateTime: new Date(`${serviceDate}T14:00:00.000+05:30`),
      endDateTime: new Date(`${serviceDate}T20:00:00.000+05:30`),
      shiftDisplay: { startTime: '02:00 PM', endTime: '08:00 PM', durationHours: 6 },
    };
  }
  // Midnight-crossing NIGHT shift: 20:00 IST on serviceDate to 08:00 IST on next calendar day (12 hours)
  const nextServiceDate = addDaysToIsoDate(serviceDate, 1);
  const start = new Date(`${serviceDate}T20:00:00.000+05:30`);
  const end = new Date(`${nextServiceDate}T08:00:00.000+05:30`);
  return {
    startDateTime: start,
    endDateTime: end,
    shiftDisplay: { startTime: '08:00 PM', endTime: '08:00 AM', durationHours: 12 },
  };
}

const BOOKING_STATUS_LABELS: Record<HomeCareBookingStatus, string> = {
  [HomeCareBookingStatus.PENDING_ASSIGNMENT]: 'Pending Assignment',
  [HomeCareBookingStatus.ASSIGNED]: 'Assigned',
  [HomeCareBookingStatus.IN_PROGRESS]: 'In Progress',
  [HomeCareBookingStatus.COMPLETED]: 'Completed',
  [HomeCareBookingStatus.CANCELLED]: 'Cancelled',
};

export class HomeCareService {
  static clearTestStore(): void {
    // Persistent storage is managed via prisma / injected test adapter
  }

  static mapEntityToResponse(entity: HomeCareBookingEntity): HomeCareBookingResponse {
    const { shiftDisplay } = getShiftWindow(entity.serviceDate, entity.shiftType);
    const isCancellable =
      entity.status === HomeCareBookingStatus.PENDING_ASSIGNMENT ||
      entity.status === HomeCareBookingStatus.ASSIGNED;

    return {
      id: entity.id,
      bookingReference: entity.bookingReference,
      patientId: entity.patientUserId,
      serviceType: entity.serviceType,
      serviceTypeLabel: String(entity.serviceType),
      shiftType: entity.shiftType,
      genderPreference: entity.genderPreference,
      familyMemberPresentAtNight: entity.familyMemberPresentAtNight,
      shiftTypeLabel: String(entity.shiftType),
      serviceDate: entity.serviceDate,
      startDateTime: entity.startDateTime.toISOString(),
      endDateTime: entity.endDateTime.toISOString(),
      shiftDisplay,
      address: {
        line: entity.addressLine,
        landmark: entity.landmark,
        city: entity.city,
        state: entity.state,
        pincode: entity.pincode,
      },
      patientNotes: entity.patientNotes,
      careRequirements: entity.careRequirements,
      status: entity.status,
      statusLabel: BOOKING_STATUS_LABELS[entity.status] || String(entity.status),
      cancellationReason: entity.cancellationReason,
      cancelledAt: entity.cancelledAt ? entity.cancelledAt.toISOString() : null,
      isCancellable,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  async createBooking(
    patientUserId: string,
    rawInput: CreateHomeCareBookingInput
  ): Promise<HomeCareBookingResponse> {
    if (!patientUserId || typeof patientUserId !== 'string' || patientUserId.trim().length === 0) {
      throw AppError.unauthorized(
        'Authenticated patient identity is required to create a home-care booking',
        ErrorCodes.UNAUTHORIZED
      );
    }

    const parsed = createBookingZodSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid home-care booking payload', parsed.error.issues);
    }
    const input = parsed.data;

    validateServiceDateInIst(input.serviceDate);
    validateShiftStartTimeInIst(input.serviceDate, input.shiftType);

    const id = crypto.randomUUID();
    const bookingReference = `NA-HC-${id.slice(0, 8).toUpperCase()}`;
    const { startDateTime, endDateTime } = getShiftWindow(input.serviceDate, input.shiftType);

    try {
      const created = await runSerializableTransaction(async (tx) => {
        await assertActivePatientConsent(
          tx,
          patientUserId,
          ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY
        );

        const existingBookings = await tx.homeCareBooking.findMany({
          where: {
            patientUserId,
            serviceDate: input.serviceDate,
            shiftType: input.shiftType,
            genderPreference: input.genderPreference,
            familyMemberPresentAtNight: input.shiftType === HomeCareShiftType.NIGHT ? true : null,
            familyPresenceConfirmedAt: input.shiftType === HomeCareShiftType.NIGHT ? new Date() : null,
            serviceType: input.serviceType,
          },
        });
        const hasActiveDuplicate = existingBookings.some((b) =>
          ACTIVE_BOOKING_STATUSES.has(b.status)
        );
        if (hasActiveDuplicate) {
          throw AppError.conflict(
            'Active home-care booking already exists for this patient, date, shift, and service type',
            ErrorCodes.DUPLICATE_BOOKING
          );
        }

        const record = await tx.homeCareBooking.create({
          data: {
            id,
            bookingReference,
            patientUserId,
            serviceType: input.serviceType,
            shiftType: input.shiftType,
            serviceDate: input.serviceDate,
            startDateTime,
            endDateTime,
            addressLine: input.address,
            landmark: input.landmark ?? null,
            city: input.city,
            state: input.state,
            pincode: input.pincode,
            patientNotes: input.patientNotes ?? null,
            careRequirements: input.careRequirements ?? null,
            status: HomeCareBookingStatus.PENDING_ASSIGNMENT,
            cancellationReason: null,
            cancelledAt: null,
          },
        });

        await auditService.record(
          {
            actorId: patientUserId,
            action: AuditAction.HOMECARE_BOOKING_CREATED,
            resourceType: 'HomeCareBooking',
            resourceId: record.id,
            details: {
              bookingReference: record.bookingReference,
              serviceType: record.serviceType,
              shiftType: record.shiftType,
              serviceDate: record.serviceDate,
            },
          },
          tx
        );

        return record;
      });

      return HomeCareService.mapEntityToResponse(created);
    } catch (err: unknown) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Active home-care booking already exists for this patient, date, shift, and service type',
          ErrorCodes.DUPLICATE_BOOKING
        );
      }
      throw err;
    }
  }

  async listPatientBookings(
    patientUserId: string,
    query: Record<string, unknown> = {}
  ): Promise<{
    items: HomeCareBookingResponse[];
    pagination: { limit: number; offset: number; total: number };
  }> {
    const { limit, offset } = parseBoundedPagination(query, 20, 50);
    const statusFilter =
      typeof query.status === 'string' &&
      Object.values(HomeCareBookingStatus).includes(query.status as HomeCareBookingStatus)
        ? (query.status as HomeCareBookingStatus)
        : undefined;

    const [entities, total] = await Promise.all([
      prisma.homeCareBooking.findMany({
        where: {
          patientUserId,
          ...(statusFilter ? { status: statusFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.homeCareBooking.count({
        where: {
          patientUserId,
          ...(statusFilter ? { status: statusFilter } : {}),
        },
      }),
    ]);

    return {
      items: entities.map((e) => HomeCareService.mapEntityToResponse(e)),
      pagination: { limit, offset, total },
    };
  }

  async getPatientBookingById(
    patientUserId: string,
    bookingId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareBookingResponse> {
    const entity = await prisma.homeCareBooking.findUnique({
      where: { id: bookingId },
    });
    if (!entity) {
      throw AppError.notFound('Home-care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (entity.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareBooking',
        resourceId: bookingId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'CROSS_PATIENT_BOOKING_READ_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: booking belongs to another patient',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    return HomeCareService.mapEntityToResponse(entity);
  }

  async cancelPatientBooking(
    patientUserId: string,
    bookingId: string,
    rawBody: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareBookingResponse> {
    const parsed = cancelBookingZodSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid cancellation payload', parsed.error.issues);
    }

    const existing = await prisma.homeCareBooking.findUnique({
      where: { id: bookingId },
    });
    if (!existing) {
      throw AppError.notFound('Home-care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (existing.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareBooking',
        resourceId: bookingId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'CROSS_PATIENT_BOOKING_CANCEL_BLOCKED' },
      });
      throw AppError.forbidden(
        'Access forbidden: booking belongs to another patient',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const now = new Date();
    try {
      const updated = await runSerializableTransaction(async (tx) => {
        const currentBooking = await tx.homeCareBooking.findUnique({
          where: { id: bookingId },
        });
        if (!currentBooking) {
          throw AppError.notFound('Home-care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (
          currentBooking.status !== HomeCareBookingStatus.PENDING_ASSIGNMENT &&
          currentBooking.status !== HomeCareBookingStatus.ASSIGNED
        ) {
          throw AppError.conflict(
            `Cannot cancel booking in status ${currentBooking.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const activeAssignments = await tx.homeCareAssignment.findMany({
          where: { bookingId },
        });

        for (const assignment of activeAssignments) {
          if (
            assignment.status === HomeCareAssignmentStatus.IN_PROGRESS ||
            assignment.status === HomeCareAssignmentStatus.COMPLETED
          ) {
            throw AppError.conflict(
              `Cannot cancel booking: assignment is already ${assignment.status}`,
              ErrorCodes.CONFLICT
            );
          }

          if (
            assignment.status === HomeCareAssignmentStatus.OFFERED ||
            assignment.status === HomeCareAssignmentStatus.ACCEPTED
          ) {
            const attendance = await tx.homeCareAttendance.findUnique({
              where: { assignmentId: assignment.id },
            });
            if (attendance) {
              if (attendance.status !== ShiftAttendanceStatus.PENDING_START) {
                throw AppError.conflict(
                  `Cannot cancel booking: shift attendance is already ${attendance.status}`,
                  ErrorCodes.CONFLICT
                );
              }
              if (
                attendance.startOtpHash !== null ||
                attendance.startOtpExpiresAt !== null ||
                attendance.endOtpHash !== null ||
                attendance.endOtpExpiresAt !== null
              ) {
                await tx.homeCareAttendance.update({
                  where: { assignmentId: assignment.id },
                  data: {
                    startOtpHash: null,
                    startOtpExpiresAt: null,
                    endOtpHash: null,
                    endOtpExpiresAt: null,
                  },
                });
              }
            }

            await tx.homeCareAssignment.update({
              where: { id: assignment.id },
              data: { status: HomeCareAssignmentStatus.CANCELLED },
            });
            await tx.staffAvailability.update({
              where: { id: assignment.availabilityId },
              data: { status: StaffAvailabilityStatus.AVAILABLE },
            });
          }
        }

        const cancelledBooking = await tx.homeCareBooking.update({
          where: { id: bookingId },
          data: {
            status: HomeCareBookingStatus.CANCELLED,
            cancellationReason: parsed.data.reason,
            cancelledAt: now,
          },
        });

        await auditService.record(
          {
            actorId: patientUserId,
            action: AuditAction.HOMECARE_BOOKING_CANCELLED,
            resourceType: 'HomeCareBooking',
            resourceId: bookingId,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: { previousStatus: currentBooking.status },
          },
          tx
        );

        return cancelledBooking;
      });

      return HomeCareService.mapEntityToResponse(updated);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Booking cancellation conflict: booking was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }
}

export const homeCareService = new HomeCareService();
