import crypto from 'crypto';
import { z } from 'zod';
import {
  AuditAction,
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
  ShiftAttendanceStatus,
  StaffAvailabilityStatus,
} from '@prisma/client';
import type { CreateHomeCareBookingInput, HomeCareBookingResponse } from './home-care.types.js';
import {
  prisma,
  runSerializableTransaction,
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
  type HomeCareBookingEntity,
} from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { parseBoundedPagination } from '../../common/types/common.types.js';

const createBookingZodSchema = z
  .object({
    serviceType: z.nativeEnum(HomeCareServiceType),
    shiftType: z.nativeEnum(HomeCareShiftType),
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
  .strict();

const cancelBookingZodSchema = z
  .object({
    reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
  })
  .strict();

function getShiftWindow(serviceDate: string, shiftType: HomeCareShiftType) {
  if (shiftType === HomeCareShiftType.MORNING) {
    return {
      startDateTime: new Date(`${serviceDate}T08:00:00.000Z`),
      endDateTime: new Date(`${serviceDate}T14:00:00.000Z`),
      shiftDisplay: { startTime: '08:00 AM', endTime: '02:00 PM', durationHours: 6 },
    };
  }
  if (shiftType === HomeCareShiftType.AFTERNOON) {
    return {
      startDateTime: new Date(`${serviceDate}T14:00:00.000Z`),
      endDateTime: new Date(`${serviceDate}T20:00:00.000Z`),
      shiftDisplay: { startTime: '02:00 PM', endTime: '08:00 PM', durationHours: 6 },
    };
  }
  const start = new Date(`${serviceDate}T20:00:00.000Z`);
  const end = new Date(start.getTime() + 12 * 60 * 60 * 1000);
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
    const parsed = createBookingZodSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid home-care booking payload', parsed.error.issues);
    }
    const input = parsed.data;

    const id = crypto.randomUUID();
    const bookingReference = `NA-HC-${id.slice(0, 8).toUpperCase()}`;
    const { startDateTime, endDateTime } = getShiftWindow(input.serviceDate, input.shiftType);

    const created = await prisma.$transaction(async (tx) => {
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
