import {
  AuditAction,
  HomeCareAssignmentStatus,
  HomeCareBookingStatus,
  StaffAvailabilityStatus,
  UserRole as PrismaUserRole,
  UserStatus,
} from '@prisma/client';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { logger } from '../../common/utils/logger.util.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { env } from '../../config/env.js';
import {
  ROLE_SERVICE_CAPABILITY_MAP,
  StaffAvailabilityService,
} from '../staff-availability/staff-availability.service.js';
import { HomeCareService } from '../home-care/home-care.service.js';
import {
  CreateAssignmentInput,
  HomeCareAssignmentResponse,
  MatchingCandidate,
  MatchingResultResponse,
  RejectAssignmentInput,
} from './home-care-assignment.types.js';

export class HomeCareAssignmentService {
  /**
   * In-memory test store used ONLY when database is offline in development / test environments.
   * Production paths strictly reject disconnected database states.
   */
  private static testAssignmentsStore: Map<string, any> = new Map();

  static clearTestStore(): void {
    HomeCareAssignmentService.testAssignmentsStore.clear();
  }

  static getTestStore(): Map<string, any> {
    return HomeCareAssignmentService.testAssignmentsStore;
  }

  /**
   * Production guard: strictly forbids fallback execution when running in production
   */
  private ensureDatabaseConnectionIfProduction(): void {
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error(
        'CRITICAL: Cannot execute home care assignment operation in production without active PostgreSQL connection.'
      );
      throw new AppError(
        'Database service is currently unavailable. Please try again shortly.',
        503,
        ErrorCodes.DATABASE_UNAVAILABLE
      );
    }
  }

  static getStatusLabel(status: HomeCareAssignmentStatus): string {
    switch (status) {
      case HomeCareAssignmentStatus.OFFERED:
        return 'Offer Pending';
      case HomeCareAssignmentStatus.ACCEPTED:
        return 'Offer Accepted';
      case HomeCareAssignmentStatus.REJECTED:
        return 'Offer Rejected';
      case HomeCareAssignmentStatus.CANCELLED:
        return 'Offer Cancelled';
      default:
        return status;
    }
  }

  /**
   * Finds deterministic eligible staff candidates for a home-care booking
   */
  async findEligibleCandidates(
    bookingIdOrRef: string,
    actorUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<MatchingResultResponse> {
    this.ensureDatabaseConnectionIfProduction();

    // 1. Resolve Booking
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
      throw AppError.notFound('Home care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Only assignable booking states
    const nonAssignableStatuses = [
      HomeCareBookingStatus.CANCELLED,
      HomeCareBookingStatus.COMPLETED,
      HomeCareBookingStatus.SETTLED,
    ];
    if (nonAssignableStatuses.includes(booking.status)) {
      throw AppError.badRequest(
        `Cannot match staff for booking with status "${booking.status}"`,
        ErrorCodes.BAD_REQUEST
      );
    }

    const bookingServiceDateStr =
      booking.serviceDate instanceof Date
        ? booking.serviceDate.toISOString().split('T')[0]
        : String(booking.serviceDate).split('T')[0];

    const bookingStart = new Date(booking.startDateTime).getTime();
    const bookingEnd = new Date(booking.endDateTime).getTime();

    const candidates: MatchingCandidate[] = [];

    if (!isDatabaseConnected()) {
      // In-memory test evaluation
      const allAvailabilities = Array.from(StaffAvailabilityService.getTestStore().values());

      for (const avail of allAvailabilities) {
        if (avail.status !== StaffAvailabilityStatus.AVAILABLE) continue;

        const availDateStr =
          avail.serviceDate instanceof Date
            ? avail.serviceDate.toISOString().split('T')[0]
            : String(avail.serviceDate).split('T')[0];

        if (availDateStr !== bookingServiceDateStr) continue;
        if (avail.shiftType !== booking.shiftType) continue;

        const availStart = new Date(avail.startDateTime).getTime();
        const availEnd = new Date(avail.endDateTime).getTime();
        if (availStart > bookingStart || availEnd < bookingEnd) continue;

        // In test mode: determine role based on userId convention or default
        let role = UserRole.STAFF_NURSE;
        if (avail.userId.includes('gda')) role = UserRole.GDA;
        else if (avail.userId.includes('ccn')) role = UserRole.CRITICAL_CARE_NURSE;
        else if (avail.userId.includes('icu')) role = UserRole.ICU_NURSE;

        // Check capability
        const allowedCapabilities = ROLE_SERVICE_CAPABILITY_MAP[role] || [];
        if (!allowedCapabilities.includes(booking.serviceType)) continue;

        // Conflict check in test assignments store
        const existingAssignment = Array.from(
          HomeCareAssignmentService.testAssignmentsStore.values()
        ).find(
          (a) =>
            a.staffUserId === avail.userId &&
            (a.status === HomeCareAssignmentStatus.ACCEPTED ||
              a.status === HomeCareAssignmentStatus.OFFERED) &&
            a.bookingId === booking.id
        );
        if (existingAssignment) continue;

        candidates.push({
          staffUserId: avail.userId,
          role,
          availabilityId: avail.id,
          serviceType: avail.serviceType,
          shiftType: avail.shiftType,
          serviceDate: availDateStr,
          startDateTime: new Date(avail.startDateTime).toISOString(),
          endDateTime: new Date(avail.endDateTime).toISOString(),
          isEligible: true,
        });
      }
    } else {
      // Production database query using Prisma
      const availabilities = await prisma.staffAvailability.findMany({
        where: {
          status: StaffAvailabilityStatus.AVAILABLE,
          shiftType: booking.shiftType,
          startDateTime: { lte: booking.startDateTime },
          endDateTime: { gte: booking.endDateTime },
          user: {
            status: UserStatus.ACTIVE,
            role: {
              in: [
                PrismaUserRole.STAFF_NURSE,
                PrismaUserRole.GDA,
                PrismaUserRole.CRITICAL_CARE_NURSE,
                PrismaUserRole.ICU_NURSE,
              ],
            },
          },
        },
        include: {
          user: {
            select: {
              id: true,
              role: true,
              status: true,
            },
          },
        },
      });

      for (const avail of availabilities) {
        const availDateStr = avail.serviceDate.toISOString().split('T')[0];
        if (availDateStr !== bookingServiceDateStr) continue;

        const role = avail.user.role as string;
        const allowedCapabilities = ROLE_SERVICE_CAPABILITY_MAP[role] || [];
        if (!allowedCapabilities.includes(booking.serviceType)) continue;

        // Check conflicting active assignments
        const existingConflicting = await prisma.homeCareAssignment.findFirst({
          where: {
            staffUserId: avail.userId,
            status: {
              in: [HomeCareAssignmentStatus.OFFERED, HomeCareAssignmentStatus.ACCEPTED],
            },
            OR: [
              { bookingId: booking.id },
              {
                booking: {
                  serviceDate: booking.serviceDate,
                  shiftType: booking.shiftType,
                },
              },
            ],
          },
        });

        if (existingConflicting) continue;

        candidates.push({
          staffUserId: avail.userId,
          role,
          availabilityId: avail.id,
          serviceType: avail.serviceType,
          shiftType: avail.shiftType,
          serviceDate: availDateStr,
          startDateTime: avail.startDateTime.toISOString(),
          endDateTime: avail.endDateTime.toISOString(),
          isEligible: true,
        });
      }
    }

    // Deterministic, explainable ordering: start time, then staffUserId tie-breaker
    candidates.sort((a, b) => {
      const timeDiff =
        new Date(a.startDateTime).getTime() - new Date(b.startDateTime).getTime();
      if (timeDiff !== 0) return timeDiff;
      return a.staffUserId.localeCompare(b.staffUserId);
    });

    // Audit Event: HOME_CARE_MATCHING_PERFORMED (sanitized)
    await auditService.record({
      actorId: actorUserId,
      action: AuditAction.HOME_CARE_MATCHING_PERFORMED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        candidatesFound: candidates.length,
      },
    });

    return {
      booking: {
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        serviceType: booking.serviceType,
        shiftType: booking.shiftType,
        serviceDate: bookingServiceDateStr,
        startDateTime:
          booking.startDateTime instanceof Date
            ? booking.startDateTime.toISOString()
            : String(booking.startDateTime),
        endDateTime:
          booking.endDateTime instanceof Date
            ? booking.endDateTime.toISOString()
            : String(booking.endDateTime),
        city: booking.city,
        status: booking.status,
      },
      totalEligible: candidates.length,
      candidates,
    };
  }

  /**
   * Creates a new Home Care assignment offer
   */
  async createAssignment(
    input: CreateAssignmentInput,
    actorUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareAssignmentResponse> {
    this.ensureDatabaseConnectionIfProduction();

    // 1. Resolve booking
    let booking: any = null;
    if (!isDatabaseConnected()) {
      booking = Array.from(HomeCareService.getTestStore().values()).find(
        (b) => b.id === input.bookingId || b.bookingReference === input.bookingId
      );
    } else {
      booking = await prisma.homeCareBooking.findFirst({
        where: {
          OR: [{ id: input.bookingId }, { bookingReference: input.bookingId }],
        },
      });
    }

    if (!booking) {
      throw AppError.notFound('Home care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Cannot assign cancelled or completed bookings
    if (
      booking.status === HomeCareBookingStatus.CANCELLED ||
      booking.status === HomeCareBookingStatus.COMPLETED
    ) {
      throw AppError.badRequest(
        `Cannot create assignment for booking in status "${booking.status}"`,
        ErrorCodes.BAD_REQUEST
      );
    }

    if (!isDatabaseConnected()) {
      return this.createFallbackAssignment(input, booking, actorUserId, clientContext);
    }

    // Check staff member in database
    const staffUser = await prisma.user.findUnique({
      where: { id: input.staffUserId },
      select: { id: true, role: true, status: true },
    });

    if (!staffUser || staffUser.status !== UserStatus.ACTIVE) {
      throw AppError.badRequest(
        'Staff user not found or account is not active',
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    // Capability check
    const allowed = ROLE_SERVICE_CAPABILITY_MAP[staffUser.role as string] || [];
    if (!allowed.includes(booking.serviceType)) {
      throw AppError.badRequest(
        `Staff role "${staffUser.role}" is not capable of service "${booking.serviceType}"`,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    // Duplicate check: staff already has active offer/assignment for this booking
    const existingForStaff = await prisma.homeCareAssignment.findFirst({
      where: {
        bookingId: booking.id,
        staffUserId: input.staffUserId,
        status: {
          in: [HomeCareAssignmentStatus.OFFERED, HomeCareAssignmentStatus.ACCEPTED],
        },
      },
    });

    if (existingForStaff) {
      throw AppError.conflict(
        'Staff member already has an active assignment offer for this booking.',
        ErrorCodes.CONFLICT
      );
    }

    // Check if booking already accepted
    const alreadyAccepted = await prisma.homeCareAssignment.findFirst({
      where: {
        bookingId: booking.id,
        status: HomeCareAssignmentStatus.ACCEPTED,
      },
    });

    if (alreadyAccepted) {
      throw AppError.conflict(
        'Booking already has an accepted assignment.',
        ErrorCodes.CONFLICT
      );
    }

    // Create assignment in Prisma
    const assignment = await prisma.homeCareAssignment.create({
      data: {
        bookingId: booking.id,
        staffUserId: input.staffUserId,
        availabilityId: input.availabilityId || null,
        status: HomeCareAssignmentStatus.OFFERED,
      },
      include: {
        booking: true,
      },
    });

    // Update booking status to ASSIGNING if still REQUESTED
    if (booking.status === HomeCareBookingStatus.REQUESTED) {
      await prisma.homeCareBooking.update({
        where: { id: booking.id },
        data: { status: HomeCareBookingStatus.ASSIGNING },
      });
    }

    // Audit Event: HOME_CARE_ASSIGNMENT_CREATED
    await auditService.record({
      actorId: actorUserId,
      action: AuditAction.HOME_CARE_ASSIGNMENT_CREATED,
      resourceType: 'HomeCareAssignment',
      resourceId: assignment.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        assignmentId: assignment.id,
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        staffUserId: input.staffUserId,
        status: HomeCareAssignmentStatus.OFFERED,
      },
    });

    return this.mapToResponse(assignment, booking);
  }

  /**
   * Lists assignments for authenticated staff member (IDOR protected)
   */
  async listStaffAssignments(
    staffUserId: string,
    statusFilter?: HomeCareAssignmentStatus
  ): Promise<HomeCareAssignmentResponse[]> {
    this.ensureDatabaseConnectionIfProduction();

    if (!isDatabaseConnected()) {
      let list = Array.from(HomeCareAssignmentService.testAssignmentsStore.values()).filter(
        (a) => a.staffUserId === staffUserId
      );
      if (statusFilter) {
        list = list.filter((a) => a.status === statusFilter);
      }
      return list.map((a) => this.mapToResponse(a, a.booking));
    }

    const assignments = await prisma.homeCareAssignment.findMany({
      where: {
        staffUserId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: {
        booking: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return assignments.map((a) => this.mapToResponse(a, a.booking));
  }

  /**
   * Retrieves single assignment details for authenticated staff (IDOR protected)
   */
  async getStaffAssignmentById(
    staffUserId: string,
    assignmentId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareAssignmentResponse> {
    this.ensureDatabaseConnectionIfProduction();

    let assignment: any = null;

    if (!isDatabaseConnected()) {
      assignment = HomeCareAssignmentService.testAssignmentsStore.get(assignmentId);
      if (!assignment || assignment.staffUserId !== staffUserId) {
        throw AppError.notFound(
          'Home care assignment not found',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }
      return this.mapToResponse(assignment, assignment.booking);
    }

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
        'Home care assignment not found',
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    if (clientContext) {
      logger.info('Assignment viewed', { staffUserId, assignmentId });
    }

    return this.mapToResponse(assignment, assignment.booking);
  }

  /**
   * Accepts an offered assignment with concurrency protection
   */
  async acceptAssignment(
    staffUserId: string,
    assignmentId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareAssignmentResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const now = new Date();

    if (!isDatabaseConnected()) {
      const assignment = HomeCareAssignmentService.testAssignmentsStore.get(assignmentId);
      if (!assignment || assignment.staffUserId !== staffUserId) {
        throw AppError.notFound(
          'Home care assignment not found',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }

      if (assignment.status === HomeCareAssignmentStatus.ACCEPTED) {
        throw AppError.conflict(
          'Assignment has already been accepted.',
          ErrorCodes.CONFLICT
        );
      }

      if (assignment.status !== HomeCareAssignmentStatus.OFFERED) {
        throw AppError.badRequest(
          `Cannot accept assignment in "${assignment.status}" status.`,
          ErrorCodes.BAD_REQUEST
        );
      }

      // Check if another assignment for the same booking was already accepted
      const otherAccepted = Array.from(
        HomeCareAssignmentService.testAssignmentsStore.values()
      ).find(
        (a) =>
          a.bookingId === assignment.bookingId &&
          a.status === HomeCareAssignmentStatus.ACCEPTED
      );

      if (otherAccepted) {
        throw AppError.conflict(
          'This booking has already been accepted by another healthcare staff.',
          ErrorCodes.CONFLICT
        );
      }

      assignment.status = HomeCareAssignmentStatus.ACCEPTED;
      assignment.acceptedAt = now;
      assignment.updatedAt = now;
      HomeCareAssignmentService.testAssignmentsStore.set(assignmentId, assignment);

      // Update booking in test store
      const booking = HomeCareService.getTestStore().get(assignment.bookingId);
      if (booking) {
        booking.status = HomeCareBookingStatus.ACCEPTED;
      }

      // Audit Event: HOME_CARE_ASSIGNMENT_ACCEPTED
      auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_ASSIGNMENT_ACCEPTED,
        resourceType: 'HomeCareAssignment',
        resourceId: assignmentId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          assignmentId,
          bookingId: assignment.bookingId,
          staffUserId,
        },
      });

      return this.mapToResponse(assignment, assignment.booking);
    }

    // Production: Atomic conditional update for concurrency safety
    const updated = await prisma.homeCareAssignment.updateMany({
      where: {
        id: assignmentId,
        staffUserId,
        status: HomeCareAssignmentStatus.OFFERED,
      },
      data: {
        status: HomeCareAssignmentStatus.ACCEPTED,
        acceptedAt: now,
      },
    });

    if (updated.count === 0) {
      // Check why it failed
      const existing = await prisma.homeCareAssignment.findFirst({
        where: { id: assignmentId, staffUserId },
      });

      if (!existing) {
        throw AppError.notFound(
          'Home care assignment not found',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }

      if (existing.status === HomeCareAssignmentStatus.ACCEPTED) {
        throw AppError.conflict(
          'Assignment has already been accepted.',
          ErrorCodes.CONFLICT
        );
      }

      throw AppError.badRequest(
        `Cannot accept assignment with status "${existing.status}"`,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Fetch updated record with booking
    const result = await prisma.homeCareAssignment.findUniqueOrThrow({
      where: { id: assignmentId },
      include: { booking: true },
    });

    // Update booking status to ACCEPTED
    await prisma.homeCareBooking.update({
      where: { id: result.bookingId },
      data: { status: HomeCareBookingStatus.ACCEPTED },
    });

    // Audit Event: HOME_CARE_ASSIGNMENT_ACCEPTED
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_ASSIGNMENT_ACCEPTED,
      resourceType: 'HomeCareAssignment',
      resourceId: assignmentId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        assignmentId,
        bookingId: result.bookingId,
        bookingReference: result.booking.bookingReference,
        staffUserId,
      },
    });

    return this.mapToResponse(result, result.booking);
  }

  /**
   * Rejects an offered assignment with a verified reason
   */
  async rejectAssignment(
    staffUserId: string,
    assignmentId: string,
    input: RejectAssignmentInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareAssignmentResponse> {
    this.ensureDatabaseConnectionIfProduction();

    const now = new Date();

    if (!isDatabaseConnected()) {
      const assignment = HomeCareAssignmentService.testAssignmentsStore.get(assignmentId);
      if (!assignment || assignment.staffUserId !== staffUserId) {
        throw AppError.notFound(
          'Home care assignment not found',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }

      if (assignment.status !== HomeCareAssignmentStatus.OFFERED) {
        throw AppError.badRequest(
          `Cannot reject assignment in "${assignment.status}" status. Only offered assignments can be rejected.`,
          ErrorCodes.BAD_REQUEST
        );
      }

      assignment.status = HomeCareAssignmentStatus.REJECTED;
      assignment.rejectedAt = now;
      assignment.rejectionReason = input.rejectionReason;
      assignment.updatedAt = now;
      HomeCareAssignmentService.testAssignmentsStore.set(assignmentId, assignment);

      // Audit Event: HOME_CARE_ASSIGNMENT_REJECTED
      auditService.record({
        actorId: staffUserId,
        action: AuditAction.HOME_CARE_ASSIGNMENT_REJECTED,
        resourceType: 'HomeCareAssignment',
        resourceId: assignmentId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          assignmentId,
          bookingId: assignment.bookingId,
          rejectionReasonLength: input.rejectionReason.length,
        },
      });

      return this.mapToResponse(assignment, assignment.booking);
    }

    // Atomic conditional update
    const updated = await prisma.homeCareAssignment.updateMany({
      where: {
        id: assignmentId,
        staffUserId,
        status: HomeCareAssignmentStatus.OFFERED,
      },
      data: {
        status: HomeCareAssignmentStatus.REJECTED,
        rejectedAt: now,
        rejectionReason: input.rejectionReason,
      },
    });

    if (updated.count === 0) {
      const existing = await prisma.homeCareAssignment.findFirst({
        where: { id: assignmentId, staffUserId },
      });

      if (!existing) {
        throw AppError.notFound(
          'Home care assignment not found',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }

      throw AppError.badRequest(
        `Cannot reject assignment with status "${existing.status}". Only offered assignments can be rejected.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    const result = await prisma.homeCareAssignment.findUniqueOrThrow({
      where: { id: assignmentId },
      include: { booking: true },
    });

    // Audit Event: HOME_CARE_ASSIGNMENT_REJECTED
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_ASSIGNMENT_REJECTED,
      resourceType: 'HomeCareAssignment',
      resourceId: assignmentId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        assignmentId,
        bookingId: result.bookingId,
        rejectionReasonLength: input.rejectionReason.length,
      },
    });

    return this.mapToResponse(result, result.booking);
  }

  private createFallbackAssignment(
    input: CreateAssignmentInput,
    booking: any,
    actorUserId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): HomeCareAssignmentResponse {
    // Duplicate check in test store
    const existing = Array.from(
      HomeCareAssignmentService.testAssignmentsStore.values()
    ).find(
      (a) =>
        a.bookingId === booking.id &&
        a.staffUserId === input.staffUserId &&
        (a.status === HomeCareAssignmentStatus.OFFERED ||
          a.status === HomeCareAssignmentStatus.ACCEPTED)
    );

    if (existing) {
      throw AppError.conflict(
        'Staff member already has an active assignment offer for this booking.',
        ErrorCodes.CONFLICT
      );
    }

    const id = `hc-assign-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date();

    const record = {
      id,
      bookingId: booking.id,
      staffUserId: input.staffUserId,
      availabilityId: input.availabilityId || null,
      status: HomeCareAssignmentStatus.OFFERED,
      assignedAt: now,
      acceptedAt: null,
      rejectedAt: null,
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
      booking,
    };

    HomeCareAssignmentService.testAssignmentsStore.set(id, record);

    // Update booking in test store
    if (booking.status === HomeCareBookingStatus.REQUESTED) {
      booking.status = HomeCareBookingStatus.ASSIGNING;
    }

    // Audit Event
    auditService.record({
      actorId: actorUserId,
      action: AuditAction.HOME_CARE_ASSIGNMENT_CREATED,
      resourceType: 'HomeCareAssignment',
      resourceId: id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        assignmentId: id,
        bookingId: booking.id,
        staffUserId: input.staffUserId,
        status: HomeCareAssignmentStatus.OFFERED,
      },
    });

    return this.mapToResponse(record, booking);
  }

  private mapToResponse(
    assignment: any,
    booking?: any
  ): HomeCareAssignmentResponse {
    let bookingSummary = undefined;
    if (booking) {
      const sDateStr =
        booking.serviceDate instanceof Date
          ? booking.serviceDate.toISOString().split('T')[0]
          : String(booking.serviceDate).split('T')[0];

      bookingSummary = {
        bookingReference: booking.bookingReference,
        serviceType: booking.serviceType,
        shiftType: booking.shiftType,
        serviceDate: sDateStr,
        startDateTime:
          booking.startDateTime instanceof Date
            ? booking.startDateTime.toISOString()
            : String(booking.startDateTime),
        endDateTime:
          booking.endDateTime instanceof Date
            ? booking.endDateTime.toISOString()
            : String(booking.endDateTime),
        city: booking.city,
        state: booking.state,
        pincode: booking.pincode,
      };
    }

    return {
      id: assignment.id,
      bookingId: assignment.bookingId,
      bookingReference: booking?.bookingReference,
      staffUserId: assignment.staffUserId,
      availabilityId: assignment.availabilityId || null,
      status: assignment.status,
      statusLabel: HomeCareAssignmentService.getStatusLabel(assignment.status),
      assignedAt:
        assignment.assignedAt instanceof Date
          ? assignment.assignedAt.toISOString()
          : String(assignment.assignedAt),
      acceptedAt: assignment.acceptedAt
        ? assignment.acceptedAt instanceof Date
          ? assignment.acceptedAt.toISOString()
          : String(assignment.acceptedAt)
        : null,
      rejectedAt: assignment.rejectedAt
        ? assignment.rejectedAt instanceof Date
          ? assignment.rejectedAt.toISOString()
          : String(assignment.rejectedAt)
        : null,
      rejectionReason: assignment.rejectionReason || null,
      bookingSummary,
      createdAt:
        assignment.createdAt instanceof Date
          ? assignment.createdAt.toISOString()
          : String(assignment.createdAt),
      updatedAt:
        assignment.updatedAt instanceof Date
          ? assignment.updatedAt.toISOString()
          : String(assignment.updatedAt),
    };
  }
}

export const homeCareAssignmentService = new HomeCareAssignmentService();
