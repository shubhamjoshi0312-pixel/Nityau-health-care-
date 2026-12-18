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
      select: { id: true, patient: { select: { userId: true } } },
    });
    if (!booking?.patient?.userId) return false;
    return createPatientNotification({
      ...input,
      userId: booking.patient.userId,
      targetType: 'MARKETPLACE_BOOKING',
      targetId: booking.id,
      dedupeKey: `marketplace-booking:${booking.id}:${dedupeSuffix}`,
    });
  } catch (error) {
    console.error('[patient-notifications] Could not resolve booking owner:', error);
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
      select: {
        id: true,
        type: true,
        titleHi: true,
        titleEn: true,
        bodyHi: true,
        bodyEn: true,
        targetType: true,
        targetId: true,
        readAt: true,
        createdAt: true,
      },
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
