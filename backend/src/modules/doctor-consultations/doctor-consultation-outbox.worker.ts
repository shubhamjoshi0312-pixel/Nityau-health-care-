import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { disconnectDatabase, isPrismaUniqueConstraintError, prisma } from '../../database/prisma.js';

const MAX_ATTEMPTS = 8;
const STALE_PROCESSING_MS = 5 * 60 * 1000;

export interface ConsultationNotificationCopy {
  type: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
}

export function consultationNotificationCopy(eventType: string): ConsultationNotificationCopy | null {
  const copies: Record<string, ConsultationNotificationCopy> = {
    PAYMENT_EXPIRED: {
      type: 'CONSULTATION_PAYMENT_EXPIRED',
      titleHi: 'परामर्श अनुरोध समाप्त',
      titleEn: 'Consultation request expired',
      bodyHi: 'भुगतान समय पर सत्यापित नहीं हुआ। डॉक्टर को कॉल नहीं भेजी गई।',
      bodyEn: 'Payment was not verified in time. The doctor was not called.',
    },
    PATIENT_CANCELLED: {
      type: 'CONSULTATION_CANCELLED',
      titleHi: 'परामर्श अनुरोध रद्द',
      titleEn: 'Consultation request cancelled',
      bodyHi: 'आपका भुगतान-पूर्व परामर्श अनुरोध रद्द कर दिया गया है।',
      bodyEn: 'Your consultation request was cancelled before payment authorization.',
    },
    DOCTOR_NO_ANSWER: {
      type: 'CONSULTATION_NO_ANSWER',
      titleHi: 'डॉक्टर ने अनुरोध का उत्तर नहीं दिया',
      titleEn: 'Doctor did not answer',
      bodyHi: 'अनुरोध की समय-सीमा समाप्त हो गई। सहायता के लिए दूसरा डॉक्टर चुनें।',
      bodyEn: 'The request timed out. You can choose another doctor or contact support.',
    },
    DOCTOR_DECLINED: {
      type: 'CONSULTATION_DECLINED',
      titleHi: 'डॉक्टर ने अनुरोध स्वीकार नहीं किया',
      titleEn: 'Doctor declined the request',
      bodyHi: 'डॉक्टर इस समय आपका अनुरोध नहीं ले पाएँगे। कृपया दूसरा समय या डॉक्टर चुनें।',
      bodyEn: 'The doctor cannot take this request right now. Please choose another time or doctor.',
    },
    DOCTOR_ACCEPTED: {
      type: 'CONSULTATION_ACCEPTED',
      titleHi: 'डॉक्टर ने अनुरोध स्वीकार किया',
      titleEn: 'Doctor accepted your request',
      bodyHi: 'डॉक्टर ने आपका अनुरोध स्वीकार कर लिया है। सुरक्षित कॉल स्क्रीन खुलने पर आगे बढ़ें।',
      bodyEn: 'The doctor accepted your request. Continue when the secure call screen becomes available.',
    },
    PRESCRIPTION_FINALIZED: {
      type: 'CONSULTATION_PRESCRIPTION_READY',
      titleHi: 'आपकी परामर्श पर्ची तैयार है',
      titleEn: 'Your consultation prescription is ready',
      bodyHi: 'डॉक्टर ने आपकी पर्ची आपके सुरक्षित रिकॉर्ड में जारी कर दी है।',
      bodyEn: 'Your doctor has issued a prescription to your secure patient record.',
    },
    CONSULTATION_COMPLETED: {
      type: 'CONSULTATION_COMPLETED',
      titleHi: 'परामर्श पूरा हुआ',
      titleEn: 'Consultation completed',
      bodyHi: 'आपका ऑनलाइन परामर्श पूरा हो गया है। उपलब्ध होने पर पर्ची आपके रिकॉर्ड में दिखाई जाएगी।',
      bodyEn: 'Your online consultation is complete. The prescription will appear in your records when available.',
    },
    CONSULTATION_FAILED: {
      type: 'CONSULTATION_FAILED',
      titleHi: 'परामर्श पूरा नहीं हो सका',
      titleEn: 'Consultation could not be completed',
      bodyHi: 'तकनीकी समस्या के कारण परामर्श पूरा नहीं हो सका। भुगतान की स्थिति की जाँच सहायता टीम करेगी।',
      bodyEn: 'A technical issue prevented completion. Support will review the payment status.',
    },
  };
  return copies[eventType] ?? null;
}

export function consultationOutboxRetryDelayMs(attempt: number): number {
  const safeAttempt = Math.max(1, Math.trunc(attempt) || 1);
  return Math.min(60, 2 ** Math.min(6, safeAttempt - 1)) * 60_000;
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Unknown delivery error';
  return message.replace(/[\r\n\t]+/g, ' ').slice(0, 500);
}

/**
 * Delivers consultation lifecycle events to the patient's persistent in-app inbox.
 * The worker is at-least-once: notification dedupe keys make retries safe after a crash.
 * It never sends SMS/WhatsApp and never includes clinical notes or patient contact details.
 */
export async function processDoctorConsultationOutboxBatch(options?: {
  batchSize?: number;
  now?: Date;
}): Promise<{ claimed: number; delivered: number; retried: number; deadLettered: number }> {
  const now = options?.now ?? new Date();
  const batchSize = Math.min(100, Math.max(1, Math.trunc(options?.batchSize ?? 25)));
  const outbox = prisma.consultationOutboxEvent;
  if (!outbox) throw new Error('Consultation outbox database delegate is unavailable.');

  // Recover work abandoned by a process crash after its five-minute processing lease.
  await outbox.updateMany({
    where: {
      status: 'PROCESSING',
      updatedAt: { lt: new Date(now.getTime() - STALE_PROCESSING_MS) },
    },
    data: { status: 'RETRY', availableAt: now, lastError: 'Recovered expired processing lease.' },
  });

  const due = await outbox.findMany({
    where: {
      status: { in: ['PENDING', 'RETRY'] },
      availableAt: { lte: now },
    },
    orderBy: { createdAt: 'asc' },
    take: batchSize,
  }) as any[];

  const totals = { claimed: 0, delivered: 0, retried: 0, deadLettered: 0 };

  for (const event of due) {
    const claim = await outbox.updateMany({
      where: {
        id: event.id,
        status: { in: ['PENDING', 'RETRY'] },
        availableAt: { lte: now },
      },
      data: { status: 'PROCESSING', attempts: { increment: 1 } },
    });
    if (claim.count !== 1) continue;
    totals.claimed += 1;
    const attempt = Number(event.attempts ?? 0) + 1;

    try {
      const copy = consultationNotificationCopy(String(event.eventType));
      if (!copy) {
        await outbox.updateMany({
          where: { id: event.id, status: 'PROCESSING' },
          data: {
            status: 'DEAD_LETTER',
            processedAt: now,
            lastError: 'Unsupported consultation outbox event type.',
          },
        });
        totals.deadLettered += 1;
        continue;
      }

      const consultation = await prisma.doctorConsultation?.findUnique({
        where: { id: String(event.aggregateId) },
        include: { patient: true },
      }) as any;
      const patientUserId = consultation?.patient?.userId;
      if (!consultation || !patientUserId) {
        throw new Error('Consultation or patient notification recipient was not found.');
      }

      try {
        await prisma.patientNotification.create({
          data: {
            userId: patientUserId,
            type: copy.type,
            titleHi: copy.titleHi,
            titleEn: copy.titleEn,
            bodyHi: copy.bodyHi,
            bodyEn: copy.bodyEn,
            targetType: 'DOCTOR_CONSULTATION',
            targetId: String(event.aggregateId),
            dedupeKey: `doctor-consultation-outbox:${String(event.id)}:patient`,
          },
        });
      } catch (error) {
        // A previous attempt may have persisted the notification before the worker crashed.
        if (!isPrismaUniqueConstraintError(error)) throw error;
      }

      await outbox.updateMany({
        where: { id: event.id, status: 'PROCESSING' },
        data: { status: 'DELIVERED', processedAt: now, lastError: null },
      });
      totals.delivered += 1;
    } catch (error) {
      const deadLetter = attempt >= MAX_ATTEMPTS;
      await outbox.updateMany({
        where: { id: event.id, status: 'PROCESSING' },
        data: {
          status: deadLetter ? 'DEAD_LETTER' : 'RETRY',
          availableAt: deadLetter ? now : new Date(now.getTime() + consultationOutboxRetryDelayMs(attempt)),
          lastError: safeErrorMessage(error),
          ...(deadLetter ? { processedAt: now } : {}),
        },
      });
      if (deadLetter) totals.deadLettered += 1;
      else totals.retried += 1;
    }
  }

  return totals;
}

// Render Cron Job command: npm run worker:doctor-consultation-outbox
// Run after the normal backend build. Schedule every minute; this process exits after one batch.
const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  try {
    const result = await processDoctorConsultationOutboxBatch();
    console.info('[doctor-consultation-outbox] batch finished', result);
  } catch (error) {
    console.error('[doctor-consultation-outbox] batch failed', safeErrorMessage(error));
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}
