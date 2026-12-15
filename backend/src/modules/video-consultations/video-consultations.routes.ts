import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import type { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { videoConsultationsService } from './video-consultations.service.js';

export const videoConsultationsRouter = Router();

videoConsultationsRouter.get(
  '/patient/video-consultations/invitations',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.listPatientInvitations(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

videoConsultationsRouter.get(
  '/doctor/video-consultations/invitations',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.listDoctorInvitations(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

videoConsultationsRouter.post(
  '/doctor/consultations/:encounterId/video-call/accept',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.acceptVideoCall(
        req.user!.id,
        req.user!.role,
        req.params.encounterId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

videoConsultationsRouter.post(
  '/doctor/consultations/:encounterId/video-call/end',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.endVideoCall(
        req.user!.id,
        req.user!.role,
        req.params.encounterId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

videoConsultationsRouter.post(
  '/patient/video-consultations/:encounterId/video-call/end',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.endVideoCall(
        req.user!.id,
        req.user!.role,
        req.params.encounterId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

videoConsultationsRouter.post(
  '/doctor/consultations/:encounterId/video-token',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.createParticipantToken(
        req.user!.id,
        req.user!.role,
        req.params.encounterId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

videoConsultationsRouter.post(
  '/patient/video-consultations/:encounterId/video-token',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await videoConsultationsService.createParticipantToken(
        req.user!.id,
        req.user!.role,
        req.params.encounterId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);
