import crypto from 'crypto';
import {
  AuditAction,
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  ShiftAttendanceStatus,
} from '@prisma/client';
import {
  prisma,
  isUsingTestAdapter,
  runSerializableTransaction,
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
} from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { cryptoUtil } from '../../common/utils/crypto.util.js';
import { env, isStagingOrProductionEnv } from '../../config/env.js';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

export class HomeCareAttendanceService {
  static clearTestStore(): void {
    // Persistent storage is managed via prisma / injected test adapter
  }

  private getEffectiveOtpProvider(): string {
    if (process.env.SMS_OTP_PROVIDER) {
      return process.env.SMS_OTP_PROVIDER.trim();
    }
    if (!isStagingOrProductionEnv(env.NODE_ENV) && (env.NODE_ENV === 'test' || isUsingTestAdapter())) {
      return 'TEST_HARNESS';
    }
    return 'DISABLED';
  }

  private assertOtpProviderAvailable(): string {
    const provider = this.getEffectiveOtpProvider();
    // Only the explicit test harness is implemented in this service today.
    // A configured provider name alone is not proof that an SMS was delivered.
    // Fail closed until a real, supported gateway adapter is wired and tested.
    if (provider !== 'TEST_HARNESS' || isStagingOrProductionEnv(env.NODE_ENV)) {
      throw AppError.serviceUnavailable(
        'SMS OTP delivery is unavailable. A supported SMS gateway adapter must be configured before OTP requests can be accepted.',
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }
    return provider;
  }

  async requestStartOtp(staffUserId: string, assignmentId: string) {
    const provider = this.assertOtpProviderAvailable();

    const assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment) {
      throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (assignment.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareAttendance',
        resourceId: assignmentId,
        details: { reason: 'CROSS_STAFF_START_OTP_REQUEST_BLOCKED' },
      });
      throw AppError.forbidden(
        'Staff member is not assigned to this shift',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const otp = String(100000 + crypto.randomInt(900000));
    const otpHash = cryptoUtil.hashOtp(otp, `start:${assignmentId}`);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    try {
      await runSerializableTransaction(async (tx) => {
        const currentAssignment = await tx.homeCareAssignment.findUnique({
          where: { id: assignmentId },
        });
        if (!currentAssignment) {
          throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (currentAssignment.staffUserId !== staffUserId) {
          throw AppError.forbidden(
            'Staff member is not assigned to this shift',
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          );
        }
        if (currentAssignment.status !== HomeCareAssignmentStatus.ACCEPTED) {
          if (currentAssignment.status === HomeCareAssignmentStatus.OFFERED) {
            throw AppError.badRequest(
              'Assignment must be ACCEPTED before requesting Start OTP',
              ErrorCodes.BAD_REQUEST
            );
          }
          throw AppError.conflict(
            `Cannot request Start OTP when assignment is in status ${currentAssignment.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const currentBooking = await tx.homeCareBooking.findUnique({
          where: { id: currentAssignment.bookingId },
        });
        if (!currentBooking || currentBooking.status !== HomeCareBookingStatus.ASSIGNED) {
          throw AppError.conflict(
            `Cannot request Start OTP when booking is in status ${currentBooking?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        const existing = await tx.homeCareAttendance.findUnique({
          where: { assignmentId },
        });

        if (existing) {
          if (existing.status !== ShiftAttendanceStatus.PENDING_START) {
            throw AppError.conflict(
              `Cannot request Start OTP when attendance is in status ${existing.status}`,
              ErrorCodes.CONFLICT
            );
          }
          await tx.homeCareAttendance.update({
            where: { assignmentId },
            data: {
              startOtpHash: otpHash,
              startOtpExpiresAt: expiresAt,
            },
          });
        } else {
          await tx.homeCareAttendance.create({
            data: {
              assignmentId,
              staffUserId,
              status: ShiftAttendanceStatus.PENDING_START,
              startOtpHash: otpHash,
              startOtpExpiresAt: expiresAt,
              endOtpHash: null,
              endOtpExpiresAt: null,
              startedAt: null,
              completedAt: null,
            },
          });
        }
      });
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Start OTP request conflict: attendance or assignment was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }

    const isTestHarness = !isStagingOrProductionEnv(env.NODE_ENV) && provider === 'TEST_HARNESS';

    return {
      assignmentId,
      otpSent: !isTestHarness,
      otpProviderStatus: provider,
      ...(isTestHarness ? { testOtp: otp } : {}),
    };
  }

  async verifyStartOtp(staffUserId: string, assignmentId: string, otp: string) {
    const record = await prisma.homeCareAttendance.findUnique({
      where: { assignmentId },
    });
    if (!record) {
      throw AppError.badRequest(
        'No pending Start OTP request found for this assignment',
        ErrorCodes.BAD_REQUEST
      );
    }
    if (record.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareAttendance',
        resourceId: record.id,
        details: { reason: 'CROSS_STAFF_START_OTP_VERIFY_BLOCKED' },
      });
      throw AppError.forbidden(
        'Staff member is not assigned to this shift',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const now = new Date();
    try {
      const updated = await runSerializableTransaction(async (tx) => {
        const currentRecord = await tx.homeCareAttendance.findUnique({
          where: { assignmentId },
        });
        if (!currentRecord) {
          throw AppError.badRequest(
            'No pending Start OTP request found for this assignment',
            ErrorCodes.BAD_REQUEST
          );
        }
        if (currentRecord.staffUserId !== staffUserId) {
          throw AppError.forbidden(
            'Staff member is not assigned to this shift',
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          );
        }
        if (currentRecord.status !== ShiftAttendanceStatus.PENDING_START) {
          throw AppError.conflict(
            `Shift attendance cannot be started from status ${currentRecord.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const currentAssignment = await tx.homeCareAssignment.findUnique({
          where: { id: assignmentId },
        });
        if (!currentAssignment) {
          throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (currentAssignment.status !== HomeCareAssignmentStatus.ACCEPTED) {
          throw AppError.conflict(
            `Shift cannot be started when assignment is in status ${currentAssignment.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const currentBooking = await tx.homeCareBooking.findUnique({
          where: { id: currentAssignment.bookingId },
        });
        if (!currentBooking || currentBooking.status !== HomeCareBookingStatus.ASSIGNED) {
          throw AppError.conflict(
            `Shift cannot be started when booking is in status ${currentBooking?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        if (!currentRecord.startOtpHash || !currentRecord.startOtpExpiresAt) {
          throw AppError.badRequest(
            'No pending Start OTP request found for this assignment',
            ErrorCodes.BAD_REQUEST
          );
        }
        if (currentRecord.startOtpExpiresAt.getTime() < Date.now()) {
          throw AppError.badRequest('Start OTP has expired', ErrorCodes.BAD_REQUEST);
        }
        if (
          !otp ||
          !cryptoUtil.verifyOtpHash(String(otp), `start:${assignmentId}`, currentRecord.startOtpHash)
        ) {
          throw AppError.badRequest('Invalid Start OTP', ErrorCodes.BAD_REQUEST);
        }

        const att = await tx.homeCareAttendance.update({
          where: { assignmentId },
          data: {
            status: ShiftAttendanceStatus.IN_PROGRESS,
            startOtpHash: null,
            startOtpExpiresAt: null,
            startedAt: now,
          },
        });

        await tx.homeCareAssignment.update({
          where: { id: assignmentId },
          data: { status: HomeCareAssignmentStatus.IN_PROGRESS },
        });

        await tx.homeCareBooking.update({
          where: { id: currentAssignment.bookingId },
          data: { status: HomeCareBookingStatus.IN_PROGRESS },
        });

        await auditService.record(
          {
            actorId: staffUserId,
            action: AuditAction.HOMECARE_SHIFT_STARTED,
            resourceType: 'HomeCareAttendance',
            resourceId: att.id,
            details: { assignmentId },
          },
          tx
        );

        return att;
      });

      return {
        id: updated.id,
        assignmentId,
        status: updated.status,
        startedAt: updated.startedAt ? updated.startedAt.toISOString() : null,
      };
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Shift start conflict: assignment or booking was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  async requestEndOtp(staffUserId: string, assignmentId: string) {
    const provider = this.assertOtpProviderAvailable();

    const record = await prisma.homeCareAttendance.findUnique({
      where: { assignmentId },
    });
    if (!record) {
      throw AppError.badRequest('Shift attendance has not been started', ErrorCodes.BAD_REQUEST);
    }
    if (record.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareAttendance',
        resourceId: record.id,
        details: { reason: 'CROSS_STAFF_END_OTP_REQUEST_BLOCKED' },
      });
      throw AppError.forbidden(
        'Staff member is not assigned to this shift',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const otp = String(100000 + crypto.randomInt(900000));
    const otpHash = cryptoUtil.hashOtp(otp, `end:${assignmentId}`);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    try {
      await runSerializableTransaction(async (tx) => {
        const currentRecord = await tx.homeCareAttendance.findUnique({
          where: { assignmentId },
        });
        if (!currentRecord) {
          throw AppError.badRequest('Shift attendance has not been started', ErrorCodes.BAD_REQUEST);
        }
        if (currentRecord.staffUserId !== staffUserId) {
          throw AppError.forbidden(
            'Staff member is not assigned to this shift',
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          );
        }
        if (currentRecord.status !== ShiftAttendanceStatus.IN_PROGRESS) {
          throw AppError.badRequest(
            'Shift must be IN_PROGRESS to request End OTP',
            ErrorCodes.BAD_REQUEST
          );
        }

        const currentAssignment = await tx.homeCareAssignment.findUnique({
          where: { id: assignmentId },
        });
        if (!currentAssignment || currentAssignment.status !== HomeCareAssignmentStatus.IN_PROGRESS) {
          throw AppError.conflict(
            `Cannot request End OTP when assignment is in status ${currentAssignment?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        const currentBooking = await tx.homeCareBooking.findUnique({
          where: { id: currentAssignment.bookingId },
        });
        if (!currentBooking || currentBooking.status !== HomeCareBookingStatus.IN_PROGRESS) {
          throw AppError.conflict(
            `Cannot request End OTP when booking is in status ${currentBooking?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        await tx.homeCareAttendance.update({
          where: { assignmentId },
          data: {
            endOtpHash: otpHash,
            endOtpExpiresAt: expiresAt,
          },
        });
      });
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'End OTP request conflict: attendance or assignment was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }

    const isTestHarness = !isStagingOrProductionEnv(env.NODE_ENV) && provider === 'TEST_HARNESS';

    return {
      assignmentId,
      otpSent: !isTestHarness,
      otpProviderStatus: provider,
      ...(isTestHarness ? { testOtp: otp } : {}),
    };
  }

  async verifyEndOtp(staffUserId: string, assignmentId: string, otp: string) {
    const record = await prisma.homeCareAttendance.findUnique({
      where: { assignmentId },
    });
    if (!record) {
      throw AppError.badRequest('No active shift attendance found', ErrorCodes.BAD_REQUEST);
    }
    if (record.staffUserId !== staffUserId) {
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'HomeCareAttendance',
        resourceId: record.id,
        details: { reason: 'CROSS_STAFF_END_OTP_VERIFY_BLOCKED' },
      });
      throw AppError.forbidden(
        'Staff member is not assigned to this shift',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const now = new Date();
    try {
      const updated = await runSerializableTransaction(async (tx) => {
        const currentRecord = await tx.homeCareAttendance.findUnique({
          where: { assignmentId },
        });
        if (!currentRecord) {
          throw AppError.badRequest('No active shift attendance found', ErrorCodes.BAD_REQUEST);
        }
        if (currentRecord.staffUserId !== staffUserId) {
          throw AppError.forbidden(
            'Staff member is not assigned to this shift',
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          );
        }
        if (currentRecord.status === ShiftAttendanceStatus.PENDING_START) {
          throw AppError.badRequest(
            'Shift must be IN_PROGRESS to verify End OTP',
            ErrorCodes.BAD_REQUEST
          );
        }
        if (currentRecord.status !== ShiftAttendanceStatus.IN_PROGRESS) {
          throw AppError.conflict(
            `Shift attendance cannot be completed from status ${currentRecord.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const currentAssignment = await tx.homeCareAssignment.findUnique({
          where: { id: assignmentId },
        });
        if (!currentAssignment) {
          throw AppError.notFound('Assignment not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (currentAssignment.status !== HomeCareAssignmentStatus.IN_PROGRESS) {
          throw AppError.conflict(
            `Shift cannot be completed when assignment is in status ${currentAssignment.status}`,
            ErrorCodes.CONFLICT
          );
        }

        const currentBooking = await tx.homeCareBooking.findUnique({
          where: { id: currentAssignment.bookingId },
        });
        if (!currentBooking || currentBooking.status !== HomeCareBookingStatus.IN_PROGRESS) {
          throw AppError.conflict(
            `Shift cannot be completed when booking is in status ${currentBooking?.status ?? 'UNKNOWN'}`,
            ErrorCodes.CONFLICT
          );
        }

        if (!currentRecord.endOtpHash || !currentRecord.endOtpExpiresAt) {
          throw AppError.badRequest('No pending End OTP request found', ErrorCodes.BAD_REQUEST);
        }
        if (currentRecord.endOtpExpiresAt.getTime() < Date.now()) {
          throw AppError.badRequest('End OTP has expired', ErrorCodes.BAD_REQUEST);
        }
        if (
          !otp ||
          !cryptoUtil.verifyOtpHash(String(otp), `end:${assignmentId}`, currentRecord.endOtpHash)
        ) {
          throw AppError.badRequest('Invalid End OTP', ErrorCodes.BAD_REQUEST);
        }

        const att = await tx.homeCareAttendance.update({
          where: { assignmentId },
          data: {
            status: ShiftAttendanceStatus.COMPLETED,
            endOtpHash: null,
            endOtpExpiresAt: null,
            completedAt: now,
          },
        });

        await tx.homeCareAssignment.update({
          where: { id: assignmentId },
          data: { status: HomeCareAssignmentStatus.COMPLETED },
        });

        await tx.homeCareBooking.update({
          where: { id: currentAssignment.bookingId },
          data: { status: HomeCareBookingStatus.COMPLETED },
        });

        await auditService.record(
          {
            actorId: staffUserId,
            action: AuditAction.HOMECARE_SHIFT_COMPLETED,
            resourceType: 'HomeCareAttendance',
            resourceId: att.id,
            details: { assignmentId },
          },
          tx
        );

        return att;
      });

      return {
        id: updated.id,
        assignmentId,
        status: updated.status,
        startedAt: updated.startedAt ? updated.startedAt.toISOString() : null,
        completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
      };
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Shift completion conflict: assignment or booking was modified concurrently',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }
}

export const homeCareAttendanceService = new HomeCareAttendanceService();
