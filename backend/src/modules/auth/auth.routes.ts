import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken } from '../../common/middleware/auth.middleware.js';
import { authRateLimiter } from '../../common/middleware/rate-limit.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import {
  clearAuthSessionCookies,
  setAuthSessionCookies,
} from '../../common/utils/cookie-session.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { authService } from './auth.service.js';

export const authRouter = Router();

/**
 * POST /api/v1/auth/register
 * Rate-limited registration endpoint.
 */
authRouter.post(
  '/register',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await authService.register(req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      setAuthSessionCookies(res, result.accessToken, req);
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/auth/login
 * Rate-limited password authentication endpoint.
 * Sets HttpOnly SameSite=Strict session cookie + CSRF cookie for web sessions while preserving
 * the JSON { user, accessToken, expiresIn } body for Android clients.
 */
authRouter.post(
  '/login',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await authService.login(req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      setAuthSessionCookies(res, result.accessToken, req);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/auth/me
 * Returns sanitized current session user.
 */
authRouter.get(
  '/me',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const me = await authService.getMe(userId);
      sendSuccess(res, me, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/auth/preferences/language
 * Saves the signed-in user's language preference across web and mobile clients.
 */
authRouter.patch(
  '/preferences/language',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id || req.user?.userId;
      if (!userId) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const updated = await authService.updatePreferredLocale(userId, req.body?.preferredLocale);
      sendSuccess(res, updated, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/auth/logout
 * Revokes the current access token jti and clears HttpOnly session + CSRF cookies.
 */
authRouter.post(
  '/logout',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const result = await authService.logout(req.user, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      clearAuthSessionCookies(res, req);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/auth/change-password
 * Verifies current password, sets new strong password, revokes previous token jti, and issues a rotated session token.
 */
authRouter.post(
  '/change-password',
  authRateLimiter.middleware,
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        throw AppError.unauthorized('User identity missing in token', ErrorCodes.UNAUTHORIZED);
      }
      const result = await authService.changePassword(req.user, req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      setAuthSessionCookies(res, result.accessToken, req);
      sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
);

