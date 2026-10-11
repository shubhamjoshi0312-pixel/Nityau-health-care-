import {
  AuditAction,
  HomeCareServiceType,
  HomeCareShiftType,
  StaffAvailabilityStatus,
} from '@prisma/client';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { logger } from '../../common/utils/logger.util.js';
import { calculateShiftWindow } from '../../common/utils/shift-time.util.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { env } from '../../config/env.js';
import {
  CancelStaffAvailabilityInput,
  CreateStaffAvailabilityInput,
  StaffAvailabilityResponse,
} from './staff-availability.types.js';

export const ROLE_SERVICE_CAPABILITY_MAP: Record<string, HomeCareServiceType[]> = {
  [UserRole.GDA]: [HomeCareServiceType.GDA_CAREGIVER],
  [UserRole.STAFF_NURSE]: [
    HomeCareServiceType.STAFF_NURSE,
    HomeCareServiceType.GDA_CAREGIVER,
  ],
  [UserRole.CRITICAL_CARE_NURSE]: [
    HomeCareServiceType.CRITICAL_CARE_NURSE,
    HomeCareServiceType.STAFF_NURSE,
    HomeCareServiceType.GDA_CAREGIVER,
  ],
  [UserRole.ICU_NURSE]: [
    HomeCareServiceType.CRITICAL_CARE_NURSE,
    HomeCareServiceType.STAFF_NURSE,
    HomeCareServiceType.GDA_CAREGIVER,
  ],
};

export class StaffAvailabilityService {
  /**
   * In-memory test store used ONLY when database is offline in development / test environments.
   * Production paths strictly reject disconnected database states.
   */
  private static testAvailabilitiesStore: Map<string, any> = new Map();

  static clearTestStore(): void {
    StaffAvailabilityService.testAvailabilitiesStore.clear();
  }

  static getTestStore(): Map<string, any> {
    return StaffAvailabilityService.testAvailabilitiesStore;
  }

  /**
   * Production guard: strictly forbids fallback execution when running in production
   */
  private ensureDatabaseConnectionIfProduction(): void {
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error('CRITICAL: Cannot execute staff availability operation in production without active PostgreSQL connection.');
      throw new AppError(
        'Database service is currently unavailable. Please try again shortly.',
        503,
        ErrorCodes.DATABASE_UNAVAILABLE
      );
    }
  }

  static getServiceTypeLabel(type: HomeCareServiceType): string {
    switch (type) {
      case HomeCareServiceType.STAFF_NURSE:
        return 'Staff Nurse';
      case HomeCareServiceType.GDA_CAREGIVER:
        return 'GDA / Caregiver';
      case HomeCareServiceType.CRITICAL_CARE_NURSE:
        return 'Critical Care Nurse';
      default:
        return type;
    }
  }

  static getShiftTypeLabel(type: HomeCareShiftType): string {
    switch (type) {
      case HomeCareShiftType.MORNING:
        return 'Morning Shift (08:00 AM - 02:00 PM)';
      case HomeCareShiftType.EVENING:
        return 'Evening Shift (02:00 PM - 08:00 PM)';
      case HomeCareShiftType.NIGHT:
        return 'Night Shift (08:00 PM - 08:00 AM Next Day)';
      default:
        return type;
    }
  }

  static getStatusLabel(status: StaffAvailabilityStatus): string {
    switch (status) {
      case StaffAvailabilityStatus.AVAILABLE:
        return 'Available';
      case StaffAvailabilityStatus.CANCELLED:
        return 'Cancelled';
      default:
        return status;
    }
  }

  /**
   * Validates whether the staff member's clinical role permits the requested service capability
   */
  static validateStaffCapability(role: UserRole, serviceType: HomeCareServiceType): void {
    const allowed = ROLE_SERVICE_CAPABILITY_MAP[role];
    if (!allowed || !allowed.includes(serviceType)) {
      throw AppError.forbidden(
        `Staff role "${role}" is not authorized to declare service capability "${serviceType}". Allowed: [${allowed?.join(', ') || 'NONE'}]`,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
  }

  /**
   * Declares a new staff availability window
   */
  async createAvailability(
    userId: string,
    role: UserRole,
    input: CreateStaffAvailabilityInput,
    clientContext?: { ip?: string; userAgent?: string; requestId?: string }
  ): Promise<StaffAvailabilityResponse> {
    this.ensureDatabaseConnectionIfProduction();

    // 1. Validate clinical capability against staff role
    StaffAvailabilityService.validateStaffCapability(role, input.serviceType);

    // 2. Calculate deterministic shift boundary in Asia/Kolkata
    const shiftWindow = calculateShiftWindow(input.serviceDate, input.shiftType);

    if (!isDatabaseConnected()) {
      return this.createFallbackAvailability(userId, input, shiftWindow, clientContext);
    }

    // 3. Resolve associated Professional credential profile if present
    const professional = await prisma.professional.findUnique({
      where: { userId },
      select: { id: true },
    });

    // 4. Duplicate Check: Ensure no active availability for the exact same date and shift
    const existingExact = await prisma.staffAvailability.findFirst({
      where: {
        userId,
        serviceDate: shiftWindow.serviceDate,
        shiftType: input.shiftType,
        status: StaffAvailabilityStatus.AVAILABLE,
      },
    });

    if (existingExact) {
      throw AppError.conflict(
        `You already have an active availability declaration for ${input.serviceDate} (${input.shiftType} shift).`,
        ErrorCodes.CONFLICT
      );
    }

    // 5. Overlap Check: Ensure no conflicting time windows for the staff member
    const overlapping = await prisma.staffAvailability.findFirst({
      where: {
        userId,
        status: StaffAvailabilityStatus.AVAILABLE,
        startDateTime: { lt: shiftWindow.endDateTime },
        endDateTime: { gt: shiftWindow.startDateTime },
      },
    });

    if (overlapping) {
      throw AppError.conflict(
        'Requested shift window conflicts with an existing active availability window.',
        ErrorCodes.CONFLICT
      );
    }

    // 6. Persist availability record
    const availability = await prisma.staffAvailability.create({
      data: {
        userId,
        professionalId: professional?.id || null,
        serviceType: input.serviceType,
        shiftType: input.shiftType,
        serviceDate: shiftWindow.serviceDate,
        startDateTime: shiftWindow.startDateTime,
        endDateTime: shiftWindow.endDateTime,
        status: StaffAvailabilityStatus.AVAILABLE,
      },
    });

    // 7. Audit Event: STAFF_AVAILABILITY_CREATED (sanitized, zero credentials or PII)
    await auditService.record({
      actorId: userId,
      action: AuditAction.STAFF_AVAILABILITY_CREATED,
      resourceType: 'StaffAvailability',
      resourceId: availability.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        availabilityId: availability.id,
        serviceType: input.serviceType,
        shiftType: input.shiftType,
        serviceDate: input.serviceDate,
        durationHours: shiftWindow.durationHours,
      },
    });

    logger.info('Staff availability successfully created', {
      userId,
      availabilityId: availability.id,
      shiftType: input.shiftType,
      serviceDate: input.serviceDate,
    });

    return this.mapToResponse(availability);
  }

  /**
   * Retrieves all availability records for the authenticated staff member
   */
  async listStaffAvailabilities(userId: string): Promise<StaffAvailabilityResponse[]> {
    this.ensureDatabaseConnectionIfProduction();

    if (!isDatabaseConnected()) {
      const list = Array.from(StaffAvailabilityService.testAvailabilitiesStore.values())
        .filter((a) => a.userId === userId)
        .sort((a, b) => new Date(b.serviceDate).getTime() - new Date(a.serviceDate).getTime());
      return list.map((a) => this.mapToResponse(a));
    }

    const availabilities = await prisma.staffAvailability.findMany({
      where: { userId },
      orderBy: { serviceDate: 'desc' },
    });

    return availabilities.map((a) => this.mapToResponse(a));
  }

  /**
   * Retrieves a single availability record ensuring strict staff ownership (IDOR defense)
   */
  async getAvailabilityById(
    userId: string,
    availabilityId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<StaffAvailabilityResponse> {
    this.ensureDatabaseConnectionIfProduction();

    let availability: any = null;

    if (!isDatabaseConnected()) {
      availability = StaffAvailabilityService.testAvailabilitiesStore.get(availabilityId);
      if (availability && availability.userId !== userId) {
        availability = null; // IDOR defense
      }
    } else {
      availability = await prisma.staffAvailability.findFirst({
        where: {
          id: availabilityId,
          userId, // Strict ownership filter
        },
      });
    }

    if (!availability) {
      throw AppError.notFound('Staff availability not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Audit Event: STAFF_AVAILABILITY_VIEWED
    await auditService.record({
      actorId: userId,
      action: AuditAction.STAFF_AVAILABILITY_VIEWED,
      resourceType: 'StaffAvailability',
      resourceId: availability.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        availabilityId: availability.id,
      },
    });

    return this.mapToResponse(availability);
  }

  /**
   * Cancels a staff availability declaration if status permits and caller is the owner
   */
  async cancelAvailability(
    userId: string,
    availabilityId: string,
    input: CancelStaffAvailabilityInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<StaffAvailabilityResponse> {
    this.ensureDatabaseConnectionIfProduction();

    let availability: any = null;

    if (!isDatabaseConnected()) {
      availability = StaffAvailabilityService.testAvailabilitiesStore.get(availabilityId);
      if (availability && availability.userId !== userId) {
        availability = null;
      }
    } else {
      availability = await prisma.staffAvailability.findFirst({
        where: {
          id: availabilityId,
          userId,
        },
      });
    }

    if (!availability) {
      throw AppError.notFound('Staff availability not found for cancellation', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    if (availability.status === StaffAvailabilityStatus.CANCELLED) {
      throw AppError.badRequest('Availability is already cancelled', ErrorCodes.BAD_REQUEST);
    }

    const now = new Date();

    if (!isDatabaseConnected()) {
      availability.status = StaffAvailabilityStatus.CANCELLED;
      availability.cancellationReason = input.reason;
      availability.cancelledAt = now;
      availability.updatedAt = now;
      StaffAvailabilityService.testAvailabilitiesStore.set(availability.id, availability);
    } else {
      availability = await prisma.staffAvailability.update({
        where: { id: availability.id },
        data: {
          status: StaffAvailabilityStatus.CANCELLED,
          cancellationReason: input.reason,
          cancelledAt: now,
        },
      });
    }

    // Audit Event: STAFF_AVAILABILITY_CANCELLED
    await auditService.record({
      actorId: userId,
      action: AuditAction.STAFF_AVAILABILITY_CANCELLED,
      resourceType: 'StaffAvailability',
      resourceId: availability.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        availabilityId: availability.id,
        cancellationReasonLength: input.reason.length,
      },
    });

    logger.info('Staff availability cancelled by staff member', {
      userId,
      availabilityId: availability.id,
    });

    return this.mapToResponse(availability);
  }

  private mapToResponse(availability: any): StaffAvailabilityResponse {
    const serviceDateStr =
      availability.serviceDate instanceof Date
        ? availability.serviceDate.toISOString().split('T')[0]
        : String(availability.serviceDate).split('T')[0];

    const shiftWindow = calculateShiftWindow(serviceDateStr, availability.shiftType);

    const isCancellable = availability.status === StaffAvailabilityStatus.AVAILABLE;

    return {
      id: availability.id,
      userId: availability.userId,
      professionalId: availability.professionalId ?? null,
      serviceType: availability.serviceType,
      serviceTypeLabel: StaffAvailabilityService.getServiceTypeLabel(availability.serviceType),
      shiftType: availability.shiftType,
      shiftTypeLabel: StaffAvailabilityService.getShiftTypeLabel(availability.shiftType),
      serviceDate: serviceDateStr,
      startDateTime:
        availability.startDateTime instanceof Date
          ? availability.startDateTime.toISOString()
          : String(availability.startDateTime),
      endDateTime:
        availability.endDateTime instanceof Date
          ? availability.endDateTime.toISOString()
          : String(availability.endDateTime),
      shiftDisplay: {
        startTime: shiftWindow.istDisplayStart,
        endTime: shiftWindow.istDisplayEnd,
        durationHours: shiftWindow.durationHours,
      },
      status: availability.status,
      statusLabel: StaffAvailabilityService.getStatusLabel(availability.status),
      cancellationReason: availability.cancellationReason ?? null,
      cancelledAt:
        availability.cancelledAt instanceof Date
          ? availability.cancelledAt.toISOString()
          : availability.cancelledAt
            ? String(availability.cancelledAt)
            : null,
      isCancellable,
      createdAt:
        availability.createdAt instanceof Date
          ? availability.createdAt.toISOString()
          : String(availability.createdAt),
      updatedAt:
        availability.updatedAt instanceof Date
          ? availability.updatedAt.toISOString()
          : String(availability.updatedAt),
    };
  }

  private createFallbackAvailability(
    userId: string,
    input: CreateStaffAvailabilityInput,
    shiftWindow: any,
    clientContext?: { ip?: string; userAgent?: string }
  ): StaffAvailabilityResponse {
    // 1. Duplicate check in fallback store
    const existingList = Array.from(StaffAvailabilityService.testAvailabilitiesStore.values()).filter(
      (a) => a.userId === userId && a.status === StaffAvailabilityStatus.AVAILABLE
    );

    const isDuplicate = existingList.some(
      (a) =>
        a.serviceDate === input.serviceDate &&
        a.shiftType === input.shiftType
    );

    if (isDuplicate) {
      throw AppError.conflict(
        `You already have an active availability declaration for ${input.serviceDate} (${input.shiftType} shift).`,
        ErrorCodes.CONFLICT
      );
    }

    // 2. Overlap check in fallback store
    const hasOverlap = existingList.some((a) => {
      const aStart = new Date(a.startDateTime).getTime();
      const aEnd = new Date(a.endDateTime).getTime();
      const candStart = shiftWindow.startDateTime.getTime();
      const candEnd = shiftWindow.endDateTime.getTime();
      return candStart < aEnd && candEnd > aStart;
    });

    if (hasOverlap) {
      throw AppError.conflict(
        'Requested shift window conflicts with an existing active availability window.',
        ErrorCodes.CONFLICT
      );
    }

    const id = `staff-avail-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date();

    const record = {
      id,
      userId,
      professionalId: `prof-rec-${userId}`,
      serviceType: input.serviceType,
      shiftType: input.shiftType,
      serviceDate: input.serviceDate,
      startDateTime: shiftWindow.startDateTime,
      endDateTime: shiftWindow.endDateTime,
      status: StaffAvailabilityStatus.AVAILABLE,
      cancellationReason: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    };

    StaffAvailabilityService.testAvailabilitiesStore.set(id, record);

    // Audit Event
    auditService.record({
      actorId: userId,
      action: AuditAction.STAFF_AVAILABILITY_CREATED,
      resourceType: 'StaffAvailability',
      resourceId: id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        availabilityId: id,
        serviceType: input.serviceType,
        shiftType: input.shiftType,
        serviceDate: input.serviceDate,
        durationHours: shiftWindow.durationHours,
      },
    });

    return this.mapToResponse(record);
  }
}

export const staffAvailabilityService = new StaffAvailabilityService();
