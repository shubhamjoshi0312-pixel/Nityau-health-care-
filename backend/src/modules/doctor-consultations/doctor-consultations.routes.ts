import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { DoctorLiveStatus } from '@prisma/client';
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
            live?.status === DoctorLiveStatus.ONLINE &&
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
        live?.status === DoctorLiveStatus.ONLINE &&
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
      const status = parsed.data.status === 'ONLINE' ? DoctorLiveStatus.ONLINE : DoctorLiveStatus.OFFLINE;
      const availability = await delegate(prisma.doctorLiveAvailability, 'doctorLiveAvailability').upsert({
        where: { doctorProfileId: profile.id },
        create: {
          doctorProfileId: profile.id,
          status,
          acceptingCalls: status === DoctorLiveStatus.ONLINE,
          lastHeartbeatAt: status === DoctorLiveStatus.ONLINE ? now : null,
          statusChangedAt: now,
        },
        update: {
          status,
          acceptingCalls: status === DoctorLiveStatus.ONLINE,
          lastHeartbeatAt: status === DoctorLiveStatus.ONLINE ? now : null,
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
          status: { in: [DoctorLiveStatus.ONLINE, DoctorLiveStatus.BUSY] },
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
