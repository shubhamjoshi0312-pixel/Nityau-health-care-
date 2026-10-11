import {
  AuditAction,
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
} from '@prisma/client';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { logger } from '../../common/utils/logger.util.js';
import { generateBookingReference } from '../../common/utils/booking-reference.util.js';
import { calculateShiftWindow } from '../../common/utils/shift-time.util.js';
import { patientService } from '../patient/patient.service.js';
import { env } from '../../config/env.js';
import {
  CancelHomeCareBookingInput,
  CreateHomeCareBookingInput,
  HomeCareBookingResponse,
} from './home-care.types.js';

export class HomeCareService {
  /**
   * In-memory test store used ONLY when database is offline in development / test environments.
   * Production paths strictly reject disconnected database states.
   */
  private static testBookingsStore: Map<string, any> = new Map();

  static clearTestStore(): void {
    HomeCareService.testBookingsStore.clear();
  }

  static getTestStore(): Map<string, any> {
    return HomeCareService.testBookingsStore;
  }

  /**
   * Production guard: strictly forbids fallback execution when running in production
   */
  private ensureDatabaseConnectionIfProduction(): void {
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error('CRITICAL: Cannot execute home care booking operation in production without active PostgreSQL connection.');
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

  static getStatusLabel(status: HomeCareBookingStatus): string {
    switch (status) {
      case HomeCareBookingStatus.REQUESTED:
        return 'Booking Requested';
      case HomeCareBookingStatus.PAYMENT_PENDING:
        return 'Payment Pending';
      case HomeCareBookingStatus.PAID:
        return 'Payment Confirmed';
      case HomeCareBookingStatus.ASSIGNING:
        return 'Assigning Healthcare Staff';
      case HomeCareBookingStatus.ASSIGNED:
        return 'Staff Assigned';
      case HomeCareBookingStatus.ACCEPTED:
        return 'Staff Confirmed';
      case HomeCareBookingStatus.ARRIVING:
        return 'Staff Arriving';
      case HomeCareBookingStatus.START_OTP_VERIFIED:
        return 'Duty Started';
      case HomeCareBookingStatus.IN_PROGRESS:
        return 'Care In Progress';
      case HomeCareBookingStatus.COMPLETED:
        return 'Care Completed';
      case HomeCareBookingStatus.SETTLEMENT_PENDING:
        return 'Settlement Pending';
      case HomeCareBookingStatus.SETTLED:
        return 'Settled';
      case HomeCareBookingStatus.CANCELLED:
        return 'Cancelled';
      case HomeCareBookingStatus.REFUNDED:
        return 'Refunded';
      case HomeCareBookingStatus.DISPUTED:
        return 'Under Dispute';
      default:
        return status;
    }
  }

  /**
   * Resolves the Patient entity corresponding to the authenticated userId
   */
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
      // Ensure Patient profile exists
      const profile = await patientService.getProfile(userId);
      patient = { id: profile.id, patientId: profile.patientId };
    }

    return patient;
  }

  /**
   * Creates a new Home Care Booking request
   */
  async createBooking(
    userId: string,
    input: CreateHomeCareBookingInput,
    clientContext?: { ip?: string; userAgent?: string; requestId?: string }
  ): Promise<HomeCareBookingResponse> {
    const patient = await this.getPatientForUser(userId);

    // Calculate deterministic IST shift boundaries
    const shiftWindow = calculateShiftWindow(input.serviceDate, input.shiftType);

    if (!isDatabaseConnected()) {
      return this.createFallbackBooking(patient.id, input, shiftWindow, clientContext);
    }

    let booking: any = null;
    let attempts = 0;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
      try {
        const bookingReference = generateBookingReference();

        booking = await prisma.homeCareBooking.create({
          data: {
            bookingReference,
            patientId: patient.id,
            serviceType: input.serviceType,
            shiftType: input.shiftType,
            serviceDate: shiftWindow.serviceDate,
            startDateTime: shiftWindow.startDateTime,
            endDateTime: shiftWindow.endDateTime,
            address: input.address,
            landmark: input.landmark,
            city: input.city,
            state: input.state,
            pincode: input.pincode,
            patientNotes: input.patientNotes,
            careRequirements: input.careRequirements,
            status: HomeCareBookingStatus.REQUESTED,
          },
        });

        // Audit Event: HOME_CARE_BOOKING_CREATED (never logs complete service address or patient notes)
        await auditService.record({
          actorId: userId,
          action: AuditAction.HOME_CARE_BOOKING_CREATED,
          resourceType: 'HomeCareBooking',
          resourceId: booking.bookingReference,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            bookingReference: booking.bookingReference,
            serviceType: input.serviceType,
            shiftType: input.shiftType,
            serviceDate: input.serviceDate,
            durationHours: shiftWindow.durationHours,
          },
        });

        logger.info('Home care booking successfully created', {
          userId,
          bookingReference: booking.bookingReference,
          serviceType: input.serviceType,
        });

        break;
      } catch (error: any) {
        if (error?.code === 'P2002') {
          // Collision on booking_reference: retry with fresh random reference
          attempts++;
          if (attempts >= maxAttempts) {
            logger.error('Failed to allocate unique Home Care Booking reference after max retries', { userId });
            throw AppError.internal('Could not allocate unique booking reference. Please retry.');
          }
        } else {
          logger.error('Database error during home care booking creation', { error: error?.message, userId });
          throw AppError.internal('Failed to record home care booking request');
        }
      }
    }

    if (!booking) {
      throw AppError.internal('Unable to create home care booking');
    }

    return this.mapToResponse(booking);
  }

  /**
   * Retrieves all home care bookings for the authenticated patient
   */
  async listPatientBookings(userId: string): Promise<HomeCareBookingResponse[]> {
    const patient = await this.getPatientForUser(userId);

    if (!isDatabaseConnected()) {
      const list = Array.from(HomeCareService.testBookingsStore.values())
        .filter((b) => b.patientId === patient.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return list.map((b) => this.mapToResponse(b));
    }

    const bookings = await prisma.homeCareBooking.findMany({
      where: { patientId: patient.id },
      orderBy: { createdAt: 'desc' },
    });

    return bookings.map((b) => this.mapToResponse(b));
  }

  /**
   * Retrieves a single home care booking ensuring strict patient ownership
   */
  async getBookingById(
    userId: string,
    bookingIdOrRef: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareBookingResponse> {
    const patient = await this.getPatientForUser(userId);

    let booking: any = null;

    if (!isDatabaseConnected()) {
      booking = Array.from(HomeCareService.testBookingsStore.values()).find(
        (b) => (b.id === bookingIdOrRef || b.bookingReference === bookingIdOrRef) && b.patientId === patient.id
      );
    } else {
      booking = await prisma.homeCareBooking.findFirst({
        where: {
          AND: [
            { patientId: patient.id },
            {
              OR: [{ id: bookingIdOrRef }, { bookingReference: bookingIdOrRef }],
            },
          ],
        },
      });
    }

    if (!booking) {
      throw AppError.notFound('Home care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Audit Event: HOME_CARE_BOOKING_VIEWED
    await auditService.record({
      actorId: userId,
      action: AuditAction.HOME_CARE_BOOKING_VIEWED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.bookingReference,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        bookingReference: booking.bookingReference,
      },
    });

    return this.mapToResponse(booking);
  }

  /**
   * Cancels a booking if status permits and caller is the owner
   */
  async cancelBooking(
    userId: string,
    bookingIdOrRef: string,
    input: CancelHomeCareBookingInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareBookingResponse> {
    const patient = await this.getPatientForUser(userId);

    let booking: any = null;

    if (!isDatabaseConnected()) {
      booking = Array.from(HomeCareService.testBookingsStore.values()).find(
        (b) => (b.id === bookingIdOrRef || b.bookingReference === bookingIdOrRef) && b.patientId === patient.id
      );
    } else {
      booking = await prisma.homeCareBooking.findFirst({
        where: {
          AND: [
            { patientId: patient.id },
            {
              OR: [{ id: bookingIdOrRef }, { bookingReference: bookingIdOrRef }],
            },
          ],
        },
      });
    }

    if (!booking) {
      throw AppError.notFound('Home care booking not found for cancellation', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // State machine check
    if (booking.status === HomeCareBookingStatus.CANCELLED) {
      throw AppError.badRequest('Booking is already cancelled', ErrorCodes.BAD_REQUEST);
    }

    const nonCancellableStates: HomeCareBookingStatus[] = [
      HomeCareBookingStatus.IN_PROGRESS,
      HomeCareBookingStatus.COMPLETED,
      HomeCareBookingStatus.START_OTP_VERIFIED,
      HomeCareBookingStatus.SETTLEMENT_PENDING,
      HomeCareBookingStatus.SETTLED,
    ];

    if (nonCancellableStates.includes(booking.status)) {
      throw AppError.badRequest(
        `Cannot cancel booking in ${booking.status} status. Please contact healthcare support.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    const now = new Date();

    if (!isDatabaseConnected()) {
      booking.status = HomeCareBookingStatus.CANCELLED;
      booking.cancellationReason = input.reason;
      booking.cancelledAt = now;
      booking.updatedAt = now;
      HomeCareService.testBookingsStore.set(booking.id, booking);
    } else {
      booking = await prisma.homeCareBooking.update({
        where: { id: booking.id },
        data: {
          status: HomeCareBookingStatus.CANCELLED,
          cancellationReason: input.reason,
          cancelledAt: now,
        },
      });
    }

    // Audit Event: HOME_CARE_BOOKING_CANCELLED
    await auditService.record({
      actorId: userId,
      action: AuditAction.HOME_CARE_BOOKING_CANCELLED,
      resourceType: 'HomeCareBooking',
      resourceId: booking.bookingReference,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        bookingReference: booking.bookingReference,
        cancellationReasonLength: input.reason.length,
      },
    });

    logger.info('Home care booking cancelled by patient', {
      userId,
      bookingReference: booking.bookingReference,
    });

    return this.mapToResponse(booking);
  }

  private mapToResponse(booking: any): HomeCareBookingResponse {
    const shiftWindow = calculateShiftWindow(
      booking.serviceDate instanceof Date ? booking.serviceDate.toISOString().split('T')[0] : booking.serviceDate,
      booking.shiftType
    );

    const isCancellable =
      booking.status !== HomeCareBookingStatus.CANCELLED &&
      booking.status !== HomeCareBookingStatus.COMPLETED &&
      booking.status !== HomeCareBookingStatus.IN_PROGRESS &&
      booking.status !== HomeCareBookingStatus.START_OTP_VERIFIED;

    return {
      id: booking.id,
      bookingReference: booking.bookingReference,
      patientId: booking.patientId,
      serviceType: booking.serviceType,
      serviceTypeLabel: HomeCareService.getServiceTypeLabel(booking.serviceType),
      shiftType: booking.shiftType,
      shiftTypeLabel: HomeCareService.getShiftTypeLabel(booking.shiftType),
      serviceDate:
        booking.serviceDate instanceof Date ? booking.serviceDate.toISOString().split('T')[0] : booking.serviceDate,
      startDateTime:
        booking.startDateTime instanceof Date ? booking.startDateTime.toISOString() : booking.startDateTime,
      endDateTime: booking.endDateTime instanceof Date ? booking.endDateTime.toISOString() : booking.endDateTime,
      shiftDisplay: {
        startTime: shiftWindow.istDisplayStart,
        endTime: shiftWindow.istDisplayEnd,
        durationHours: shiftWindow.durationHours,
      },
      address: {
        line: booking.address,
        landmark: booking.landmark,
        city: booking.city,
        state: booking.state,
        pincode: booking.pincode,
      },
      patientNotes: booking.patientNotes,
      careRequirements: booking.careRequirements,
      status: booking.status,
      statusLabel: HomeCareService.getStatusLabel(booking.status),
      cancellationReason: booking.cancellationReason,
      cancelledAt:
        booking.cancelledAt instanceof Date
          ? booking.cancelledAt.toISOString()
          : booking.cancelledAt
            ? String(booking.cancelledAt)
            : null,
      isCancellable,
      createdAt: booking.createdAt instanceof Date ? booking.createdAt.toISOString() : booking.createdAt,
      updatedAt: booking.updatedAt instanceof Date ? booking.updatedAt.toISOString() : booking.updatedAt,
    };
  }

  private createFallbackBooking(
    patientId: string,
    input: CreateHomeCareBookingInput,
    shiftWindow: any,
    clientContext?: { ip?: string; userAgent?: string }
  ): HomeCareBookingResponse {
    const bookingReference = generateBookingReference();
    const id = `hc-booking-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date();

    const record = {
      id,
      bookingReference,
      patientId,
      serviceType: input.serviceType,
      shiftType: input.shiftType,
      serviceDate: shiftWindow.serviceDate,
      startDateTime: shiftWindow.startDateTime,
      endDateTime: shiftWindow.endDateTime,
      address: input.address,
      landmark: input.landmark || null,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
      patientNotes: input.patientNotes || null,
      careRequirements: input.careRequirements || null,
      status: HomeCareBookingStatus.REQUESTED,
      cancellationReason: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    };

    HomeCareService.testBookingsStore.set(id, record);

    // Audit Event
    auditService.record({
      actorId: patientId,
      action: AuditAction.HOME_CARE_BOOKING_CREATED,
      resourceType: 'HomeCareBooking',
      resourceId: bookingReference,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        bookingReference,
        serviceType: input.serviceType,
        shiftType: input.shiftType,
      },
    });

    return this.mapToResponse(record);
  }
}

export const homeCareService = new HomeCareService();
