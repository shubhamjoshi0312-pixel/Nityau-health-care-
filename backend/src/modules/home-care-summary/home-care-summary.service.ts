import {
  AuditAction,
  HomeCareAttendanceStatus,
  HomeCareShiftSummaryStatus,
} from '@prisma/client';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { logger } from '../../common/utils/logger.util.js';
import { env } from '../../config/env.js';
import { HomeCareAssignmentService } from '../home-care-assignment/home-care-assignment.service.js';
import { HomeCareService } from '../home-care/home-care.service.js';
import { HomeCareAttendanceService } from '../home-care-attendance/home-care-attendance.service.js';
import { patientService } from '../patient/patient.service.js';
import {
  CreateHomeCareShiftSummaryInput,
  HomeCareShiftSummaryResponse,
} from './home-care-summary.types.js';

export class HomeCareSummaryService {
  /**
   * In-memory test store used ONLY when database is offline in development / test environments.
   * Production paths strictly reject disconnected database states.
   */
  private static testSummaryStore: Map<string, any> = new Map();

  static clearTestStore(): void {
    HomeCareSummaryService.testSummaryStore.clear();
  }

  static getTestStore(): Map<string, any> {
    return HomeCareSummaryService.testSummaryStore;
  }

  /**
   * Production guard: strictly forbids fallback execution when running in production
   */
  private ensureDatabaseConnectionIfProduction(): void {
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error(
        'CRITICAL: Cannot execute home care summary operation in production without active PostgreSQL connection.'
      );
      throw new AppError(
        'Database service is currently unavailable. Please try again shortly.',
        503,
        ErrorCodes.DATABASE_UNAVAILABLE
      );
    }
  }

  static getStatusLabel(status: HomeCareShiftSummaryStatus): string {
    switch (status) {
      case HomeCareShiftSummaryStatus.SUBMITTED:
        return 'Submitted';
      case HomeCareShiftSummaryStatus.FINALIZED:
        return 'Finalized';
      default:
        return status;
    }
  }

  private formatSummaryResponse(summary: any, bookingReference: string): HomeCareShiftSummaryResponse {
    return {
      id: summary.id,
      bookingId: summary.bookingId,
      bookingReference,
      assignmentId: summary.assignmentId,
      attendanceId: summary.attendanceId,
      submittedByUserId: summary.submittedByUserId,
      summary: summary.summary,
      handoverNotes: summary.handoverNotes || null,
      serviceHighlights: summary.serviceHighlights || null,
      pendingItems: summary.pendingItems || null,
      status: summary.status,
      statusLabel: HomeCareSummaryService.getStatusLabel(summary.status),
      submittedAt: summary.submittedAt instanceof Date ? summary.submittedAt.toISOString() : new Date(summary.submittedAt).toISOString(),
      finalizedAt: summary.finalizedAt ? (summary.finalizedAt instanceof Date ? summary.finalizedAt.toISOString() : new Date(summary.finalizedAt).toISOString()) : null,
      createdAt: summary.createdAt instanceof Date ? summary.createdAt.toISOString() : new Date(summary.createdAt).toISOString(),
      updatedAt: summary.updatedAt instanceof Date ? summary.updatedAt.toISOString() : new Date(summary.updatedAt).toISOString(),
    };
  }

  private async resolveAssignmentAndBooking(
    assignmentId: string,
    staffUserId: string
  ): Promise<{ assignment: any; booking: any }> {
    this.ensureDatabaseConnectionIfProduction();

    let assignment: any = null;
    let booking: any = null;

    if (!isDatabaseConnected()) {
      assignment = HomeCareAssignmentService.getTestStore().get(assignmentId);
      if (!assignment || assignment.staffUserId !== staffUserId) {
        throw AppError.notFound('Home care assignment not found.', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      booking = HomeCareService.getTestStore().get(assignment.bookingId);
      if (!booking) {
        throw AppError.notFound('Home care booking not found.', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      return { assignment, booking };
    }

    assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
      include: {
        booking: true,
      },
    });

    if (!assignment || assignment.staffUserId !== staffUserId) {
      throw AppError.notFound('Home care assignment not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    booking = assignment.booking;
    return { assignment, booking };
  }

  private async getCompletedAttendance(
    assignmentId: string,
    bookingId: string,
    staffUserId: string
  ): Promise<any> {
    this.ensureDatabaseConnectionIfProduction();

    let attendance: any = null;

    if (!isDatabaseConnected()) {
      const records = Array.from(HomeCareAttendanceService.getTestAttendanceStore().values()).filter(
        (a) =>
          a.assignmentId === assignmentId &&
          a.bookingId === bookingId &&
          a.staffUserId === staffUserId
      );

      if (records.length === 0) {
        throw AppError.badRequest(
          'Shift summary submission requires a completed shift attendance. Attendance record not found.',
          ErrorCodes.BAD_REQUEST
        );
      }

      const completedRecords = records.filter(
        (a) => a.status === HomeCareAttendanceStatus.COMPLETED
      );

      if (completedRecords.length === 0) {
        attendance = records[0];
      } else {
        const unsummarized = completedRecords.find(
          (a) => !Array.from(HomeCareSummaryService.testSummaryStore.values()).some((s) => s.attendanceId === a.id)
        );
        attendance = unsummarized || completedRecords[completedRecords.length - 1];
      }
    } else {
      const records = await prisma.homeCareAttendance.findMany({
        where: {
          assignmentId,
          bookingId,
          staffUserId,
        },
        include: {
          shiftSummary: true,
        },
        orderBy: {
          createdAt: 'asc',
        },
      });

      if (records.length === 0) {
        throw AppError.badRequest(
          'Shift summary submission requires a completed shift attendance. Attendance record not found.',
          ErrorCodes.BAD_REQUEST
        );
      }

      const completedRecords = records.filter(
        (a) => a.status === HomeCareAttendanceStatus.COMPLETED
      );

      if (completedRecords.length === 0) {
        attendance = records[0];
      } else {
        const unsummarized = completedRecords.find((a) => !a.shiftSummary);
        attendance = unsummarized || completedRecords[completedRecords.length - 1];
      }
    }

    if (!attendance) {
      throw AppError.badRequest(
        'Shift summary submission requires a completed shift attendance. Attendance record not found.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (attendance.status !== HomeCareAttendanceStatus.COMPLETED) {
      throw AppError.badRequest(
        `Cannot submit shift summary: shift attendance status is "${attendance.status}". Shift must be completed (COMPLETED).`,
        ErrorCodes.BAD_REQUEST
      );
    }

    return attendance;
  }

  private async getPatientForUser(userId: string): Promise<{ id: string; patientId: string }> {
    this.ensureDatabaseConnectionIfProduction();

    if (!isDatabaseConnected()) {
      return {
        id: `patient-record-${userId}`,
        patientId: `NA-P-${userId.slice(-6).toUpperCase()}`,
      };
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

  /**
   * 1. Staff creates/submits shift summary for their completed assignment
   */
  async createSummaryForAssignment(
    assignmentId: string,
    staffUserId: string,
    input: CreateHomeCareShiftSummaryInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareShiftSummaryResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    // Verify shift completion
    const attendance = await this.getCompletedAttendance(assignment.id, booking.id, staffUserId);

    // Duplicate protection: Check if a summary already exists for this attendance
    if (!isDatabaseConnected()) {
      const existing = Array.from(HomeCareSummaryService.testSummaryStore.values()).find(
        (s) => s.attendanceId === attendance.id
      );

      if (existing) {
        throw new AppError(
          'A shift summary has already been submitted for this shift.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const now = new Date();
      const newSummary = {
        id: `summary-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        bookingId: booking.id,
        assignmentId: assignment.id,
        attendanceId: attendance.id,
        submittedByUserId: staffUserId,
        summary: input.summary.trim(),
        handoverNotes: input.handoverNotes?.trim() || null,
        serviceHighlights: input.serviceHighlights?.trim() || null,
        pendingItems: input.pendingItems?.trim() || null,
        status: HomeCareShiftSummaryStatus.SUBMITTED,
        submittedAt: now,
        finalizedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      HomeCareSummaryService.testSummaryStore.set(newSummary.id, newSummary);

      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_SHIFT_COMPLETED,
        resourceType: 'HomeCareShiftSummary',
        resourceId: newSummary.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          summaryId: newSummary.id,
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          assignmentId: assignment.id,
          attendanceId: attendance.id,
          status: newSummary.status,
          hasHandoverNotes: !!newSummary.handoverNotes,
          hasServiceHighlights: !!newSummary.serviceHighlights,
          hasPendingItems: !!newSummary.pendingItems,
        },
      });

      return this.formatSummaryResponse(newSummary, booking.bookingReference);
    } else {
      // Database path: check existence by attendanceId (1 summary per completed attendance)
      const existing = await prisma.homeCareShiftSummary.findFirst({
        where: {
          attendanceId: attendance.id,
        },
      });

      if (existing) {
        throw new AppError(
          'A shift summary has already been submitted for this shift.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const now = new Date();
      try {
        const created = await prisma.homeCareShiftSummary.create({
          data: {
            bookingId: booking.id,
            assignmentId: assignment.id,
            attendanceId: attendance.id,
            submittedByUserId: staffUserId,
            summary: input.summary.trim(),
            handoverNotes: input.handoverNotes?.trim() || null,
            serviceHighlights: input.serviceHighlights?.trim() || null,
            pendingItems: input.pendingItems?.trim() || null,
            status: HomeCareShiftSummaryStatus.SUBMITTED,
            submittedAt: now,
          },
        });

        await auditService.record({
          actorId: staffUserId,
          action: AuditAction.HOME_CARE_SHIFT_COMPLETED,
          resourceType: 'HomeCareShiftSummary',
          resourceId: created.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            summaryId: created.id,
            bookingId: booking.id,
            bookingReference: booking.bookingReference,
            assignmentId: assignment.id,
            attendanceId: attendance.id,
            status: created.status,
            hasHandoverNotes: !!created.handoverNotes,
          },
        });

        return this.formatSummaryResponse(created, booking.bookingReference);
      } catch (error: any) {
        if (error?.code === 'P2002') {
          throw new AppError(
            'A shift summary has already been submitted for this shift.',
            409,
            ErrorCodes.CONFLICT
          );
        }
        throw error;
      }
    }
  }

  /**
   * 2. Staff views summary for their assignment
   */
  async getSummaryForAssignment(
    assignmentId: string,
    staffUserId: string,
    _clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareShiftSummaryResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    let summary: any = null;

    if (!isDatabaseConnected()) {
      const summaries = Array.from(HomeCareSummaryService.testSummaryStore.values())
        .filter((s) => s.assignmentId === assignment.id)
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      summary = summaries[0] || null;
    } else {
      summary = await prisma.homeCareShiftSummary.findFirst({
        where: { assignmentId: assignment.id },
        orderBy: { submittedAt: 'desc' },
      });
    }

    if (!summary) {
      throw AppError.notFound('Shift summary not found for this assignment.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    return this.formatSummaryResponse(summary, booking.bookingReference);
  }

  /**
   * 3. Staff finalizes shift summary (transitions from SUBMITTED -> FINALIZED; becomes completely immutable)
   */
  async finalizeSummaryForAssignment(
    assignmentId: string,
    staffUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareShiftSummaryResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    let summary: any = null;

    if (!isDatabaseConnected()) {
      const summaries = Array.from(HomeCareSummaryService.testSummaryStore.values())
        .filter((s) => s.assignmentId === assignment.id)
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      summary = summaries[0] || null;

      if (!summary) {
        throw AppError.notFound('Shift summary not found for this assignment.', ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (summary.status === HomeCareShiftSummaryStatus.FINALIZED) {
        throw new AppError(
          'Shift summary is already finalized and cannot be modified.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const now = new Date();
      summary.status = HomeCareShiftSummaryStatus.FINALIZED;
      summary.finalizedAt = now;
      summary.updatedAt = now;

      HomeCareSummaryService.testSummaryStore.set(summary.id, summary);

      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_SHIFT_COMPLETED,
        resourceType: 'HomeCareShiftSummary',
        resourceId: summary.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          summaryId: summary.id,
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          assignmentId: assignment.id,
          status: HomeCareShiftSummaryStatus.FINALIZED,
        },
      });

      return this.formatSummaryResponse(summary, booking.bookingReference);
    } else {
      summary = await prisma.homeCareShiftSummary.findFirst({
        where: { assignmentId: assignment.id },
        orderBy: { submittedAt: 'desc' },
      });

      if (!summary) {
        throw AppError.notFound('Shift summary not found for this assignment.', ErrorCodes.RESOURCE_NOT_FOUND);
      }

      if (summary.status === HomeCareShiftSummaryStatus.FINALIZED) {
        throw new AppError(
          'Shift summary is already finalized and cannot be modified.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const now = new Date();
      // Atomic conditional update for concurrency safety
      const updated = await prisma.homeCareShiftSummary.updateMany({
        where: {
          id: summary.id,
          status: HomeCareShiftSummaryStatus.SUBMITTED,
        },
        data: {
          status: HomeCareShiftSummaryStatus.FINALIZED,
          finalizedAt: now,
        },
      });

      if (updated.count === 0) {
        throw new AppError(
          'Shift summary was concurrently modified or already finalized.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const latest = await prisma.homeCareShiftSummary.findUnique({
        where: { id: summary.id },
      });

      await auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_SHIFT_COMPLETED,
        resourceType: 'HomeCareShiftSummary',
        resourceId: summary.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          summaryId: summary.id,
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          assignmentId: assignment.id,
          status: HomeCareShiftSummaryStatus.FINALIZED,
        },
      });

      return this.formatSummaryResponse(latest, booking.bookingReference);
    }
  }

  /**
   * 4. Patient views shift summary for their booking (Read-only)
   */
  async getSummaryForPatientBooking(
    bookingIdOrRef: string,
    patientUserId: string,
    _clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareShiftSummaryResponse> {
    this.ensureDatabaseConnectionIfProduction();

    // 1. Resolve patient profile
    const patient = await this.getPatientForUser(patientUserId);

    // 2. Resolve booking
    let booking: any = null;
    if (!isDatabaseConnected()) {
      booking = Array.from(HomeCareService.getTestStore().values()).find(
        (b) => b.id === bookingIdOrRef || b.bookingReference === bookingIdOrRef
      );
    } else {
      booking = await prisma.homeCareBooking.findFirst({
        where: {
          OR: [{ id: bookingIdOrRef }, { bookingReference: bookingIdOrRef }],
        },
      });
    }

    if (!booking) {
      throw AppError.notFound('Home care booking not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // 3. IDOR Defense: Booking must belong to the patient
    if (booking.patientId !== patient.id) {
      throw AppError.notFound('Home care booking not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // 4. Fetch summary
    let summary: any = null;
    if (!isDatabaseConnected()) {
      const summaries = Array.from(HomeCareSummaryService.testSummaryStore.values())
        .filter((s) => s.bookingId === booking.id)
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      summary = summaries[0] || null;
    } else {
      summary = await prisma.homeCareShiftSummary.findFirst({
        where: { bookingId: booking.id },
        orderBy: { submittedAt: 'desc' },
      });
    }

    if (!summary) {
      throw AppError.notFound('Shift summary not found for this booking.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    return this.formatSummaryResponse(summary, booking.bookingReference);
  }
}

export const homeCareSummaryService = new HomeCareSummaryService();
