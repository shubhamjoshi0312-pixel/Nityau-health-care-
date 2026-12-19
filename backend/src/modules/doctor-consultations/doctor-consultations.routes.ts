import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { prisma, type MarketplaceModelDelegate } from '../../database/prisma.js';

export const doctorConsultationsRouter = Router();

const availabilityInput = z.object({
  status: z.enum(['ONLINE', 'OFFLINE']),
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
            availability: isOnline ? 'ONLINE' : live?.status === 'BUSY' ? 'BUSY' : 'OFFLINE',
            canAcceptLiveCalls: isOnline,
          };
        });

      sendSuccess(res, { items: doctors }, 200);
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
        availability: isOnline ? 'ONLINE' : live?.status === 'BUSY' ? 'BUSY' : 'OFFLINE',
        canAcceptLiveCalls: isOnline,
      }, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.use(authenticateToken, requireRole(UserRole.DOCTOR));

doctorConsultationsRouter.get(
  '/me/availability',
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
        throw AppError.validation('Choose ONLINE or OFFLINE. BUSY is controlled by the consultation service.', parsed.error.issues);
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
      if (activeCount > 0) {
        throw AppError.conflict('A consultation is active. Finish it before changing live availability.');
      }

      const now = new Date();
      const status = parsed.data.status === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
      const availability = await delegate(prisma.doctorLiveAvailability, 'doctorLiveAvailability').upsert({
        where: { doctorProfileId: profile.id },
        create: {
          doctorProfileId: profile.id,
          status,
          acceptingCalls: status === 'ONLINE',
          lastHeartbeatAt: status === 'ONLINE' ? now : null,
          statusChangedAt: now,
        },
        update: {
          status,
          acceptingCalls: status === 'ONLINE',
          lastHeartbeatAt: status === 'ONLINE' ? now : null,
          statusChangedAt: now,
        },
      });
      sendSuccess(res, availability, 200);
    } catch (err) {
      next(err);
    }
  }
);

doctorConsultationsRouter.post(
  '/me/heartbeat',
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
 * A doctor can accept only a currently ringing consultation assigned to their profile.
 * The conditional update is the concurrency gate: two requests cannot both accept it.
 * Payment authorization must already be confirmed by a trusted provider webhook before
 * the consultation can enter RINGING; this endpoint never marks a payment as authorized.
 */
doctorConsultationsRouter.post(
  '/me/consultations/:consultationId/accept',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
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
            expiresAt: { gt: now },
          },
          data: { status: 'ACCEPTED', acceptedAt: now },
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

        await delegate(tx.doctorLiveAvailability, 'doctorLiveAvailability').updateMany({
          where: { doctorProfileId: profile.id, status: 'ONLINE' },
          data: { status: 'BUSY', acceptingCalls: false, statusChangedAt: now },
        });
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
