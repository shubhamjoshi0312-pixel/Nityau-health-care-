import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { prisma } from '../../database/prisma.js';
import type { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';

export const teleconsultDoctorRouter = Router();
const settingsSchema = z.object({
  videoFeePaise: z.number().int().min(0).max(10_000_000).optional(),
  audioFeePaise: z.number().int().min(0).max(10_000_000).optional(),
}).strict();
const availabilitySchema = z.object({ acceptingLiveCalls: z.boolean() }).strict();

async function approvedDoctor(userId: string) {
  const profile = await prisma.partnerProfile.findUnique({ where: { userId } });
  if (!profile || profile.partnerCategory !== 'DOCTOR' ||
      profile.verificationStatus !== 'VERIFIED_APPROVED' || !profile.isPubliclyListed) {
    throw new AppError(
      'Doctor profile must be verified, approved and publicly listed before teleconsultation can be enabled.',
      403,
      ErrorCodes.INSUFFICIENT_PERMISSIONS
    );
  }
  return profile;
}

async function readSettings(partnerProfileId: string) {
  const settings = await prisma.teleconsultDoctorSettings.findUnique({
    where: { partnerProfileId },
  });
  if (!settings) {
    return {
      videoFeePaise: 0,
      audioFeePaise: 0,
      acceptingLiveCalls: false,
      lastSeenAt: null,
      availability: 'OFFLINE',
    };
  }
  const heartbeatFresh = settings.lastSeenAt !== null &&
    Date.now() - settings.lastSeenAt.getTime() <= 90_000;
  return {
    videoFeePaise: settings.videoFeePaise,
    audioFeePaise: settings.audioFeePaise,
    acceptingLiveCalls: settings.acceptingLiveCalls,
    lastSeenAt: settings.lastSeenAt,
    availability: settings.acceptingLiveCalls && heartbeatFresh ? 'ONLINE' : 'OFFLINE',
  };
}

teleconsultDoctorRouter.get(
  '/doctor/settings',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await approvedDoctor(req.user!.id);
      sendSuccess(res, {
        doctor: {
          displayName: profile.displayName,
          registrationNumberMasked: profile.licenseNumberMasked,
          registrationAuthority: profile.licenseAuthority,
          verified: true,
        },
        settings: await readSettings(profile.id),
      }, 200);
    } catch (err) { next(err); }
  }
);

teleconsultDoctorRouter.patch(
  '/doctor/settings',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await approvedDoctor(req.user!.id);
      const parsed = settingsSchema.safeParse(req.body);
      if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        throw AppError.validation('Provide a valid videoFeePaise and/or audioFeePaise value.');
      }
      const current = await prisma.teleconsultDoctorSettings.findUnique({
        where: { partnerProfileId: profile.id },
      });
      const settings = current
        ? await prisma.teleconsultDoctorSettings.update({
            where: { partnerProfileId: profile.id },
            data: parsed.data,
          })
        : await prisma.teleconsultDoctorSettings.create({
            data: { partnerProfileId: profile.id, ...parsed.data },
          });
      sendSuccess(res, {
        videoFeePaise: settings.videoFeePaise,
        audioFeePaise: settings.audioFeePaise,
        acceptingLiveCalls: settings.acceptingLiveCalls,
      }, 200);
    } catch (err) { next(err); }
  }
);

teleconsultDoctorRouter.patch(
  '/doctor/availability',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await approvedDoctor(req.user!.id);
      const parsed = availabilitySchema.safeParse(req.body);
      if (!parsed.success) throw AppError.validation('acceptingLiveCalls must be a boolean.');
      const current = await prisma.teleconsultDoctorSettings.findUnique({
        where: { partnerProfileId: profile.id },
      });
      const data = {
        acceptingLiveCalls: parsed.data.acceptingLiveCalls,
        lastSeenAt: parsed.data.acceptingLiveCalls ? new Date() : null,
      };
      const settings = current
        ? await prisma.teleconsultDoctorSettings.update({
            where: { partnerProfileId: profile.id },
            data,
          })
        : await prisma.teleconsultDoctorSettings.create({
            data: { partnerProfileId: profile.id, ...data },
          });
      sendSuccess(res, {
        acceptingLiveCalls: settings.acceptingLiveCalls,
        availability: settings.acceptingLiveCalls ? 'ONLINE' : 'OFFLINE',
      }, 200);
    } catch (err) { next(err); }
  }
);

teleconsultDoctorRouter.post(
  '/doctor/presence/heartbeat',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const profile = await approvedDoctor(req.user!.id);
      const settings = await prisma.teleconsultDoctorSettings.findUnique({
        where: { partnerProfileId: profile.id },
      });
      if (!settings || !settings.acceptingLiveCalls) {
        throw new AppError('Turn on live availability before sending a heartbeat.', 409, ErrorCodes.CONFLICT);
      }
      await prisma.teleconsultDoctorSettings.update({
        where: { partnerProfileId: profile.id },
        data: { lastSeenAt: new Date() },
      });
      sendSuccess(res, { availability: 'ONLINE' }, 200);
    } catch (err) { next(err); }
  }
);
