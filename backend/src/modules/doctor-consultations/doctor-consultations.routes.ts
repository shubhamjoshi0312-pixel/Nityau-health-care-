import { Router, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { env } from '../../config/env.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { prisma, type MarketplaceModelDelegate } from '../../database/prisma.js';
import { listPatientNotifications, markPatientNotificationRead, markAllPatientNotificationsRead } from '../patient/patient-notifications.service.js';

export const doctorConsultationsRouter = Router();

// Fail closed until patient payment verification, the secure call UI, media permissions,
// and post-acceptance patient-data controls are implemented and verified end to end.
const DOCTOR_LIVE_CONSULTATION_ACCEPTANCE_ENABLED = false;

export function verifyLiveKitWebhook(
  body: Buffer | string,
  authorizationHeader: string,
  apiKey: string,
  apiSecret: string
): Record<string, any> {
  const claims = jwt.verify(authorizationHeader, apiSecret, {
    issuer: apiKey,
    algorithms: ['HS256'],
  }) as jwt.JwtPayload;
  if (typeof claims.exp !== 'number' || typeof claims.sha256 !== 'string') {
    throw new Error('LiveKit webhook token is missing required expiry or body checksum claims.');
  }
  const rawBody = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  const actualDigest = crypto.createHash('sha256').update(rawBody).digest('base64');
  const expected = Buffer.from(claims.sha256, 'utf8');
  const actual = Buffer.from(actualDigest, 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('LiveKit webhook body checksum does not match.');
  }
  const event = JSON.parse(rawBody.toString('utf8')) as Record<string, any>;
  if (typeof event.id !== 'string' || typeof event.event !== 'string' || typeof event.room?.name !== 'string') {
    throw new Error('LiveKit webhook event is missing its event id, type, or room name.');
  }
  return event;
}

export function matchesConsultationIdempotencyReplay(
  existing: { patientId: string; doctorProfileId: string; mode: 'VIDEO' | 'AUDIO' },
  requested: { patientId: string; doctorProfileId: string; mode: 'VIDEO' | 'AUDIO' }
): boolean {
  return existing.patientId === requested.patientId &&
    existing.doctorProfileId === requested.doctorProfileId &&
    existing.mode === requested.mode;
}

export function canJoinConsultationRoom(
  consultation: {
    patientId: string;
    doctorUserId: string;
    status: string;
    payments?: Array<{ status: string }>;
  },
  actor: { id: string; role: UserRole }
): boolean {
  if (!['ACCEPTED', 'CONNECTING', 'IN_PROGRESS'].includes(consultation.status)) return false;
  // Fail closed: a room token requires a server-recorded CAPTURED payment.
  // Authorization alone, a client-submitted UTR, or a pending record is not settled payment.
  const paymentVerified = consultation.payments?.some((payment) =>
    payment.status === 'CAPTURED'
  ) === true;
  if (!paymentVerified) return false;
  if (actor.role === UserRole.PATIENT) return consultation.patientId === actor.id;
  if (actor.role === UserRole.DOCTOR) return consultation.doctorUserId === actor.id;
  return false;
}

export function consultationPublishSources(mode: 'VIDEO' | 'AUDIO'): string[] {
  // Restrict each participant to the media sources required by the booked mode.
  return mode === 'AUDIO' ? ['microphone'] : ['camera', 'microphone'];
}

export function shouldMarkDoctorNoAnswer(
  consultation: { status: string; ringExpiresAt: Date | string | null },
  now: Date = new Date()
): boolean {
  return consultation.status === 'RINGING' &&
    consultation.ringExpiresAt !== null &&
    new Date(consultation.ringExpiresAt).getTime() <= now.getTime();
}

export function shouldExpireUnpaidConsultation(
  consultation: { status: string; expiresAt: Date | string },
  now: Date = new Date()
): boolean {
  return consultation.status === 'PAYMENT_PENDING' &&
    new Date(consultation.expiresAt).getTime() <= now.getTime();
}

const availabilityInput = z.object({
  status: z.enum(['ONLINE', 'BUSY', 'OFFLINE']),
}).strict();

const feesInput = z.object({
  videoFeePaise: z.number().int().min(0).max(100000000),
  audioFeePaise: z.number().int().min(0).max(100000000),
}).strict();

function delegate(value: MarketplaceModelDelegate | undefined, name: string): MarketplaceModelDelegate {
  if (!value) {
    throw AppError.serviceUnavailable(`Doctor consultation database delegate is unavailable: ${name}`);
  }
  return value;
}

async function getVerifiedDoctorProfile(userId: string) {
  const profile = await prisma.partnerProfile.findUnique({ where: { userId } }) as any;
  if (
    !profile ||
    profile.partnerCategory !== 'DOCTOR' ||
    profile.verificationStatus !== 'VERIFIED_APPROVED' ||
    !profile.isPubliclyListed
  ) {
    throw AppError.forbidden(
      'Doctor profile must be verified and publicly approved before live consultations are enabled.',
      ErrorCodes.INSUFFICIENT_PERMISSIONS
    );
  }
  return profile;
}

/**
 * Doctor inbox uses the shared persistent notification table, but derives the
 * recipient exclusively from the authenticated doctor token and requires a
 * currently verified/public doctor profile. The update predicate includes userId.
 */
doctorConsultationsRouter.get(
  '/me/notifications',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await getVerifiedDoctorProfile(req.user!.id);
      const requestedLimit = Number(req.query.limit);
      const limit = Number.isFinite(requestedLimit) ? requestedLimit : 30;
      const result = await listPatientNotifications(req.user!.id, limit);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.patch(
  '/me/notifications/:notificationId/read',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await getVerifiedDoctorProfile(req.user!.id);
      const notificationId = String(req.params.notificationId || '').trim();
      if (!notificationId || notificationId.length > 128) {
        throw AppError.validation('Invalid notification ID');
      }
      const result = await markPatientNotificationRead(req.user!.id, notificationId);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.post(
  '/me/notifications/read-all',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await getVerifiedDoctorProfile(req.user!.id);
      const result = await markAllPatientNotificationsRead(req.user!.id);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Public discovery returns only admin-approved, publicly listed doctor profiles.
 * Sensitive encrypted registration data and private contact details are never returned.
 */
doctorConsultationsRouter.get(
  '/',
  async (_req, res: Response, next: NextFunction) => {
    try {
      const profiles = await prisma.partnerProfile.findMany({
        where: {
          partnerCategory: 'DOCTOR',
          verificationStatus: 'VERIFIED_APPROVED',
          isPubliclyListed: true,
        },
        include: {
          consultationSettings: true,
          liveAvailability: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
      }) as any[];

      const heartbeatCutoff = new Date(Date.now() - 60_000);
      const doctors = profiles
        .filter((profile) => profile.consultationSettings?.isLiveConsultationOn)
        .map((profile) => {
          const live = profile.liveAvailability;
          const isOnline = Boolean(
            live?.status === 'ONLINE' &&
            live.acceptingCalls &&
            live.lastHeartbeatAt &&
            new Date(live.lastHeartbeatAt).getTime() >= heartbeatCutoff.getTime()
          );
          return {
            id: profile.id,
            displayName: profile.displayName,
            qualification: profile.qualificationSummary,
            registrationNumberMasked: profile.licenseNumberMasked,
            registrationAuthority: profile.licenseAuthority,
            yearsOfExperience: profile.yearsOfExperience,
            city: profile.serviceCity,
            videoFeePaise: profile.consultationSettings.videoFeePaise,
            audioFeePaise: profile.consultationSettings.audioFeePaise,
            availability: isOnline ? 'ONLINE' : live?.status === 'BUSY' && live.lastHeartbeatAt && new Date(live.lastHeartbeatAt).getTime() >= heartbeatCutoff.getTime() ? 'BUSY' : 'OFFLINE',
            canAcceptLiveCalls: isOnline,
          };
        });

      sendSuccess(res, { items: doctors }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Patient's recent consultation requests. This list is scoped to the authenticated
 * patient profile and returns only navigation/status metadata, never clinical notes.
 */
doctorConsultationsRouter.get(
  '/consultations',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const patient = await prisma.patient.findUnique({ where: { userId: req.user!.id } });
      if (!patient) throw AppError.notFound('Patient profile was not found.');
      const consultations = await delegate(prisma.doctorConsultation, 'doctorConsultation').findMany({
        where: { patientId: patient.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }) as any[];
      sendSuccess(res, { items: consultations.map((consultation) => ({
        id: consultation.id,
        status: consultation.status,
        mode: consultation.mode,
        feePaise: consultation.feePaise,
        currency: consultation.currency,
        createdAt: consultation.createdAt,
        expiresAt: consultation.expiresAt,
      })) }, 200);
    } catch (err) {
      next(err);
    }
  }
);


doctorConsultationsRouter.get(
  '/:doctorProfileId',
  async (req, res: Response, next: NextFunction) => {
    try {
      const profile = await prisma.partnerProfile.findUnique({
        where: { id: String(req.params.doctorProfileId) },
        include: { consultationSettings: true, liveAvailability: true },
      }) as any;
      if (
        !profile ||
        profile.partnerCategory !== 'DOCTOR' ||
        profile.verificationStatus !== 'VERIFIED_APPROVED' ||
        !profile.isPubliclyListed ||
        !profile.consultationSettings?.isLiveConsultationOn
      ) {
        throw AppError.notFound('Verified doctor profile was not found.');
      }
      const live = profile.liveAvailability;
      const isOnline = Boolean(
        live?.status === 'ONLINE' &&
        live.acceptingCalls &&
        live.lastHeartbeatAt &&
        Date.now() - new Date(live.lastHeartbeatAt).getTime() < 60_000
      );
      sendSuccess(res, {
        id: profile.id,
        displayName: profile.displayName,
        qualification: profile.qualificationSummary,
        registrationNumberMasked: profile.licenseNumberMasked,
        registrationAuthority: profile.licenseAuthority,
        yearsOfExperience: profile.yearsOfExperience,
        city: profile.serviceCity,
        videoFeePaise: profile.consultationSettings.videoFeePaise,
        audioFeePaise: profile.consultationSettings.audioFeePaise,
        availability: isOnline ? 'ONLINE' : live?.status === 'BUSY' && live.lastHeartbeatAt && Date.now() - new Date(live.lastHeartbeatAt).getTime() < 60_000 ? 'BUSY' : 'OFFLINE',
        canAcceptLiveCalls: isOnline,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);


const patientBookingInput = z.object({
  doctorProfileId: z.string().uuid(),
  mode: z.enum(['VIDEO', 'AUDIO']),
  idempotencyKey: z.string().trim().min(12).max(120),
}).strict();

/**
 * Creates a consultation intent only. This endpoint deliberately does not charge,
 * authorize funds, or ring a doctor. A verified payment-provider authorization webhook
 * must perform the PAYMENT_PENDING -> PAYMENT_AUTHORIZED -> RINGING transitions.
 */
doctorConsultationsRouter.post(
  '/consultations',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = patientBookingInput.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.validation('Choose a doctor and consultation type, then try again.', parsed.error.issues);
      }
      const patient = await prisma.patient.findUnique({ where: { userId: req.user!.id } });
      if (!patient) {
        throw AppError.conflict('Complete your patient profile before booking a consultation.');
      }

      const existing = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
        where: { idempotencyKey: parsed.data.idempotencyKey },
      }) as any;
      if (existing) {
        // An idempotency key may replay only the exact same booking intent.
        // Reusing it for another doctor or consultation mode must never silently
        // return a different booking than the patient just requested.
        if (!matchesConsultationIdempotencyReplay(existing, {
          patientId: patient.id,
          doctorProfileId: parsed.data.doctorProfileId,
          mode: parsed.data.mode,
        })) {
          throw AppError.conflict('This booking key is already in use for a different consultation request.');
        }
        sendSuccess(res, {
          id: existing.id,
          status: existing.status,
          mode: existing.mode,
          feePaise: existing.feePaise,
          currency: existing.currency,
          paymentRequired: true,
          paymentInitiated: false,
          message: 'Booking request saved. Payment is not yet configured, so the doctor has not been called.',
        }, 200);
        return;
      }

      const profile = await prisma.partnerProfile.findUnique({
        where: { id: parsed.data.doctorProfileId },
        include: { consultationSettings: true, liveAvailability: true },
      }) as any;
      if (
        !profile ||
        profile.partnerCategory !== 'DOCTOR' ||
        profile.verificationStatus !== 'VERIFIED_APPROVED' ||
        !profile.isPubliclyListed ||
        !profile.consultationSettings?.isLiveConsultationOn
      ) {
        throw AppError.notFound('Verified live-consultation doctor was not found.');
      }
      const live = profile.liveAvailability;
      const heartbeatFresh = Boolean(
        live?.lastHeartbeatAt && Date.now() - new Date(live.lastHeartbeatAt).getTime() < 60_000
      );
      if (live?.status !== 'ONLINE' || !live.acceptingCalls || !heartbeatFresh) {
        throw AppError.conflict('This doctor is not available for an immediate consultation. Please choose another doctor or book a slot.');
      }

      const feePaise = parsed.data.mode === 'VIDEO'
        ? profile.consultationSettings.videoFeePaise
        : profile.consultationSettings.audioFeePaise;
      if (!Number.isSafeInteger(feePaise) || feePaise <= 0) {
        throw AppError.conflict('This doctor has not configured a valid fee for this consultation type.');
      }

      const commission = await prisma.platformCommissionConfig.findFirst({
        where: {
          scopeType: 'PARTNER_OVERRIDE',
          partnerProfileId: profile.id,
          isActive: true,
          effectiveFrom: { lte: new Date() },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
        },
        orderBy: { effectiveFrom: 'desc' },
      }) as any ?? await prisma.platformCommissionConfig.findFirst({
        where: {
          scopeType: 'CATEGORY_OVERRIDE',
          partnerCategory: 'DOCTOR',
          isActive: true,
          effectiveFrom: { lte: new Date() },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
        },
        orderBy: { effectiveFrom: 'desc' },
      }) as any ?? await prisma.platformCommissionConfig.findFirst({
        where: {
          scopeType: 'GLOBAL_DEFAULT',
          isActive: true,
          effectiveFrom: { lte: new Date() },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
        },
        orderBy: { effectiveFrom: 'desc' },
      }) as any;
      const commissionBasisPoints = commission?.commissionBasisPoints ?? 500;
      if (!Number.isInteger(commissionBasisPoints) || commissionBasisPoints < 0 || commissionBasisPoints > 10000) {
        throw AppError.conflict('Doctor consultation commission configuration is invalid. Please contact support.');
      }
      const commissionPaise = Math.floor((feePaise * commissionBasisPoints) / 10000);
      const now = new Date();
      const consultation = await prisma.$transaction(async (tx) => {
        const activeCount = await delegate(tx.doctorConsultation, 'doctorConsultation').count({
          where: {
            doctorProfileId: profile.id,
            status: { in: ['PAYMENT_AUTHORIZED', 'RINGING', 'ACCEPTED', 'CONNECTING', 'IN_PROGRESS'] },
          },
        });
        if (activeCount >= Math.max(1, profile.consultationSettings.maxConcurrentCalls ?? 1)) {
          throw AppError.conflict('This doctor is currently handling another consultation.');
        }
        const created = await delegate(tx.doctorConsultation, 'doctorConsultation').create({
          data: {
            idempotencyKey: parsed.data.idempotencyKey,
            patientId: patient.id,
            doctorUserId: profile.userId,
            doctorProfileId: profile.id,
            mode: parsed.data.mode,
            status: 'PAYMENT_PENDING',
            feePaise,
            currency: 'INR',
            commissionBasisPoints,
            commissionPaise,
            doctorNetPaise: feePaise - commissionPaise,
            expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
          },
        }) as any;
        await delegate(tx.consultationEvent, 'consultationEvent').create({
          data: {
            consultationId: created.id,
            eventType: 'BOOKING_CREATED',
            actorUserId: req.user!.id,
            metadata: {
              mode: parsed.data.mode,
              // Clinical symptom text is intentionally not copied into event JSON.\n              // Add it only after encrypted clinical-note storage is implemented.
            },
          },
        });
        return created;
      }, { isolationLevel: 'Serializable', timeout: 10000 });

      sendSuccess(res, {
        id: consultation.id,
        status: consultation.status,
        mode: consultation.mode,
        feePaise: consultation.feePaise,
        currency: consultation.currency,
        commissionBasisPoints: consultation.commissionBasisPoints,
        paymentRequired: true,
        paymentInitiated: false,
        expiresAt: consultation.expiresAt,
        message: 'Booking request saved. Payment is not yet configured, so the doctor has not been called.',
      }, 201);
    } catch (err) {
      next(err);
    }
  }
);


doctorConsultationsRouter.get(
  '/consultations/:consultationId',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const patient = await prisma.patient.findUnique({ where: { userId: req.user!.id } });
      if (!patient) throw AppError.notFound('Patient profile was not found.');
      const consultationId = String(req.params.consultationId);
      let consultation = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
        where: { id: consultationId },
        include: { events: { orderBy: { createdAt: 'asc' } } },
      }) as any;
      if (!consultation || consultation.patientId !== patient.id) {
        throw AppError.notFound('Consultation was not found.');
      }

      // Expire only an unpaid intent. Authorized/captured payments are deliberately
      // excluded; they require a verified provider void/refund workflow.
      if (shouldExpireUnpaidConsultation(consultation)) {
        const now = new Date();
        await prisma.$transaction(async (tx) => {
          const changed = await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
            where: {
              id: consultationId,
              patientId: patient.id,
              status: 'PAYMENT_PENDING',
              expiresAt: { lte: now },
            },
            data: {
              status: 'PAYMENT_EXPIRED',
              endedAt: now,
              failureReason: 'Payment was not authorized before the booking intent expired.',
            },
          });
          if (changed.count === 1) {
            await delegate(tx.consultationEvent, 'consultationEvent').create({
              data: {
                consultationId,
                eventType: 'PAYMENT_EXPIRED',
                actorUserId: req.user!.id,
                metadata: { expiredAt: now.toISOString(), beforePaymentAuthorization: true },
              },
            });
            await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
              data: {
                dedupeKey: `consultation:${consultationId}:payment-expired`,
                aggregateType: 'DOCTOR_CONSULTATION',
                aggregateId: consultationId,
                eventType: 'PAYMENT_EXPIRED',
                payload: { consultationId, patientId: patient.id },
              },
            });
          }
        }, { isolationLevel: 'Serializable', timeout: 10000 });

        consultation = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
          where: { id: consultationId },
          include: { events: { orderBy: { createdAt: 'asc' } } },
        }) as any;
      }

      sendSuccess(res, {
        id: consultation.id,
        status: consultation.status,
        mode: consultation.mode,
        feePaise: consultation.feePaise,
        currency: consultation.currency,
        expiresAt: consultation.expiresAt,
        events: (consultation.events ?? []).map((event: any) => ({
          type: event.eventType,
          createdAt: event.createdAt,
        })),
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Patients may cancel only an unpaid intent. Once a trusted provider authorizes
 * payment, cancellation must go through the payment lifecycle (void/refund), so
 * this endpoint deliberately refuses those states.
 */
doctorConsultationsRouter.post(
  '/consultations/:consultationId/cancel',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const patient = await prisma.patient.findUnique({ where: { userId: req.user!.id } });
      if (!patient) throw AppError.notFound('Patient profile was not found.');
      const consultationId = String(req.params.consultationId);
      const now = new Date();

      await prisma.$transaction(async (tx) => {
        const changed = await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
          where: {
            id: consultationId,
            patientId: patient.id,
            status: 'PAYMENT_PENDING',
          },
          data: {
            status: 'PATIENT_CANCELLED',
            endedAt: now,
            failureReason: 'Patient cancelled before payment authorization.',
          },
        });
        if (changed.count !== 1) {
          throw AppError.conflict('This request can no longer be cancelled here. If payment was made, contact support for a verified payment review.');
        }

        await delegate(tx.consultationEvent, 'consultationEvent').create({
          data: {
            consultationId,
            eventType: 'PATIENT_CANCELLED',
            actorUserId: req.user!.id,
            metadata: { cancelledAt: now.toISOString(), beforePaymentAuthorization: true },
          },
        });
        await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
          data: {
            dedupeKey: `consultation:${consultationId}:patient-cancelled`,
            aggregateType: 'DOCTOR_CONSULTATION',
            aggregateId: consultationId,
            eventType: 'PATIENT_CANCELLED',
            payload: { consultationId, patientId: patient.id },
          },
        });
      }, { isolationLevel: 'Serializable', timeout: 10000 });

      sendSuccess(res, { id: consultationId, status: 'PATIENT_CANCELLED' }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Issues a short-lived LiveKit participant token only to the patient and assigned doctor
 * after the doctor has accepted. Room identity and permissions are server-controlled.
 */
doctorConsultationsRouter.post(
  '/consultations/:consultationId/token',
  authenticateToken,
  requireRole(UserRole.PATIENT, UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const consultation = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
        where: { id: String(req.params.consultationId) },
        include: { payments: { select: { status: true } } },
      }) as any;
      // Consultation.patientId references Patient.id, not User.id. Resolve the
      // authenticated patient account to its patient profile before authorization.
      const patient = req.user!.role === UserRole.PATIENT
        ? await prisma.patient.findUnique({ where: { userId: req.user!.id } })
        : null;
      const actorId = req.user!.role === UserRole.PATIENT ? patient?.id : req.user!.id;
      if (!consultation || !actorId || !canJoinConsultationRoom(consultation, {
        id: actorId,
        role: req.user!.role,
      })) {
        throw AppError.forbidden('You are not allowed to join this consultation room.', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      const serverUrl = env.LIVEKIT_URL;
      const apiKey = env.LIVEKIT_API_KEY;
      const apiSecret = env.LIVEKIT_API_SECRET;
      if (!serverUrl || !apiKey || !apiSecret) {
        throw AppError.serviceUnavailable('Live video service is not configured. Please try again later.');
      }
      if (!consultation.roomName) {
        throw AppError.conflict('Consultation room is not ready. Please retry after the doctor accepts.');
      }

      const identity = `${req.user!.role.toLowerCase()}-${req.user!.id}`;
      const participantToken = jwt.sign(
        {
          video: {
            roomJoin: true,
            room: consultation.roomName,
            canPublish: true,
            canPublishSources: consultationPublishSources(consultation.mode),
            canSubscribe: true,
            canPublishData: false,
          },
        },
        apiSecret,
        {
          algorithm: 'HS256',
          issuer: apiKey,
          subject: identity,
          expiresIn: '5m',
        }
      );

      sendSuccess(res, {
        serverUrl,
        participantToken,
        roomName: consultation.roomName,
        expiresInSeconds: 300,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * LiveKit signed webhook receiver. The raw request body is required for SHA-256
 * verification; app.ts mounts express.raw for this exact content type before JSON parsing.
 */
doctorConsultationsRouter.post(
  '/webhooks/livekit',
  async (req: any, res: Response, next: NextFunction) => {
    try {
      const apiKey = env.LIVEKIT_API_KEY;
      const apiSecret = env.LIVEKIT_API_SECRET;
      const authorization = req.header('Authorization') || '';
      if (!apiKey || !apiSecret) {
        throw AppError.serviceUnavailable('LiveKit webhook verification is not configured.');
      }
      if (!Buffer.isBuffer(req.body) || !authorization) {
        throw AppError.validation('LiveKit webhook must include a signed authorization header and raw body.');
      }
      let event: Record<string, any>;
      try {
        event = verifyLiveKitWebhook(req.body, authorization, apiKey, apiSecret);
      } catch {
        throw AppError.unauthorized('LiveKit webhook signature or payload verification failed.', ErrorCodes.INVALID_TOKEN);
      }

      const consultation = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
        where: { roomName: event.room.name },
        include: { patient: { select: { userId: true } } },
      }) as any;
      if (!consultation) {
        // Acknowledge unrelated/expired rooms to prevent endless retries.
        sendSuccess(res, { received: true, ignored: true }, 200);
        return;
      }

      await prisma.$transaction(async (tx) => {
        const duplicate = await delegate(tx.consultationEvent, 'consultationEvent').findUnique({
          where: { providerEventId: event.id },
        });
        if (duplicate) return;

        if (event.event === 'participant_joined') {
          const identity = String(event.participant?.identity || '');
          const role = identity === `patient-${consultation.patient?.userId}`
            ? 'PATIENT'
            : identity === `doctor-${consultation.doctorUserId}`
              ? 'DOCTOR'
              : null;
          if (!role) {
            // Never let an unexpected participant advance the clinical call lifecycle.
            await delegate(tx.consultationEvent, 'consultationEvent').create({
              data: {
                consultationId: consultation.id,
                providerEventId: event.id,
                eventType: 'LIVEKIT_UNEXPECTED_PARTICIPANT',
                metadata: { ignored: true },
              },
            });
            return;
          }

          await delegate(tx.consultationEvent, 'consultationEvent').create({
            data: {
              consultationId: consultation.id,
              providerEventId: event.id,
              eventType: 'LIVEKIT_PARTICIPANT_JOINED',
              metadata: { participantRole: role },
            },
          });
          const joinedEvents = await delegate(tx.consultationEvent, 'consultationEvent').findMany({
            where: { consultationId: consultation.id, eventType: 'LIVEKIT_PARTICIPANT_JOINED' },
          }) as any[];
          const roles = new Set(joinedEvents.map((item) => item.metadata?.participantRole));
          const bothParticipantsJoined = roles.has('PATIENT') && roles.has('DOCTOR');
          await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
            where: {
              id: consultation.id,
              status: { in: ['ACCEPTED', 'CONNECTING', 'IN_PROGRESS'] },
            },
            data: bothParticipantsJoined
              ? { status: 'IN_PROGRESS', connectedAt: consultation.connectedAt ?? new Date(), startedAt: consultation.startedAt ?? new Date() }
              : { status: 'CONNECTING', connectedAt: consultation.connectedAt ?? new Date() },
          });
          return;
        }

        if (event.event === 'room_finished') {
          const current = await delegate(tx.doctorConsultation, 'doctorConsultation').findUnique({
            where: { id: consultation.id },
          }) as any;
          if (!current || !['ACCEPTED', 'CONNECTING', 'IN_PROGRESS'].includes(current.status)) {
            await delegate(tx.consultationEvent, 'consultationEvent').create({
              data: {
                consultationId: consultation.id,
                providerEventId: event.id,
                eventType: 'LIVEKIT_ROOM_FINISHED_IGNORED',
                metadata: { previousStatus: current?.status ?? 'MISSING' },
              },
            });
            return;
          }
          const now = new Date();
          const completed = current.status === 'IN_PROGRESS';
          const finished = await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
            where: { id: consultation.id, status: current.status },
            data: completed
              ? { status: 'COMPLETED', endedAt: now, completedAt: now }
              : { status: 'FAILED', endedAt: now, failureReason: 'The video/audio room closed before both participants established a media connection.' },
          });
          if (finished.count !== 1) {
            await delegate(tx.consultationEvent, 'consultationEvent').create({
              data: {
                consultationId: consultation.id,
                providerEventId: event.id,
                eventType: 'LIVEKIT_ROOM_FINISHED_IGNORED',
                metadata: { previousStatus: current.status, reason: 'state_changed_concurrently' },
              },
            });
            return;
          }
          await delegate(tx.consultationEvent, 'consultationEvent').create({
            data: {
              consultationId: consultation.id,
              providerEventId: event.id,
              eventType: completed ? 'LIVEKIT_CALL_COMPLETED' : 'LIVEKIT_CALL_FAILED',
              metadata: { previousStatus: current.status },
            },
          });
          await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
            data: {
              dedupeKey: `consultation:${consultation.id}:livekit-room-finished`,
              aggregateType: 'DOCTOR_CONSULTATION',
              aggregateId: consultation.id,
              eventType: completed ? 'CONSULTATION_COMPLETED' : 'CONSULTATION_FAILED',
              payload: {
                consultationId: consultation.id,
                patientId: consultation.patientId,
                doctorProfileId: consultation.doctorProfileId,
              },
            },
          });
          const availability = await delegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').findUnique({
            where: { doctorProfileId: consultation.doctorProfileId },
          }) as any;
          if (availability?.status === 'BUSY') {
            const heartbeatFresh = Boolean(
              availability.lastHeartbeatAt &&
              new Date(availability.lastHeartbeatAt).getTime() >= now.getTime() - 60_000
            );
            await delegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
              where: { doctorProfileId: consultation.doctorProfileId, status: 'BUSY' },
              data: {
                status: heartbeatFresh ? 'ONLINE' : 'OFFLINE',
                acceptingCalls: heartbeatFresh,
                statusChangedAt: now,
              },
            });
          }
          return;
        }

        if (['participant_left', 'participant_connection_aborted'].includes(event.event)) {
          await delegate(tx.consultationEvent, 'consultationEvent').create({
            data: {
              consultationId: consultation.id,
              providerEventId: event.id,
              eventType: event.event === 'participant_left' ? 'LIVEKIT_PARTICIPANT_LEFT' : 'LIVEKIT_CONNECTION_ABORTED',
              metadata: { observed: true },
            },
          });
          return;
        }

        await delegate(tx.consultationEvent, 'consultationEvent').create({
          data: {
            consultationId: consultation.id,
            providerEventId: event.id,
            eventType: 'LIVEKIT_EVENT_IGNORED',
            metadata: { eventType: event.event },
          },
        });
      }, { isolationLevel: 'Serializable', timeout: 10000 });

      sendSuccess(res, { received: true }, 200);
    } catch (err) {
      next(err);
    }
  }
);


/**
 * Patient prescription access is limited to finalized prescriptions from completed
 * consultations owned by the authenticated patient. Draft clinical content is never
 * exposed through this endpoint.
 */

/**
 * Patient inbox: list only finalized prescriptions attached to the authenticated
 * patient's completed consultations. No arbitrary patient or consultation IDs accepted.
 */
doctorConsultationsRouter.get(
  '/me/prescriptions',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const patient = await prisma.patient.findUnique({ where: { userId: req.user!.id } });
      if (!patient) throw AppError.notFound('Patient profile was not found.');
      const prescriptions = await delegate(prisma.consultationPrescription, 'consultationPrescription').findMany({
        where: {
          status: 'FINALIZED',
          finalizedAt: { not: null },
          consultation: { patientId: patient.id, status: 'COMPLETED' },
        },
        include: {
          consultation: { select: { id: true, completedAt: true, mode: true } },
          items: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { finalizedAt: 'desc' },
        take: 50,
      }) as any[];
      sendSuccess(res, {
        items: prescriptions.map((prescription) => ({
          id: prescription.id,
          consultationId: prescription.consultation.id,
          completedAt: prescription.consultation.completedAt,
          mode: prescription.consultation.mode,
          status: prescription.status,
          diagnosis: prescription.diagnosis,
          clinicalNotes: prescription.clinicalNotes,
          advice: prescription.advice,
          followUpInstructions: prescription.followUpInstructions,
          followUpDays: prescription.followUpDays,
          finalizedAt: prescription.finalizedAt,
          items: prescription.items.map((item: any) => ({
            id: item.id,
            itemType: item.itemType,
            displayName: item.displayName,
            dosage: item.dosage,
            route: item.route,
            frequency: item.frequency,
            durationDays: item.durationDays,
            instructions: item.instructions,
            sortOrder: item.sortOrder,
          })),
        })),
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Doctor worklist: only completed consultations assigned to the authenticated,
 * currently verified doctor. Returns no patient clinical data; the prescription
 * editor loads and submits content through the ownership-checked prescription API.
 */
doctorConsultationsRouter.get(
  '/me/consultations/completed',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const consultations = await delegate(prisma.doctorConsultation, 'doctorConsultation').findMany({
        where: {
          doctorProfileId: profile.id,
          doctorUserId: req.user!.id,
          status: 'COMPLETED',
        },
        select: {
          id: true,
          mode: true,
          completedAt: true,
          createdAt: true,
          prescription: { select: { id: true, status: true, finalizedAt: true } },
        },
        orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
        take: 50,
      }) as any[];
      sendSuccess(res, {
        items: consultations.map((consultation) => ({
          id: consultation.id,
          mode: consultation.mode,
          completedAt: consultation.completedAt,
          prescriptionStatus: consultation.prescription?.status ?? 'NOT_CREATED',
          prescriptionFinalizedAt: consultation.prescription?.finalizedAt ?? null,
        })),
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.get(
  '/consultations/:consultationId/prescription',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const patient = await prisma.patient.findUnique({ where: { userId: req.user!.id } });
      if (!patient) throw AppError.notFound('Patient profile was not found.');
      const consultation = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
        where: { id: String(req.params.consultationId) },
        include: { prescription: { include: { items: { orderBy: { sortOrder: 'asc' } } } } },
      }) as any;
      const prescription = consultation?.prescription;
      if (
        !consultation ||
        consultation.patientId !== patient.id ||
        consultation.status !== 'COMPLETED' ||
        !prescription ||
        prescription.status !== 'FINALIZED' ||
        !prescription.finalizedAt
      ) {
        throw AppError.notFound('Finalized prescription was not found.');
      }
      sendSuccess(res, {
        id: prescription.id,
        consultationId: consultation.id,
        status: prescription.status,
        diagnosis: prescription.diagnosis,
        clinicalNotes: prescription.clinicalNotes,
        advice: prescription.advice,
        followUpInstructions: prescription.followUpInstructions,
        followUpDays: prescription.followUpDays,
        finalizedAt: prescription.finalizedAt,
        items: prescription.items.map((item: any) => ({
          id: item.id,
          itemType: item.itemType,
          displayName: item.displayName,
          dosage: item.dosage,
          route: item.route,
          frequency: item.frequency,
          durationDays: item.durationDays,
          instructions: item.instructions,
          sortOrder: item.sortOrder,
        })),
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.use(authenticateToken, requireRole(UserRole.DOCTOR));

doctorConsultationsRouter.get(
  '/me/availability',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const availability = await delegate(prisma.doctorLiveAvailability, 'doctorLiveAvailability').findUnique({
        where: { doctorProfileId: profile.id },
      });
      sendSuccess(res, availability ?? {
        doctorProfileId: profile.id,
        status: 'OFFLINE',
        acceptingCalls: false,
        lastHeartbeatAt: null,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.patch(
  '/me/availability',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = availabilityInput.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.validation('Choose ONLINE, BUSY, or OFFLINE.', parsed.error.issues);
      }
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const settings = await delegate(prisma.doctorConsultationSettings, 'doctorConsultationSettings').findUnique({
        where: { doctorProfileId: profile.id },
      }) as any;
      if (!settings?.isLiveConsultationOn) {
        throw AppError.conflict('Live consultation is not enabled for this doctor profile.');
      }

      const activeCount = await delegate(prisma.doctorConsultation, 'doctorConsultation').count({
        where: {
          doctorProfileId: profile.id,
          status: { in: ['PAYMENT_AUTHORIZED', 'RINGING', 'ACCEPTED', 'CONNECTING', 'IN_PROGRESS'] },
        },
      });
      if (activeCount > 0 && parsed.data.status !== 'BUSY') {
        throw AppError.conflict('An active consultation is in progress. Availability will remain BUSY until it ends.');
      }

      const now = new Date();
      const status = parsed.data.status;
      const availability = await delegate(prisma.doctorLiveAvailability, 'doctorLiveAvailability').upsert({
        where: { doctorProfileId: profile.id },
        create: {
          doctorProfileId: profile.id,
          status,
          acceptingCalls: status === 'ONLINE',
          lastHeartbeatAt: status === 'OFFLINE' ? null : now,
          statusChangedAt: now,
        },
        update: {
          status,
          acceptingCalls: status === 'ONLINE',
          lastHeartbeatAt: status === 'OFFLINE' ? null : now,
          statusChangedAt: now,
        },
      });
      sendSuccess(res, availability, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.get(
  '/me/settings',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const settings = await delegate(prisma.doctorConsultationSettings, 'doctorConsultationSettings').findUnique({
        where: { doctorProfileId: profile.id },
      }) as any;
      sendSuccess(res, settings ? { ...settings, isConfigured: true } : {
        doctorProfileId: profile.id,
        videoFeePaise: 0,
        audioFeePaise: 0,
        currency: 'INR',
        maxConcurrentCalls: 1,
        followUpDays: 3,
        isLiveConsultationOn: true,
        isConfigured: false,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.post(
  '/me/heartbeat',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const result = await delegate(prisma.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
        where: {
          doctorProfileId: profile.id,
          status: { in: ['ONLINE', 'BUSY'] },
        },
        data: { lastHeartbeatAt: new Date() },
      });
      sendSuccess(res, { heartbeatAccepted: result.count === 1 }, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.put(
  '/me/fees',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = feesInput.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.validation('Enter valid video and audio consultation fees in paise.', parsed.error.issues);
      }
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const settings = await delegate(prisma.doctorConsultationSettings, 'doctorConsultationSettings').upsert({
        where: { doctorProfileId: profile.id },
        create: {
          doctorProfileId: profile.id,
          videoFeePaise: parsed.data.videoFeePaise,
          audioFeePaise: parsed.data.audioFeePaise,
        },
        update: {
          videoFeePaise: parsed.data.videoFeePaise,
          audioFeePaise: parsed.data.audioFeePaise,
        },
      });
      sendSuccess(res, settings, 200);
    } catch (err) {
      next(err);
    }
  }
);


/**
 * Lists only live, unexpired ring requests assigned to the authenticated doctor.
 * Patient identity and clinical details are intentionally withheld until a call is
 * accepted and the appropriate patient-data access policy is applied.
 */
doctorConsultationsRouter.get(
  '/me/consultations/incoming',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const now = new Date();
      const consultationDelegate = delegate(prisma.doctorConsultation, 'doctorConsultation');
      const expiredRings = await consultationDelegate.findMany({
        where: {
          doctorProfileId: profile.id,
          doctorUserId: req.user!.id,
          status: 'RINGING',
          ringExpiresAt: { lte: now },
        },
        orderBy: { ringExpiresAt: 'asc' },
        take: 50,
      }) as any[];

      // Lazy timeout fallback: when a doctor opens the inbox, expired 120-second
      // ring windows are closed atomically and the patient is notified via outbox.
      if (expiredRings.length > 0) {
        await prisma.$transaction(async (tx) => {
          for (const expired of expiredRings) {
            const changed = await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
              where: {
                id: expired.id,
                doctorProfileId: profile.id,
                doctorUserId: req.user!.id,
                status: 'RINGING',
                ringExpiresAt: { lte: now },
              },
              data: {
                status: 'DOCTOR_NO_ANSWER',
                endedAt: now,
                failureReason: 'Doctor did not respond before the call invitation expired.',
              },
            });
            if (changed.count !== 1) continue;
            await delegate(tx.consultationEvent, 'consultationEvent').create({
              data: {
                consultationId: expired.id,
                eventType: 'DOCTOR_NO_ANSWER',
                actorUserId: req.user!.id,
                metadata: { expiredAt: now.toISOString(), ringTimeoutSeconds: 120 },
              },
            });
            await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
              data: {
                dedupeKey: `consultation:${expired.id}:doctor-no-answer`,
                aggregateType: 'DOCTOR_CONSULTATION',
                aggregateId: expired.id,
                eventType: 'DOCTOR_NO_ANSWER',
                payload: { consultationId: expired.id, patientId: expired.patientId },
              },
            });
          }
          await delegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
            where: {
              doctorProfileId: profile.id,
              status: 'ONLINE',
              lastHeartbeatAt: { gte: new Date(now.getTime() - 60_000) },
            },
            data: { acceptingCalls: true, statusChangedAt: now },
          });
        }, { isolationLevel: 'Serializable', timeout: 10000 });
      }

      const consultations = await consultationDelegate.findMany({
        where: {
          doctorProfileId: profile.id,
          doctorUserId: req.user!.id,
          status: 'RINGING',
          ringExpiresAt: { gt: now },
        },
        orderBy: { createdAt: 'asc' },
        take: 20,
      }) as any[];

      sendSuccess(res, consultations.map((consultation) => ({
        id: consultation.id,
        mode: consultation.mode,
        feePaise: consultation.feePaise,
        currency: consultation.currency,
        createdAt: consultation.createdAt,
        // The doctor-facing countdown must use the paid ringing deadline, not the unpaid intent expiry.
        expiresAt: consultation.ringExpiresAt,
      })), 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Active call worklist for the authenticated doctor. Exposes only call routing metadata
 * for consultations assigned to this verified doctor; no patient identity or clinical data.
 */
doctorConsultationsRouter.get(
  '/me/consultations/active',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const consultations = await delegate(prisma.doctorConsultation, 'doctorConsultation').findMany({
        where: {
          doctorProfileId: profile.id,
          doctorUserId: req.user!.id,
          status: { in: ['ACCEPTED', 'CONNECTING', 'IN_PROGRESS'] },
        },
        select: { id: true, mode: true, status: true, createdAt: true, acceptedAt: true, connectedAt: true },
        orderBy: { acceptedAt: 'asc' },
        take: 10,
      }) as any[];
      sendSuccess(res, { items: consultations }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * A doctor can accept only a currently ringing consultation assigned to their profile.
 * The conditional update is the concurrency gate: two requests cannot both accept it.
 * Payment authorization must already be confirmed by a trusted provider webhook before
 * the consultation can enter RINGING; this endpoint never marks a payment as authorized.
 */
doctorConsultationsRouter.post(
  '/me/consultations/:consultationId/accept',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!DOCTOR_LIVE_CONSULTATION_ACCEPTANCE_ENABLED) {
        throw AppError.serviceUnavailable(
          'Secure doctor consultation calling is not ready. Please decline this request or wait for the call feature to be enabled.'
        );
      }
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const consultationId = String(req.params.consultationId);
      const now = new Date();

      const accepted = await prisma.$transaction(async (tx) => {
        const changed = await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
          where: {
            id: consultationId,
            doctorProfileId: profile.id,
            doctorUserId: req.user!.id,
            status: 'RINGING',
            ringExpiresAt: { gt: now },
          },
          data: { status: 'ACCEPTED', acceptedAt: now, roomName: `ayuvdwar-consultation-${consultationId}` },
        });
        if (changed.count !== 1) {
          throw AppError.conflict('This consultation is no longer available to accept.');
        }

        const consultation = await delegate(tx.doctorConsultation, 'doctorConsultation').findUnique({
          where: { id: consultationId },
        }) as any;
        if (!consultation) {
          throw AppError.notFound('Consultation was not found.');
        }

        const availabilityChanged = await delegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
          where: { doctorProfileId: profile.id, status: 'ONLINE', acceptingCalls: true },
          data: { status: 'BUSY', acceptingCalls: false, statusChangedAt: now },
        });
        if (availabilityChanged.count !== 1) {
          throw AppError.conflict('Doctor availability changed before the call could be accepted.');
        }
        await delegate(tx.consultationEvent, 'consultationEvent').create({
          data: {
            consultationId,
            eventType: 'DOCTOR_ACCEPTED',
            actorUserId: req.user!.id,
            metadata: { acceptedAt: now.toISOString() },
          },
        });
        await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
          data: {
            dedupeKey: `consultation:${consultationId}:doctor-accepted`,
            aggregateType: 'DOCTOR_CONSULTATION',
            aggregateId: consultationId,
            eventType: 'DOCTOR_ACCEPTED',
            payload: {
              consultationId,
              patientId: consultation.patientId,
              doctorProfileId: profile.id,
            },
          },
        });
        return consultation;
      }, { isolationLevel: 'Serializable', timeout: 10000 });

      sendSuccess(res, {
        id: accepted.id,
        status: 'ACCEPTED',
        acceptedAt: accepted.acceptedAt,
        mode: accepted.mode,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/** Declining a call is also a compare-and-set transition and creates an in-app outbox event. */
doctorConsultationsRouter.post(
  '/me/consultations/:consultationId/decline',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const consultationId = String(req.params.consultationId);
      const now = new Date();
      const body = z.object({ reason: z.string().trim().max(240).optional() }).strict().safeParse(req.body ?? {});
      if (!body.success) {
        throw AppError.validation('Invalid decline reason.', body.error.issues);
      }

      await prisma.$transaction(async (tx) => {
        const changed = await delegate(tx.doctorConsultation, 'doctorConsultation').updateMany({
          where: {
            id: consultationId,
            doctorProfileId: profile.id,
            doctorUserId: req.user!.id,
            status: 'RINGING',
            // A request that has already timed out cannot be reclassified as a decline.
            ringExpiresAt: { gt: now },
          },
          data: {
            status: 'DOCTOR_DECLINED',
            endedAt: now,
            failureReason: body.data.reason ?? 'Doctor declined the consultation.',
          },
        });
        if (changed.count !== 1) {
          throw AppError.conflict('This consultation is no longer available to decline.');
        }

        // Restore availability only while the doctor's heartbeat is still fresh.
        await delegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
          where: {
            doctorProfileId: profile.id,
            status: 'ONLINE',
            lastHeartbeatAt: { gte: new Date(now.getTime() - 60_000) },
          },
          data: { acceptingCalls: true, statusChangedAt: now },
        });

        await delegate(tx.consultationEvent, 'consultationEvent').create({
          data: {
            consultationId,
            eventType: 'DOCTOR_DECLINED',
            actorUserId: req.user!.id,
            metadata: { reason: body.data.reason ?? null },
          },
        });
        await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
          data: {
            dedupeKey: `consultation:${consultationId}:doctor-declined`,
            aggregateType: 'DOCTOR_CONSULTATION',
            aggregateId: consultationId,
            eventType: 'DOCTOR_DECLINED',
            payload: { consultationId, doctorProfileId: profile.id },
          },
        });
      }, { isolationLevel: 'Serializable', timeout: 10000 });

      sendSuccess(res, { id: consultationId, status: 'DOCTOR_DECLINED' }, 200);
    } catch (err) {
      next(err);
    }
  }
);


const consultationPrescriptionInput = z.object({
  diagnosis: z.string().trim().max(4000).optional().nullable(),
  clinicalNotes: z.string().trim().max(8000).optional().nullable(),
  advice: z.string().trim().max(4000).optional().nullable(),
  followUpInstructions: z.string().trim().max(4000).optional().nullable(),
  followUpDays: z.number().int().min(0).max(365).optional().nullable(),
  finalize: z.boolean().default(false),
  items: z.array(z.object({
    itemType: z.enum(['MEDICINE', 'LAB_TEST', 'INSTRUCTION']),
    catalogItemId: z.string().uuid().optional().nullable(),
    displayName: z.string().trim().min(1).max(240),
    dosage: z.string().trim().max(240).optional().nullable(),
    route: z.string().trim().max(120).optional().nullable(),
    frequency: z.string().trim().max(240).optional().nullable(),
    durationDays: z.number().int().min(1).max(3650).optional().nullable(),
    instructions: z.string().trim().max(2000).optional().nullable(),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  }).strict()).min(1).max(50),
}).strict();

/**
 * Returns only the authenticated assigned doctor's own prescription draft.
 * Finalized records are not exposed through this editing endpoint.
 */
doctorConsultationsRouter.get(
  '/me/consultations/:consultationId/prescription',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const consultationId = String(req.params.consultationId);
      const consultation = await delegate(prisma.doctorConsultation, 'doctorConsultation').findUnique({
        where: { id: consultationId },
        include: { prescription: { include: { items: { orderBy: { sortOrder: 'asc' } } } } },
      }) as any;
      if (
        !consultation ||
        consultation.doctorUserId !== req.user!.id ||
        consultation.doctorProfileId !== profile.id
      ) {
        throw AppError.notFound('Consultation was not found.');
      }
      if (consultation.status !== 'COMPLETED') {
        throw AppError.conflict('A prescription draft is available only for a completed consultation.');
      }
      const prescription = consultation.prescription;
      if (!prescription || prescription.status !== 'DRAFT') {
        throw AppError.notFound('An editable prescription draft was not found.');
      }
      sendSuccess(res, {
        id: prescription.id,
        consultationId,
        status: prescription.status,
        diagnosis: prescription.diagnosis,
        clinicalNotes: prescription.clinicalNotes,
        advice: prescription.advice,
        followUpInstructions: prescription.followUpInstructions,
        followUpDays: prescription.followUpDays,
        items: prescription.items.map((item: any) => ({
          id: item.id,
          itemType: item.itemType,
          catalogItemId: item.catalogItemId,
          displayName: item.displayName,
          dosage: item.dosage,
          route: item.route,
          frequency: item.frequency,
          durationDays: item.durationDays,
          instructions: item.instructions,
          sortOrder: item.sortOrder,
        })),
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Doctor-only prescription editor. A prescription can be finalized once, after the
 * consultation is completed. Finalized records are immutable; pharmacy/lab fulfilment
 * is deliberately not implied by issuing this clinical document.
 */
doctorConsultationsRouter.put(
  '/me/consultations/:consultationId/prescription',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = consultationPrescriptionInput.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.validation('Check the prescription details and try again.', parsed.error.issues);
      }
      const profile = await getVerifiedDoctorProfile(req.user!.id);
      const consultationId = String(req.params.consultationId);
      const result = await prisma.$transaction(async (tx) => {
        const consultation = await delegate(tx.doctorConsultation, 'doctorConsultation').findUnique({
          where: { id: consultationId },
          include: { prescription: true },
        }) as any;
        if (
          !consultation ||
          consultation.doctorUserId !== req.user!.id ||
          consultation.doctorProfileId !== profile.id
        ) {
          throw AppError.notFound('Consultation was not found.');
        }
        if (consultation.status !== 'COMPLETED') {
          throw AppError.conflict('A prescription can be issued only after the consultation is completed.');
        }
        const existing = consultation.prescription;
        if (existing && existing.status !== 'DRAFT') {
          throw AppError.conflict('This prescription is already finalized and cannot be edited.');
        }
        const now = new Date();
        const itemData = parsed.data.items.map((item) => ({
          itemType: item.itemType,
          catalogItemId: item.catalogItemId ?? null,
          displayName: item.displayName,
          dosage: item.dosage ?? null,
          route: item.route ?? null,
          frequency: item.frequency ?? null,
          durationDays: item.durationDays ?? null,
          instructions: item.instructions ?? null,
          sortOrder: item.sortOrder,
        }));
        let prescription: any;
        if (existing) {
          await delegate(tx.consultationPrescriptionItem, 'consultationPrescriptionItem').deleteMany({
            where: { prescriptionId: existing.id },
          });
          await delegate(tx.consultationPrescription, 'consultationPrescription').update({
            where: { id: existing.id },
            data: {
              diagnosis: parsed.data.diagnosis ?? null,
              clinicalNotes: parsed.data.clinicalNotes ?? null,
              advice: parsed.data.advice ?? null,
              followUpInstructions: parsed.data.followUpInstructions ?? null,
              followUpDays: parsed.data.followUpDays ?? null,
              status: parsed.data.finalize ? 'FINALIZED' : 'DRAFT',
              finalizedAt: parsed.data.finalize ? now : null,
              items: { create: itemData },
            },
          });
          prescription = await delegate(tx.consultationPrescription, 'consultationPrescription').findUnique({
            where: { id: existing.id },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          });
        } else {
          const created = await delegate(tx.consultationPrescription, 'consultationPrescription').create({
            data: {
              consultationId,
              diagnosis: parsed.data.diagnosis ?? null,
              clinicalNotes: parsed.data.clinicalNotes ?? null,
              advice: parsed.data.advice ?? null,
              followUpInstructions: parsed.data.followUpInstructions ?? null,
              followUpDays: parsed.data.followUpDays ?? null,
              status: parsed.data.finalize ? 'FINALIZED' : 'DRAFT',
              finalizedAt: parsed.data.finalize ? now : null,
              items: { create: itemData },
            },
          }) as any;
          prescription = await delegate(tx.consultationPrescription, 'consultationPrescription').findUnique({
            where: { id: created.id },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          });
        }
        if (parsed.data.finalize) {
          await delegate(tx.consultationEvent, 'consultationEvent').create({
            data: {
              consultationId,
              actorUserId: req.user!.id,
              eventType: 'PRESCRIPTION_FINALIZED',
              metadata: { prescriptionId: prescription.id, itemCount: itemData.length },
            },
          });
          await delegate(tx.consultationOutboxEvent, 'consultationOutboxEvent').create({
            data: {
              dedupeKey: `consultation:${consultationId}:prescription-finalized`,
              aggregateType: 'DOCTOR_CONSULTATION',
              aggregateId: consultationId,
              eventType: 'PRESCRIPTION_FINALIZED',
              payload: { consultationId, patientId: consultation.patientId },
            },
          });
        }
        return prescription;
      }, { isolationLevel: 'Serializable', timeout: 15000 });

      sendSuccess(res, {
        id: result.id,
        consultationId,
        status: result.status,
        finalizedAt: result.finalizedAt,
        itemCount: result.items.length,
      }, parsed.data.finalize ? 201 : 200);
    } catch (err) {
      next(err);
    }
  }
);
