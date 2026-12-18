import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { patientService } from './patient.service.js';
import {
  listPatientNotifications,
  markPatientNotificationRead,
  markAllPatientNotificationsRead,
} from './patient-notifications.service.js';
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
 * GET /api/v1/patient/notifications
 * Returns only the authenticated patient's notification inbox and unread count.
 */
patientRouter.get(
  '/notifications',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const requestedLimit = Number(req.query.limit);
      const limit = Number.isFinite(requestedLimit) ? requestedLimit : 30;
      const result = await listPatientNotifications(userId, limit);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/patient/notifications/:notificationId/read
 * Ownership is part of the update predicate; another patient's ID can never be marked read.
 */
patientRouter.patch(
  '/notifications/:notificationId/read',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const notificationId = String(req.params.notificationId || '').trim();
      if (!notificationId || notificationId.length > 128) {
        throw AppError.validation('Invalid notification ID');
      }
      const result = await markPatientNotificationRead(userId, notificationId);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/patient/notifications/read-all
 */
patientRouter.post(
  '/notifications/read-all',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const result = await markAllPatientNotificationsRead(userId);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);
