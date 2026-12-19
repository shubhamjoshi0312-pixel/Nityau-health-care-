import { prisma } from '../../database/prisma.js';

export interface PatientNotificationInput {
  userId: string;
  type: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
  targetType?: string;
  targetId?: string;
  dedupeKey: string;
}

/**
 * Persistent in-app notifications. Delivery failures must never roll back a booking/payment action.
 * Notification payloads intentionally contain no clinical notes, patient address, or report content.
 */
export async function createPatientNotification(
  input: PatientNotificationInput
): Promise<boolean> {
  try {
    await prisma.patientNotification.create({
      data: {
        userId: input.userId,
        type: input.type,
        titleHi: input.titleHi,
        titleEn: input.titleEn,
        bodyHi: input.bodyHi,
        bodyEn: input.bodyEn,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        dedupeKey: input.dedupeKey,
      },
    });
    return true;
  } catch (error: any) {
    // Replayed requests are expected to hit the unique dedupe key.
    if (error?.code === 'P2002') return false;
    console.error('[patient-notifications] Failed to persist notification:', error);
    return false;
  }
}

export async function notifyPatientForMarketplaceBooking(
  bookingId: string,
  input: Omit<PatientNotificationInput, 'userId' | 'targetType' | 'targetId' | 'dedupeKey'>,
  dedupeSuffix: string
): Promise<boolean> {
  try {
    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) return false;
    const patient = await prisma.patient.findUnique({
      where: { id: String(booking.patientId) },
    });
    if (!patient?.userId) return false;
    return createPatientNotification({
      ...input,
      userId: patient.userId,
      targetType: 'MARKETPLACE_BOOKING',
      targetId: booking.id,
      dedupeKey: `marketplace-booking:${booking.id}:${dedupeSuffix}`,
    });
  } catch (error) {
    console.error('[patient-notifications] Could not resolve booking owner:', error);
    return false;
  }
}


/** Creates a partner-safe alert for a new booking without exposing patient clinical or address data. */
export async function notifyPartnerForMarketplaceBooking(
  bookingId: string
): Promise<boolean> {
  try {
    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
      include: { partnerProfile: { select: { userId: true } } },
    });
    const partnerUserId = booking?.partnerProfile?.userId;
    if (!booking || !partnerUserId) return false;
    return createPatientNotification({
      userId: partnerUserId,
      type: 'PARTNER_NEW_BOOKING',
      titleHi: 'नई बुकिंग मिली है',
      titleEn: 'New booking received',
      bodyHi: 'आपके पोर्टल पर नई बुकिंग आई है। विवरण देखने के लिए अपना बुकिंग पेज खोलें।',
      bodyEn: 'A new booking is available. Open your bookings page to review the details.',
      targetType: 'MARKETPLACE_BOOKING',
      targetId: booking.id,
      dedupeKey: 'partner-new-booking:' + booking.id + ':' + partnerUserId,
    });
  } catch (error) {
    console.error('[partner-notifications] Could not resolve booking partner:', error);
    return false;
  }
}


export async function notifyPartnerForMarketplaceBookingEvent(
  bookingId: string,
  input: Omit<PatientNotificationInput, 'userId' | 'targetType' | 'targetId' | 'dedupeKey'>,
  dedupeSuffix: string
): Promise<boolean> {
  try {
    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
      include: { partnerProfile: { select: { userId: true } } },
    });
    const partnerUserId = booking?.partnerProfile?.userId;
    if (!booking || !partnerUserId) return false;
    return createPatientNotification({
      ...input,
      userId: partnerUserId,
      targetType: 'MARKETPLACE_BOOKING',
      targetId: booking.id,
      dedupeKey: 'partner-marketplace-booking:' + booking.id + ':' + dedupeSuffix,
    });
  } catch (error) {
    console.error('[partner-notifications] Could not create booking event notification:', error);
    return false;
  }
}

export async function listPatientNotifications(userId: string, limit = 30) {
  const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit) || 30));
  const [items, unreadCount] = await Promise.all([
    prisma.patientNotification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
    }),
    prisma.patientNotification.count({ where: { userId, readAt: null } }),
  ]);
  return { items, unreadCount };
}

export async function markPatientNotificationRead(userId: string, notificationId: string) {
  const result = await prisma.patientNotification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { updated: result.count === 1 };
}

export async function markAllPatientNotificationsRead(userId: string) {
  const result = await prisma.patientNotification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { updatedCount: result.count };
}
