import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import type { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { partnerCredentialsService } from './partner-credentials.service.js';

export const partnerCredentialsRouter = Router();

function trace(req: AuthenticatedRequest) {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress,
    userAgent: req.get('user-agent'),
  };
}

const PARTNER_ROLES = [
  UserRole.LAB,
  UserRole.DOCTOR,
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
  UserRole.PHYSIOTHERAPIST,
  UserRole.PHLEBOTOMIST,
  UserRole.PHARMACY,
  UserRole.DELIVERY,
  UserRole.HOSPITAL,
];

partnerCredentialsRouter.get(
  '/partner/credentials',
  authenticateToken,
  requireRole(...PARTNER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await partnerCredentialsService.listOwnCredentials(req.user!.id, req.user!.role as UserRole));
    } catch (error) {
      next(error);
    }
  }
);

partnerCredentialsRouter.post(
  '/partner/credentials',
  authenticateToken,
  requireRole(...PARTNER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const created = await partnerCredentialsService.uploadOwnCredential(
        req.user!.id,
        req.user!.role as UserRole,
        req.body,
        trace(req)
      );
      sendSuccess(res, created, 201);
    } catch (error) {
      next(error);
    }
  }
);

partnerCredentialsRouter.get(
  '/admin/partner-credentials',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      sendSuccess(res, await partnerCredentialsService.listAdminQueue(
        req.user!.id,
        req.user!.role as UserRole,
        status
      ));
    } catch (error) {
      next(error);
    }
  }
);

partnerCredentialsRouter.get(
  '/admin/partner-credentials/:documentId/download',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const downloaded = await partnerCredentialsService.downloadCredentialAsAdmin(
        req.user!.id,
        req.user!.role as UserRole,
        req.params.documentId as string,
        trace(req)
      );
      res.setHeader('Content-Type', downloaded.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${downloaded.safeFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.status(200).send(downloaded.fileBuffer);
    } catch (error) {
      next(error);
    }
  }
);

partnerCredentialsRouter.post(
  '/admin/partner-credentials/:documentId/review',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await partnerCredentialsService.reviewCredential(
        req.user!.id,
        req.user!.role as UserRole,
        req.params.documentId as string,
        req.body,
        trace(req)
      );
      sendSuccess(res, updated);
    } catch (error) {
      next(error);
    }
  }
);
