import { Router, type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { authenticateToken } from '../../common/middleware/auth.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { privacyService } from './privacy.service.js';

export const publicPrivacyRouter = Router();
export const patientPrivacyRouter = Router();
export const adminPrivacyRouter = Router();

function extractActor(req: AuthenticatedRequest): { userId: string; role: UserRole | string } {
  const userId = req.user?.id || req.user?.userId;
  const role = req.user?.role;
  if (!userId || !role) {
    throw AppError.unauthorized(
      'Authenticated user identity missing in token',
      ErrorCodes.UNAUTHORIZED
    );
  }
  return { userId, role };
}

function extractClientContext(req: Request): { ip?: string; userAgent?: string } {
  return {
    ip: req.ip || req.socket?.remoteAddress,
    userAgent: req.get('user-agent'),
  };
}

// ============================================================================
// 1. PUBLIC BILINGUAL PRIVACY POLICY & TERMS (/api/v1/privacy)
// ============================================================================

publicPrivacyRouter.get('/documents', (_req: Request, res: Response) => {
  const docs = privacyService.getLegalDocuments();
  sendSuccess(res, docs, 200);
});

// ============================================================================
// 2. PATIENT PRIVACY, CONSENT, ACCOUNT LIFECYCLE & DATA RIGHTS (/api/v1/patient/privacy)
// ============================================================================

patientPrivacyRouter.use(authenticateToken);

patientPrivacyRouter.get('/documents', (_req: AuthenticatedRequest, res: Response) => {
  const docs = privacyService.getLegalDocuments();
  sendSuccess(res, docs, 200);
});

patientPrivacyRouter.get(
  '/consents',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const queryTargetUserId =
        (req.query.userId as string | undefined) ||
        (req.query.patientUserId as string | undefined);
      if (actor.role !== UserRole.PATIENT || (queryTargetUserId && queryTargetUserId !== actor.userId)) {
        // Delegate to service ownership guard to record UNAUTHORIZED_ACCESS_BLOCKED audit log
        await privacyService.exportPatientPersonalData(
          actor.userId,
          actor.role,
          queryTargetUserId,
          extractClientContext(req)
        );
      }
      const dashboard = await privacyService.getConsentDashboard(actor.userId);
      sendSuccess(res, dashboard, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.post(
  '/consents',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const result = await privacyService.updateSingleConsent(
        actor.userId,
        actor.role,
        req.body,
        extractClientContext(req)
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.get(
  '/consents/history',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      if (actor.role !== UserRole.PATIENT) {
        throw AppError.forbidden(
          'Only authenticated PATIENT accounts can view patient consent history',
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      const history = await privacyService.getConsentHistory(actor.userId);
      sendSuccess(res, { items: history }, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.get(
  '/retention-summary',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      if (actor.role !== UserRole.PATIENT) {
        throw AppError.forbidden(
          'Only authenticated PATIENT accounts can view patient retention summary',
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      const summary = await privacyService.getAccountRetentionSummary(actor.userId);
      sendSuccess(res, summary, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.post(
  '/account-requests',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const created = await privacyService.createAccountLifecycleRequest(
        actor.userId,
        actor.role,
        req.body,
        extractClientContext(req)
      );
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.get(
  '/account-requests',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const queryTargetUserId =
        (req.query.userId as string | undefined) ||
        (req.query.patientUserId as string | undefined);
      if (actor.role !== UserRole.PATIENT || (queryTargetUserId && queryTargetUserId !== actor.userId)) {
        await privacyService.exportPatientPersonalData(
          actor.userId,
          actor.role,
          queryTargetUserId,
          extractClientContext(req)
        );
      }
      const items = await privacyService.listPatientAccountLifecycleRequests(actor.userId);
      sendSuccess(res, { items }, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.get(
  '/data-export',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const queryTargetUserId =
        (req.query.userId as string | undefined) ||
        (req.query.patientUserId as string | undefined);
      const exported = await privacyService.exportPatientPersonalData(
        actor.userId,
        actor.role,
        queryTargetUserId,
        extractClientContext(req)
      );
      sendSuccess(res, exported, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.post(
  '/data-rights-requests',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const created = await privacyService.createDataRightsRequest(
        actor.userId,
        actor.role,
        req.body,
        extractClientContext(req)
      );
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.get(
  '/data-rights-requests',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      if (actor.role !== UserRole.PATIENT) {
        throw AppError.forbidden(
          'Only authenticated PATIENT accounts can list patient data-rights requests',
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      const items = await privacyService.listPatientDataRightsRequests(actor.userId);
      sendSuccess(res, { items }, 200);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.post(
  '/grievances',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const created = await privacyService.createPrivacyGrievance(
        actor.userId,
        actor.role,
        req.body,
        extractClientContext(req)
      );
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

patientPrivacyRouter.get(
  '/grievances',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      if (actor.role !== UserRole.PATIENT) {
        throw AppError.forbidden(
          'Only authenticated PATIENT accounts can list patient privacy grievances',
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }
      const items = await privacyService.listPatientGrievances(actor.userId);
      sendSuccess(res, { items }, 200);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. ADMIN PRIVACY & ACCOUNT DELETION REVIEW (/api/v1/admin/privacy)
// ============================================================================

adminPrivacyRouter.use(authenticateToken);

adminPrivacyRouter.get(
  '/overview',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const overview = await privacyService.listAdminPrivacyOverview(
        actor,
        extractClientContext(req)
      );
      sendSuccess(res, overview, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminPrivacyRouter.post(
  '/grievances/:grievanceId/review',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const updated = await privacyService.adminReviewPrivacyGrievance(
        actor,
        req.params.grievanceId as string,
        req.body,
        extractClientContext(req)
      );
      sendSuccess(res, updated, 200);
    } catch (err) {
      next(err);
    }
  }
);

adminPrivacyRouter.post(
  '/account-requests/:requestId/review',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const updated = await privacyService.adminReviewAccountLifecycleRequest(
        actor,
        req.params.requestId as string,
        req.body,
        extractClientContext(req)
      );
      sendSuccess(res, updated, 200);
    } catch (err) {
      next(err);
    }
  }
);
