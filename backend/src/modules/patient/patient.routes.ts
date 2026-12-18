import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { patientService } from './patient.service.js';
import { homeCareShiftApprovalService } from '../home-care-attendance/home-care-shift-approval.service.js';
import {
  validateUpdatePatientConsentInput,
  validateUpdatePatientProfileInput,
} from './patient.schemas.js';

export const patientRouter = Router();

patientRouter.use(authenticateToken, requireRole(UserRole.PATIENT));

/**
 * GET /api/v1/patient/profile
 * Strictly derives userId from verified JWT token (prevents IDOR via query params).
 */
patientRouter.get(
  '/profile',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const profile = await patientService.getProfile(userId);
      sendSuccess(res, profile, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/patient/profile
 */
patientRouter.patch(
  '/profile',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }

      const validatedInput = validateUpdatePatientProfileInput(req.body);
      const updated = await patientService.updateProfile(userId, validatedInput, {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, updated, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/patient/profile/completion
 */
patientRouter.get(
  '/profile/completion',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const completion = await patientService.getProfileCompletion(userId);
      sendSuccess(res, completion, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/patient/consents
 */
patientRouter.get(
  '/consents',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const consents = await patientService.listConsents(userId);
      sendSuccess(res, consents, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PUT /api/v1/patient/consents
 */
patientRouter.put(
  '/consents',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const validated = validateUpdatePatientConsentInput(req.body);
      const saved = await patientService.upsertConsent(userId, validated, {
        ip: req.ip || req.socket.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      sendSuccess(res, saved, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/patient/home-care/shift-approvals
 * In-app source of truth for pending start/end approvals.
 */
patientRouter.get(
  '/home-care/shift-approvals',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      const result = await homeCareShiftApprovalService.listPendingForPatient(userId);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/patient/home-care/shift-approvals/:requestId/decision
 */
patientRouter.post(
  '/home-care/shift-approvals/:requestId/decision',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      const decision = req.body?.decision;
      if (decision !== 'APPROVE' && decision !== 'REJECT') {
        throw AppError.validation('decision must be APPROVE or REJECT');
      }
      const result = await homeCareShiftApprovalService.decideByPatient(
        userId,
        req.params.requestId as string,
        decision
      );
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);
