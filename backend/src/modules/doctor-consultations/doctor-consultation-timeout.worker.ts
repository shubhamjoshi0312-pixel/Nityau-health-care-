import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { disconnectDatabase, prisma } from '../../database/prisma.js';

const DEFAULT_BATCH_SIZE = 50;

function requiredDelegate<T>(value: T | undefined, name: string): T {
  if (!value) throw new Error(`Doctor consultation timeout worker delegate is unavailable: ${name}`);
  return value;
}

export function shouldExpireUnpaidConsultation(
  consultation: { status: string; expiresAt: Date | string | null },
  now: Date = new Date()
): boolean {
  return consultation.status === 'PAYMENT_PENDING' &&
    consultation.expiresAt !== null &&
    new Date(consultation.expiresAt).getTime() <= now.getTime();
}

export function shouldMarkDoctorNoAnswer(
  consultation: { status: string; ringExpiresAt: Date | string | null },
  now: Date = new Date()
): boolean {
  return consultation.status === 'RINGING' &&
    consultation.ringExpiresAt !== null &&
    new Date(consultation.ringExpiresAt).getTime() <= now.getTime();
}

/**
 * Scheduled fallback for consultation deadlines. All state transitions use
 * compare-and-set updateMany predicates inside transactions, so the worker may
 * safely overlap with the existing lazy route fallbacks.
 *
 * Captured payments are never treated as unpaid expiry. A timed-out paid ring is
 * marked DOCTOR_NO_ANSWER and emits a review notification; it is NOT refunded
 * here because only a verified payment-provider refund can settle that liability.
 */
export async function processDoctorConsultationTimeoutBatch(options?: {
  batchSize?: number;
  now?: Date;
}): Promise<{ scannedUnpaid: number; expiredUnpaid: number; scannedRings: number; timedOutRings: number }> {
  const now = options?.now ?? new Date();
  const batchSize = Math.min(100, Math.max(1, Math.trunc(options?.batchSize ?? DEFAULT_BATCH_SIZE)));
  const consultation = prisma.doctorConsultation;
  const events = prisma.consultationEvent;
  const outbox = prisma.consultationOutboxEvent;
  const availability = prisma.doctorLiveAvailability;
  if (!consultation || !events || !outbox || !availability) {
    throw new Error('Doctor consultation timeout worker database delegates are unavailable.');
  }

  const [unpaid, rings] = await Promise.all([
    consultation.findMany({
      where: { status: 'PAYMENT_PENDING', expiresAt: { lte: now } },
      orderBy: { expiresAt: 'asc' },
      take: batchSize,
      select: { id: true, patientId: true, expiresAt: true },
    }) as Promise<any[]>,
    consultation.findMany({
      where: { status: 'RINGING', ringExpiresAt: { lte: now } },
      orderBy: { ringExpiresAt: 'asc' },
      take: batchSize,
      select: { id: true, patientId: true, doctorProfileId: true, doctorUserId: true, ringExpiresAt: true },
    }) as Promise<any[]>,
  ]);

  const totals = {
    scannedUnpaid: unpaid.length,
    expiredUnpaid: 0,
    scannedRings: rings.length,
    timedOutRings: 0,
  };

  for (const item of unpaid) {
    await prisma.$transaction(async (tx) => {
      const changed = await requiredDelegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
        where: { id: item.id, status: 'PAYMENT_PENDING', expiresAt: { lte: now } },
        data: {
          status: 'PAYMENT_EXPIRED',
          endedAt: now,
          failureReason: 'Payment was not authorized before the booking intent expired.',
        },
      });
      if (changed.count !== 1) return;
      await requiredDelegate(tx.consultationEvent, 'consultationEvent').create({
        data: {
          consultationId: item.id,
          eventType: 'PAYMENT_EXPIRED',
          actorUserId: null,
          metadata: { expiredAt: now.toISOString(), beforePaymentAuthorization: true, source: 'timeout-worker' },
        },
      });
      await requiredDelegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
        data: {
          dedupeKey: `consultation:${item.id}:payment-expired`,
          aggregateType: 'DOCTOR_CONSULTATION',
          aggregateId: item.id,
          eventType: 'PAYMENT_EXPIRED',
          payload: { consultationId: item.id, patientId: item.patientId },
        },
      });
      totals.expiredUnpaid += 1;
    }, { isolationLevel: 'Serializable', timeout: 10000 });
  }

  for (const item of rings) {
    await prisma.$transaction(async (tx) => {
      const changed = await requiredDelegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
        where: {
          id: item.id,
          doctorProfileId: item.doctorProfileId,
          doctorUserId: item.doctorUserId,
          status: 'RINGING',
          ringExpiresAt: { lte: now },
        },
        data: {
          status: 'DOCTOR_NO_ANSWER',
          endedAt: now,
          failureReason: 'Doctor did not respond before the call invitation expired.',
        },
      });
      if (changed.count !== 1) return;
      await requiredDelegate(tx.consultationEvent, 'consultationEvent').create({
        data: {
          consultationId: item.id,
          eventType: 'DOCTOR_NO_ANSWER',
          actorUserId: null,
          metadata: { expiredAt: now.toISOString(), ringTimeoutSeconds: 120, source: 'timeout-worker' },
        },
      });
      await requiredDelegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
        data: {
          dedupeKey: `consultation:${item.id}:doctor-no-answer`,
          aggregateType: 'DOCTOR_CONSULTATION',
          aggregateId: item.id,
          eventType: 'DOCTOR_NO_ANSWER',
          payload: { consultationId: item.id, patientId: item.patientId },
        },
      });
      await requiredDelegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
        where: {
          doctorProfileId: item.doctorProfileId,
          status: 'ONLINE',
          lastHeartbeatAt: { gte: new Date(now.getTime() - 60_000) },
        },
        data: { acceptingCalls: true, statusChangedAt: now },
      });
      totals.timedOutRings += 1;
    }, { isolationLevel: 'Serializable', timeout: 10000 });
  }

  return totals;
}

// One-shot command: npm run worker:doctor-consultation-timeouts
const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  try {
    console.info('[doctor-consultation-timeouts] batch finished', await processDoctorConsultationTimeoutBatch());
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown timeout worker failure';
    console.error('[doctor-consultation-timeouts] batch failed', message.replace(/[\\r\\n\\t]+/g, ' ').slice(0, 500));
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}
