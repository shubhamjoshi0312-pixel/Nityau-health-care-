import crypto from 'node:crypto';
import {
  AuditAction,
  HomeCareAttendanceStatus,
  HomeCareBookingStatus,
  HomeCareOtpPurpose,
} from '@prisma/client';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { logger } from '../../common/utils/logger.util.js';
import { env } from '../../config/env.js';
import { HomeCareService } from '../home-care/home-care.service.js';
import { HomeCareAssignmentService } from '../home-care-assignment/home-care-assignment.service.js';
import { patientService } from '../patient/patient.service.js';
import {
  HomeCareAttendanceResponse,
  PatientShiftOtpResponse,
  ShiftOtpRequestResponse,
  VerifyOtpInput,
} from './home-care-attendance.types.js';

export class HomeCareAttendanceService {
  /**
   * In-memory test stores used ONLY when database is offline in development / test environments.
   * Production paths strictly reject disconnected database states.
   */
  private static testOtpStore: Map<string, any> = new Map();
  private static testAttendanceStore: Map<string, any> = new Map();

  static clearTestStore(): void {
    HomeCareAttendanceService.testOtpStore.clear();
    HomeCareAttendanceService.testAttendanceStore.clear();
  }

  static getTestOtpStore(): Map<string, any> {
    return HomeCareAttendanceService.testOtpStore;
  }

  static getTestAttendanceStore(): Map<string, any> {
    return HomeCareAttendanceService.testAttendanceStore;
  }

  /**
   * Production guard: strictly forbids fallback execution when running in production
   */
  private ensureDatabaseConnectionIfProduction(): void {
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error(
        'CRITICAL: Cannot execute home care attendance operation in production without active PostgreSQL connection.'
      );
      throw new AppError(
        'Database service is currently unavailable. Please try again shortly.',
        503,
        ErrorCodes.DATABASE_UNAVAILABLE
      );
    }
  }

  static getStatusLabel(status: HomeCareAttendanceStatus): string {
    switch (status) {
      case HomeCareAttendanceStatus.PENDING:
        return 'Pending Shift Start';
      case HomeCareAttendanceStatus.IN_PROGRESS:
        return 'Duty In Progress';
      case HomeCareAttendanceStatus.COMPLETED:
        return 'Duty Completed';
      case HomeCareAttendanceStatus.CANCELLED:
        return 'Duty Cancelled';
      default:
        return status;
    }
  }

  /**
   * Secure cryptographic OTP hashing with booking salt
   */
  static hashOtp(otp: string, bookingId: string): string {
    return crypto
      .createHash('sha256')
      .update(`${otp}:${bookingId}:nityaayu-salt`)
      .digest('hex');
  }

  /**
   * Staff requests Start Shift OTP (OTP generated for patient verification)
   */
  async requestStartOtp(
    assignmentId: string,
    staffUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<ShiftOtpRequestResponse> {
    this.ensureDatabaseConnectionIfProduction();

    // 1. Resolve assignment and verify staff ownership
    const { assignment, booking } = await this.resolveAssignmentAndBooking(
      assignmentId,
      staffUserId
    );

    if (assignment.status !== 'ACCEPTED') {
      throw AppError.badRequest(
        `Cannot start shift for assignment in "${assignment.status}" status. Only accepted assignments can begin shift.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    if (booking.status === HomeCareBookingStatus.IN_PROGRESS) {
      throw AppError.conflict(
        'Shift has already started and is in progress.',
        ErrorCodes.CONFLICT
      );
    }

    if (booking.status === HomeCareBookingStatus.COMPLETED) {
      throw AppError.badRequest(
        'Shift has already been completed.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (booking.status === HomeCareBookingStatus.CANCELLED) {
      throw AppError.badRequest(
        'Booking has been cancelled.',
        ErrorCodes.BAD_REQUEST
      );
    }

    // 2. Early start check (allow up to 15 mins early in production)
    if (env.NODE_ENV === 'production') {
      const now = Date.now();
      const scheduledStart = new Date(booking.startDateTime).getTime();
      const fifteenMinsMs = 15 * 60 * 1000;
      if (now < scheduledStart - fifteenMinsMs) {
        throw AppError.badRequest(
          'Shift cannot be started more than 15 minutes prior to scheduled start time.',
          ErrorCodes.BAD_REQUEST
        );
      }
    }

    // 3. Generate cryptographically secure 6-digit numeric OTP
    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHashed = HomeCareAttendanceService.hashOtp(rawOtp, booking.id);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes max
    const maxAttempts = 5;

    if (!isDatabaseConnected()) {
      // Invalidate existing active START OTPs in test store
      for (const [id, otpRec] of HomeCareAttendanceService.testOtpStore.entries()) {
        if (
          otpRec.assignmentId === assignmentId &&
          otpRec.purpose === HomeCareOtpPurpose.START &&
          !otpRec.consumedAt
        ) {
          otpRec.consumedAt = new Date();
          HomeCareAttendanceService.testOtpStore.set(id, otpRec);
        }
      }

      const otpId = `otp-start-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      HomeCareAttendanceService.testOtpStore.set(otpId, {
        id: otpId,
        bookingId: booking.id,
        assignmentId,
        purpose: HomeCareOtpPurpose.START,
        otpHashed,
        rawOtp, // Available in test store for testing
        expiresAt,
        attemptCount: 0,
        maxAttempts,
        consumedAt: null,
        createdAt: new Date(),
      });

      // Update booking to ARRIVING if still ACCEPTED
      if (booking.status === HomeCareBookingStatus.ACCEPTED) {
        booking.status = HomeCareBookingStatus.ARRIVING;
      }
    } else {
      // Production database handling
      // Invalidate existing unconsumed start OTPs
      await prisma.homeCareShiftOtp.updateMany({
        where: {
          assignmentId,
          purpose: HomeCareOtpPurpose.START,
          consumedAt: null,
        },
        data: {
          consumedAt: new Date(),
        },
      });

      await prisma.homeCareShiftOtp.create({
        data: {
          bookingId: booking.id,
          assignmentId,
          purpose: HomeCareOtpPurpose.START,
          otpHashed,
          expiresAt,
          maxAttempts,
        },
      });

      if (booking.status === HomeCareBookingStatus.ACCEPTED) {
        await prisma.homeCareBooking.update({
          where: { id: booking.id },
          data: { status: HomeCareBookingStatus.ARRIVING },
        });
      }
    }

    // Audit Event: HOME_CARE_START_OTP_REQUESTED (Zero credentials or raw OTP in logs)
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_START_OTP_REQUESTED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        assignmentId,
        bookingId: booking.id,
        purpose: HomeCareOtpPurpose.START,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return {
      assignmentId,
      bookingId: booking.id,
      purpose: HomeCareOtpPurpose.START,
      expiresAt: expiresAt.toISOString(),
      maxAttempts,
      message:
        'Start OTP generated. Provide the 6-digit code received from patient to begin shift.',
      testOtp: env.NODE_ENV !== 'production' ? rawOtp : undefined,
    };
  }

  /**
   * Staff verifies Start Shift OTP given by patient
   */
  async verifyStartOtp(
    assignmentId: string,
    staffUserId: string,
    input: VerifyOtpInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareAttendanceResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const { booking } = await this.resolveAssignmentAndBooking(
      assignmentId,
      staffUserId
    );

    if (booking.status === HomeCareBookingStatus.IN_PROGRESS) {
      throw AppError.conflict(
        'Shift has already started and is currently in progress.',
        ErrorCodes.CONFLICT
      );
    }

    if (booking.status === HomeCareBookingStatus.COMPLETED) {
      throw AppError.badRequest(
        'Shift has already been completed.',
        ErrorCodes.BAD_REQUEST
      );
    }

    const now = new Date();
    const inputHash = HomeCareAttendanceService.hashOtp(input.otp, booking.id);

    if (!isDatabaseConnected()) {
      // Find active unconsumed START OTP in test store
      const activeOtp = Array.from(HomeCareAttendanceService.testOtpStore.values()).find(
        (o) =>
          o.assignmentId === assignmentId &&
          o.purpose === HomeCareOtpPurpose.START &&
          !o.consumedAt
      );

      if (!activeOtp) {
        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_START_OTP_FAILED,
          booking.id,
          assignmentId,
          'NO_ACTIVE_OTP',
          clientContext
        );
        throw AppError.badRequest(
          'No active Start OTP found or OTP has already been consumed. Please request a new OTP.',
          ErrorCodes.BAD_REQUEST
        );
      }

      // Expiration check
      if (now > new Date(activeOtp.expiresAt)) {
        activeOtp.consumedAt = now;
        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_START_OTP_FAILED,
          booking.id,
          assignmentId,
          'EXPIRED',
          clientContext
        );
        throw AppError.badRequest(
          'Start OTP has expired. Please request a new OTP.',
          ErrorCodes.BAD_REQUEST
        );
      }

      // Attempt limit check
      if (activeOtp.attemptCount >= activeOtp.maxAttempts) {
        activeOtp.consumedAt = now;
        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_START_OTP_FAILED,
          booking.id,
          assignmentId,
          'MAX_ATTEMPTS_EXCEEDED',
          clientContext
        );
        throw AppError.badRequest(
          'Maximum OTP verification attempts exceeded. Please request a new OTP.',
          ErrorCodes.BAD_REQUEST
        );
      }

      // Hash comparison
      if (activeOtp.otpHashed !== inputHash) {
        activeOtp.attemptCount += 1;
        const remaining = activeOtp.maxAttempts - activeOtp.attemptCount;
        if (remaining <= 0) {
          activeOtp.consumedAt = now;
        }

        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_START_OTP_FAILED,
          booking.id,
          assignmentId,
          `INVALID_OTP_REMAINING_${remaining}`,
          clientContext
        );

        throw AppError.badRequest(
          `Invalid Start OTP. ${remaining > 0 ? `${remaining} attempts remaining.` : 'Maximum attempts exceeded.'}`,
          ErrorCodes.BAD_REQUEST
        );
      }

      // Consume OTP
      activeOtp.consumedAt = now;

      // Update booking to IN_PROGRESS
      booking.status = HomeCareBookingStatus.IN_PROGRESS;

      // Create attendance in test store
      const attendanceId = `att-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const attendanceRecord = {
        id: attendanceId,
        bookingId: booking.id,
        assignmentId,
        staffUserId,
        scheduledStartAt: booking.startDateTime,
        scheduledEndAt: booking.endDateTime,
        actualStartAt: now,
        actualEndAt: null,
        status: HomeCareAttendanceStatus.IN_PROGRESS,
        createdAt: now,
        updatedAt: now,
      };
      HomeCareAttendanceService.testAttendanceStore.set(attendanceId, attendanceRecord);

      // Audit Events
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_START_OTP_VERIFIED,
        resourceType: 'HomeCareBooking',
        resourceId: booking.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { assignmentId, bookingId: booking.id },
      });

      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_SHIFT_STARTED,
        resourceType: 'HomeCareAttendance',
        resourceId: attendanceId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { assignmentId, bookingId: booking.id, actualStartAt: now.toISOString() },
      });

      return this.mapAttendanceToResponse(attendanceRecord, booking);
    }

    // Production database atomic execution
    const activeOtp = await prisma.homeCareShiftOtp.findFirst({
      where: {
        assignmentId,
        purpose: HomeCareOtpPurpose.START,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!activeOtp) {
      throw AppError.badRequest(
        'No active Start OTP found. Please request a new OTP.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (now > activeOtp.expiresAt) {
      await prisma.homeCareShiftOtp.update({
        where: { id: activeOtp.id },
        data: { consumedAt: now },
      });
      throw AppError.badRequest(
        'Start OTP has expired. Please request a new OTP.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (activeOtp.attemptCount >= activeOtp.maxAttempts) {
      await prisma.homeCareShiftOtp.update({
        where: { id: activeOtp.id },
        data: { consumedAt: now },
      });
      throw AppError.badRequest(
        'Maximum OTP verification attempts exceeded. Please request a new OTP.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (activeOtp.otpHashed !== inputHash) {
      const updatedOtp = await prisma.homeCareShiftOtp.update({
        where: { id: activeOtp.id },
        data: {
          attemptCount: { increment: 1 },
        },
      });

      const remaining = activeOtp.maxAttempts - updatedOtp.attemptCount;
      if (remaining <= 0) {
        await prisma.homeCareShiftOtp.update({
          where: { id: activeOtp.id },
          data: { consumedAt: now },
        });
      }

      throw AppError.badRequest(
        `Invalid Start OTP. ${remaining > 0 ? `${remaining} attempts remaining.` : 'Maximum attempts exceeded.'}`,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Atomic conditional consume for concurrency safety
    const consumeResult = await prisma.homeCareShiftOtp.updateMany({
      where: {
        id: activeOtp.id,
        consumedAt: null,
      },
      data: {
        consumedAt: now,
      },
    });

    if (consumeResult.count === 0) {
      throw AppError.conflict(
        'Start OTP has already been verified.',
        ErrorCodes.CONFLICT
      );
    }

    // Update booking to IN_PROGRESS
    await prisma.homeCareBooking.update({
      where: { id: booking.id },
      data: { status: HomeCareBookingStatus.IN_PROGRESS },
    });

    // Create attendance record
    const attendance = await prisma.homeCareAttendance.create({
      data: {
        bookingId: booking.id,
        assignmentId,
        staffUserId,
        scheduledStartAt: booking.startDateTime,
        scheduledEndAt: booking.endDateTime,
        actualStartAt: now,
        status: HomeCareAttendanceStatus.IN_PROGRESS,
      },
      include: {
        booking: true,
      },
    });

    // Audit Events
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_START_OTP_VERIFIED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { assignmentId, bookingId: booking.id },
    });

    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_SHIFT_STARTED,
      resourceType: 'HomeCareAttendance',
      resourceId: attendance.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { assignmentId, bookingId: booking.id, actualStartAt: now.toISOString() },
    });

    return this.mapAttendanceToResponse(attendance, booking);
  }

  /**
   * Staff requests End Shift OTP
   */
  async requestEndOtp(
    assignmentId: string,
    staffUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<ShiftOtpRequestResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const { booking } = await this.resolveAssignmentAndBooking(
      assignmentId,
      staffUserId
    );

    if (booking.status !== HomeCareBookingStatus.IN_PROGRESS) {
      throw AppError.badRequest(
        `Cannot request End OTP for shift with status "${booking.status}". Shift must be IN_PROGRESS.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHashed = HomeCareAttendanceService.hashOtp(rawOtp, booking.id);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const maxAttempts = 5;

    if (!isDatabaseConnected()) {
      // Invalidate existing active END OTPs in test store
      for (const [id, otpRec] of HomeCareAttendanceService.testOtpStore.entries()) {
        if (
          otpRec.assignmentId === assignmentId &&
          otpRec.purpose === HomeCareOtpPurpose.END &&
          !otpRec.consumedAt
        ) {
          otpRec.consumedAt = new Date();
          HomeCareAttendanceService.testOtpStore.set(id, otpRec);
        }
      }

      const otpId = `otp-end-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      HomeCareAttendanceService.testOtpStore.set(otpId, {
        id: otpId,
        bookingId: booking.id,
        assignmentId,
        purpose: HomeCareOtpPurpose.END,
        otpHashed,
        rawOtp,
        expiresAt,
        attemptCount: 0,
        maxAttempts,
        consumedAt: null,
        createdAt: new Date(),
      });
    } else {
      await prisma.homeCareShiftOtp.updateMany({
        where: {
          assignmentId,
          purpose: HomeCareOtpPurpose.END,
          consumedAt: null,
        },
        data: {
          consumedAt: new Date(),
        },
      });

      await prisma.homeCareShiftOtp.create({
        data: {
          bookingId: booking.id,
          assignmentId,
          purpose: HomeCareOtpPurpose.END,
          otpHashed,
          expiresAt,
          maxAttempts,
        },
      });
    }

    // Audit Event: HOME_CARE_END_OTP_REQUESTED
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_END_OTP_REQUESTED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        assignmentId,
        bookingId: booking.id,
        purpose: HomeCareOtpPurpose.END,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return {
      assignmentId,
      bookingId: booking.id,
      purpose: HomeCareOtpPurpose.END,
      expiresAt: expiresAt.toISOString(),
      maxAttempts,
      message:
        'End OTP generated. Enter the 6-digit completion code received from patient to complete duty.',
      testOtp: env.NODE_ENV !== 'production' ? rawOtp : undefined,
    };
  }

  /**
   * Staff verifies End Shift OTP
   */
  async verifyEndOtp(
    assignmentId: string,
    staffUserId: string,
    input: VerifyOtpInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareAttendanceResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const { booking } = await this.resolveAssignmentAndBooking(
      assignmentId,
      staffUserId
    );

    if (booking.status === HomeCareBookingStatus.COMPLETED) {
      throw AppError.conflict(
        'Shift has already been completed.',
        ErrorCodes.CONFLICT
      );
    }

    if (booking.status !== HomeCareBookingStatus.IN_PROGRESS) {
      throw AppError.badRequest(
        `Cannot complete shift with status "${booking.status}". Shift must be IN_PROGRESS.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    const now = new Date();
    const inputHash = HomeCareAttendanceService.hashOtp(input.otp, booking.id);

    if (!isDatabaseConnected()) {
      const activeOtp = Array.from(HomeCareAttendanceService.testOtpStore.values()).find(
        (o) =>
          o.assignmentId === assignmentId &&
          o.purpose === HomeCareOtpPurpose.END &&
          !o.consumedAt
      );

      if (!activeOtp) {
        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_END_OTP_FAILED,
          booking.id,
          assignmentId,
          'NO_ACTIVE_OTP',
          clientContext
        );
        throw AppError.badRequest(
          'No active End OTP found or OTP has already been consumed. Please request a new End OTP.',
          ErrorCodes.BAD_REQUEST
        );
      }

      if (now > new Date(activeOtp.expiresAt)) {
        activeOtp.consumedAt = now;
        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_END_OTP_FAILED,
          booking.id,
          assignmentId,
          'EXPIRED',
          clientContext
        );
        throw AppError.badRequest(
          'End OTP has expired. Please request a new OTP.',
          ErrorCodes.BAD_REQUEST
        );
      }

      if (activeOtp.attemptCount >= activeOtp.maxAttempts) {
        activeOtp.consumedAt = now;
        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_END_OTP_FAILED,
          booking.id,
          assignmentId,
          'MAX_ATTEMPTS_EXCEEDED',
          clientContext
        );
        throw AppError.badRequest(
          'Maximum End OTP attempts exceeded. Please request a new OTP.',
          ErrorCodes.BAD_REQUEST
        );
      }

      if (activeOtp.otpHashed !== inputHash) {
        activeOtp.attemptCount += 1;
        const remaining = activeOtp.maxAttempts - activeOtp.attemptCount;
        if (remaining <= 0) {
          activeOtp.consumedAt = now;
        }

        await this.recordOtpAudit(
          staffUserId,
          AuditAction.HOME_CARE_END_OTP_FAILED,
          booking.id,
          assignmentId,
          `INVALID_OTP_REMAINING_${remaining}`,
          clientContext
        );

        throw AppError.badRequest(
          `Invalid End OTP. ${remaining > 0 ? `${remaining} attempts remaining.` : 'Maximum attempts exceeded.'}`,
          ErrorCodes.BAD_REQUEST
        );
      }

      activeOtp.consumedAt = now;
      booking.status = HomeCareBookingStatus.COMPLETED;

      // Update attendance in test store
      let attendanceRecord = Array.from(
        HomeCareAttendanceService.testAttendanceStore.values()
      ).find((a) => a.assignmentId === assignmentId);

      if (attendanceRecord) {
        attendanceRecord.actualEndAt = now;
        attendanceRecord.status = HomeCareAttendanceStatus.COMPLETED;
        attendanceRecord.updatedAt = now;
      } else {
        const attendanceId = `att-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        attendanceRecord = {
          id: attendanceId,
          bookingId: booking.id,
          assignmentId,
          staffUserId,
          scheduledStartAt: booking.startDateTime,
          scheduledEndAt: booking.endDateTime,
          actualStartAt: now,
          actualEndAt: now,
          status: HomeCareAttendanceStatus.COMPLETED,
          createdAt: now,
          updatedAt: now,
        };
        HomeCareAttendanceService.testAttendanceStore.set(attendanceId, attendanceRecord);
      }

      // Audit Events
      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_END_OTP_VERIFIED,
        resourceType: 'HomeCareBooking',
        resourceId: booking.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { assignmentId, bookingId: booking.id },
      });

      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_SHIFT_COMPLETED,
        resourceType: 'HomeCareAttendance',
        resourceId: attendanceRecord.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { assignmentId, bookingId: booking.id, actualEndAt: now.toISOString() },
      });

      return this.mapAttendanceToResponse(attendanceRecord, booking);
    }

    // Production database atomic execution
    const activeOtp = await prisma.homeCareShiftOtp.findFirst({
      where: {
        assignmentId,
        purpose: HomeCareOtpPurpose.END,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!activeOtp) {
      throw AppError.badRequest(
        'No active End OTP found. Please request a new OTP.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (now > activeOtp.expiresAt) {
      await prisma.homeCareShiftOtp.update({
        where: { id: activeOtp.id },
        data: { consumedAt: now },
      });
      throw AppError.badRequest(
        'End OTP has expired. Please request a new OTP.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (activeOtp.attemptCount >= activeOtp.maxAttempts) {
      await prisma.homeCareShiftOtp.update({
        where: { id: activeOtp.id },
        data: { consumedAt: now },
      });
      throw AppError.badRequest(
        'Maximum End OTP verification attempts exceeded.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (activeOtp.otpHashed !== inputHash) {
      const updatedOtp = await prisma.homeCareShiftOtp.update({
        where: { id: activeOtp.id },
        data: { attemptCount: { increment: 1 } },
      });

      const remaining = activeOtp.maxAttempts - updatedOtp.attemptCount;
      if (remaining <= 0) {
        await prisma.homeCareShiftOtp.update({
          where: { id: activeOtp.id },
          data: { consumedAt: now },
        });
      }

      throw AppError.badRequest(
        `Invalid End OTP. ${remaining > 0 ? `${remaining} attempts remaining.` : 'Maximum attempts exceeded.'}`,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Atomic conditional update
    const consumeResult = await prisma.homeCareShiftOtp.updateMany({
      where: {
        id: activeOtp.id,
        consumedAt: null,
      },
      data: {
        consumedAt: now,
      },
    });

    if (consumeResult.count === 0) {
      throw AppError.conflict(
        'End OTP has already been verified.',
        ErrorCodes.CONFLICT
      );
    }

    // Update booking to COMPLETED
    await prisma.homeCareBooking.update({
      where: { id: booking.id },
      data: { status: HomeCareBookingStatus.COMPLETED },
    });

    // Update attendance
    let attendance = await prisma.homeCareAttendance.findFirst({
      where: { assignmentId },
    });

    if (attendance) {
      attendance = await prisma.homeCareAttendance.update({
        where: { id: attendance.id },
        data: {
          actualEndAt: now,
          status: HomeCareAttendanceStatus.COMPLETED,
        },
        include: { booking: true },
      });
    } else {
      attendance = await prisma.homeCareAttendance.create({
        data: {
          bookingId: booking.id,
          assignmentId,
          staffUserId,
          scheduledStartAt: booking.startDateTime,
          scheduledEndAt: booking.endDateTime,
          actualStartAt: now,
          actualEndAt: now,
          status: HomeCareAttendanceStatus.COMPLETED,
        },
        include: { booking: true },
      });
    }

    // Audit Events
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_END_OTP_VERIFIED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { assignmentId, bookingId: booking.id },
    });

    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_SHIFT_COMPLETED,
      resourceType: 'HomeCareAttendance',
      resourceId: attendance.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { assignmentId, bookingId: booking.id, actualEndAt: now.toISOString() },
    });

    return this.mapAttendanceToResponse(attendance, booking);
  }

  /**
   * Retrieves attendance record for authenticated staff (IDOR protected)
   */
  async getAttendance(
    assignmentId: string,
    staffUserId: string
  ): Promise<HomeCareAttendanceResponse> {
    this.ensureDatabaseConnectionIfProduction();

    await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    if (!isDatabaseConnected()) {
      const attendance = Array.from(
        HomeCareAttendanceService.testAttendanceStore.values()
      ).find((a) => a.assignmentId === assignmentId && a.staffUserId === staffUserId);

      if (!attendance) {
        throw AppError.notFound(
          'Attendance record not found for this assignment.',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }

      const booking = HomeCareService.getTestStore().get(attendance.bookingId);
      return this.mapAttendanceToResponse(attendance, booking);
    }

    const attendance = await prisma.homeCareAttendance.findFirst({
      where: {
        assignmentId,
        staffUserId,
      },
      include: {
        booking: true,
      },
    });

    if (!attendance) {
      throw AppError.notFound(
        'Attendance record not found for this assignment.',
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    return this.mapAttendanceToResponse(attendance, attendance.booking);
  }

  /**
   * Patient gets active OTP for their own booking to communicate to attending staff
   */
  async getPatientShiftOtp(
    bookingIdOrRef: string,
    patientUserId: string
  ): Promise<PatientShiftOtpResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const patient = await this.getPatientForUser(patientUserId);

    let booking: any = null;
    if (!isDatabaseConnected()) {
      booking = Array.from(HomeCareService.getTestStore().values()).find(
        (b) =>
          (b.id === bookingIdOrRef || b.bookingReference === bookingIdOrRef) &&
          b.patientId === patient.id
      );
    } else {
      booking = await prisma.homeCareBooking.findFirst({
        where: {
          patientId: patient.id,
          OR: [{ id: bookingIdOrRef }, { bookingReference: bookingIdOrRef }],
        },
      });
    }

    if (!booking) {
      throw AppError.notFound(
        'Home care booking not found.',
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    // Find active unconsumed OTP
    const now = new Date();
    let activeOtp: any = null;

    if (!isDatabaseConnected()) {
      activeOtp = Array.from(HomeCareAttendanceService.testOtpStore.values()).find(
        (o) =>
          o.bookingId === booking.id &&
          !o.consumedAt &&
          new Date(o.expiresAt) > now
      );
    } else {
      activeOtp = await prisma.homeCareShiftOtp.findFirst({
        where: {
          bookingId: booking.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!activeOtp) {
      throw AppError.notFound(
        'No active OTP found for this booking.',
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    const rawOtp = activeOtp.rawOtp || '******';

    return {
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      purpose: activeOtp.purpose,
      otp: rawOtp,
      expiresAt:
        activeOtp.expiresAt instanceof Date
          ? activeOtp.expiresAt.toISOString()
          : String(activeOtp.expiresAt),
      message:
        activeOtp.purpose === HomeCareOtpPurpose.START
          ? 'Share this Start OTP with the attending healthcare staff upon arrival.'
          : 'Share this End OTP with the attending healthcare staff to conclude duty.',
    };
  }

  private async getPatientForUser(userId: string): Promise<{ id: string; patientId: string }> {
    this.ensureDatabaseConnectionIfProduction();

    if (!isDatabaseConnected()) {
      return { id: `patient-record-${userId}`, patientId: `NA-P-${userId.slice(-6).toUpperCase()}` };
    }

    let patient = await prisma.patient.findUnique({
      where: { userId },
      select: { id: true, patientId: true },
    });

    if (!patient) {
      const profile = await patientService.getProfile(userId);
      patient = { id: profile.id, patientId: profile.patientId };
    }

    return patient;
  }

  private async resolveAssignmentAndBooking(
    assignmentId: string,
    staffUserId: string
  ): Promise<{ assignment: any; booking: any }> {
    let assignment: any = null;
    let booking: any = null;

    if (!isDatabaseConnected()) {
      assignment = HomeCareAssignmentService.getTestStore().get(assignmentId);
      if (!assignment || assignment.staffUserId !== staffUserId) {
        throw AppError.notFound(
          'Home care assignment not found.',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }
      booking = HomeCareService.getTestStore().get(assignment.bookingId);
      if (!booking) {
        throw AppError.notFound(
          'Home care booking not found.',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }
    } else {
      assignment = await prisma.homeCareAssignment.findFirst({
        where: {
          id: assignmentId,
          staffUserId,
        },
        include: {
          booking: true,
        },
      });

      if (!assignment) {
        throw AppError.notFound(
          'Home care assignment not found.',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }
      booking = assignment.booking;
    }

    return { assignment, booking };
  }

  private async recordOtpAudit(
    actorId: string,
    action: AuditAction,
    bookingId: string,
    assignmentId: string,
    reason: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<void> {
    await auditService.record({
      actorId,
      action,
      resourceType: 'HomeCareBooking',
      resourceId: bookingId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { assignmentId, bookingId, reason },
    });
  }

  private mapAttendanceToResponse(
    attendance: any,
    booking?: any
  ): HomeCareAttendanceResponse {
    let durationMinutes: number | null = null;
    if (attendance.actualStartAt && attendance.actualEndAt) {
      const start = new Date(attendance.actualStartAt).getTime();
      const end = new Date(attendance.actualEndAt).getTime();
      durationMinutes = Math.max(0, Math.round((end - start) / 60000));
    }

    return {
      id: attendance.id,
      bookingId: attendance.bookingId,
      bookingReference: booking?.bookingReference,
      assignmentId: attendance.assignmentId,
      staffUserId: attendance.staffUserId,
      scheduledStartAt:
        attendance.scheduledStartAt instanceof Date
          ? attendance.scheduledStartAt.toISOString()
          : String(attendance.scheduledStartAt),
      scheduledEndAt:
        attendance.scheduledEndAt instanceof Date
          ? attendance.scheduledEndAt.toISOString()
          : String(attendance.scheduledEndAt),
      actualStartAt: attendance.actualStartAt
        ? attendance.actualStartAt instanceof Date
          ? attendance.actualStartAt.toISOString()
          : String(attendance.actualStartAt)
        : null,
      actualEndAt: attendance.actualEndAt
        ? attendance.actualEndAt instanceof Date
          ? attendance.actualEndAt.toISOString()
          : String(attendance.actualEndAt)
        : null,
      status: attendance.status,
      statusLabel: HomeCareAttendanceService.getStatusLabel(attendance.status),
      durationMinutes,
      createdAt:
        attendance.createdAt instanceof Date
          ? attendance.createdAt.toISOString()
          : String(attendance.createdAt),
      updatedAt:
        attendance.updatedAt instanceof Date
          ? attendance.updatedAt.toISOString()
          : String(attendance.updatedAt),
    };
  }
}

export const homeCareAttendanceService = new HomeCareAttendanceService();
