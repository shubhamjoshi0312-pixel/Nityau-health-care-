import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken } from '../../common/middleware/auth.middleware.js';
import { authRateLimiter } from '../../common/middleware/rate-limit.middleware.js';
import { AuthenticatedRequest } from '../../common/types/common.types.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import {
  clearAuthSessionCookies,
  setAuthSessionCookies,
  setRefreshSessionCookie,
  clearRefreshSessionCookie,
  parseCookieHeader,
  NITYAAYU_REFRESH_COOKIE,
  NITYAAYU_CSRF_COOKIE,
  CSRF_HEADER_NAME,
  verifyCsrfDoubleSubmit,
  verifySameOriginHeader,
  generateCsrfToken,
  setCsrfCookie,
} from '../../common/utils/cookie-session.util.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { authService } from './auth.service.js';

export const authRouter = Router();

/** Refresh cookies are browser-only; Android continues using its bearer-token contract. */
function isBrowserSessionRequest(req: AuthenticatedRequest): boolean {
  return Boolean(req.get('origin') && verifySameOriginHeader(req));
}
function browserSafeSessionResult<T extends { accessToken?: string }>(result: T): Omit<T, 'accessToken'> {
  const { accessToken: _accessToken, ...safeResult } = result;
  return safeResult;
}
authRouter.get('/csrf', (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.get('origin') || !verifySameOriginHeader(req)) throw AppError.forbidden('CSRF bootstrap origin is not allowed', ErrorCodes.INSUFFICIENT_PERMISSIONS);
    const csrfToken = generateCsrfToken();
    setCsrfCookie(res, csrfToken, req);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    sendSuccess(res, { csrfToken }, 200);
  } catch (err) { next(err); }
});


/**
 * POST /api/v1/auth/register
 * Rate-limited registration endpoint.
 */
authRouter.post(
  '/register',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (req.get('origin') && !verifySameOriginHeader(req)) {
        throw AppError.forbidden('Authentication request origin is not allowed', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      const result = await authService.register(req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      const csrfToken = setAuthSessionCookies(res, result.accessToken, req);
      if (isBrowserSessionRequest(req)) {
        const refresh = await authService.createRefreshSession(result.user.id);
        setRefreshSessionCookie(res, refresh.rawToken, refresh.expiresAt, req);
      }
      sendSuccess(res, isBrowserSessionRequest(req) ? { ...browserSafeSessionResult(result), csrfToken } : result, 201);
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
      if (req.get('origin') && !verifySameOriginHeader(req)) {
        throw AppError.forbidden('Authentication request origin is not allowed', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      const result = await authService.login(req.body, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      const csrfToken = setAuthSessionCookies(res, result.accessToken, req);
      if (isBrowserSessionRequest(req)) {
        const refresh = await authService.createRefreshSession(result.user.id);
        setRefreshSessionCookie(res, refresh.rawToken, refresh.expiresAt, req);
      }
      sendSuccess(res, isBrowserSessionRequest(req) ? { ...browserSafeSessionResult(result), csrfToken } : result, 200);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/auth/refresh
 * Rotates the HttpOnly refresh cookie. This route deliberately does not use
 * authenticateToken because the access token may already be expired.
 */
authRouter.post(
  '/refresh',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const cookies = parseCookieHeader(req.get('cookie'));
      if (
        (!req.get('origin') && !req.get('referer')) ||
        !verifySameOriginHeader(req)
      ) {
        throw AppError.forbidden('Refresh request failed same-origin validation', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      if (!verifyCsrfDoubleSubmit(cookies[NITYAAYU_CSRF_COOKIE], req.get(CSRF_HEADER_NAME))) {
        throw AppError.forbidden('Refresh request CSRF token is missing or invalid', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      const rawToken = cookies[NITYAAYU_REFRESH_COOKIE];
      const result = await authService.rotateRefreshToken(rawToken || '', {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      const csrfToken = setAuthSessionCookies(res, result.accessToken, req);
      setRefreshSessionCookie(res, result.rawToken, result.expiresAt, req);
      sendSuccess(res, { user: result.user, expiresIn: result.expiresIn, csrfToken }, 200);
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
 * POST /api/v1/auth/logout/refresh-session
 * Browser fallback when the short-lived access cookie has expired. Possession of the
 * HttpOnly refresh cookie alone is insufficient: same-origin and double-submit CSRF
 * checks are mandatory before revoking the refresh family.
 */
authRouter.post(
  '/logout/refresh-session',
  authRateLimiter.middleware,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const cookies = parseCookieHeader(req.get('cookie'));
      if (
        (!req.get('origin') && !req.get('referer')) ||
        !verifySameOriginHeader(req)
      ) {
        throw AppError.forbidden('Logout request failed same-origin validation', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      if (!verifyCsrfDoubleSubmit(cookies[NITYAAYU_CSRF_COOKIE], req.get(CSRF_HEADER_NAME))) {
        throw AppError.forbidden('Logout request CSRF token is missing or invalid', ErrorCodes.INSUFFICIENT_PERMISSIONS);
      }
      const rawToken = cookies[NITYAAYU_REFRESH_COOKIE];
      if (!rawToken) {
        throw AppError.unauthorized('Refresh session is missing or expired', ErrorCodes.UNAUTHORIZED);
      }
      await authService.revokeRefreshSession(rawToken);
      clearAuthSessionCookies(res, req);
      clearRefreshSessionCookie(res, req);
      sendSuccess(res, { loggedOut: true, revokedAt: new Date().toISOString() }, 200);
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
      const cookies = parseCookieHeader(req.get('cookie'));
      if (cookies[NITYAAYU_REFRESH_COOKIE]) {
        await authService.revokeRefreshSession(cookies[NITYAAYU_REFRESH_COOKIE]);
      }
      const result = await authService.logout(req.user, {
        ip: req.ip || req.socket?.remoteAddress,
        userAgent: req.get('user-agent'),
      });
      clearAuthSessionCookies(res, req);
      clearRefreshSessionCookie(res, req);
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
      const csrfToken = setAuthSessionCookies(res, result.accessToken, req);
      if (isBrowserSessionRequest(req)) {
        const refresh = await authService.createRefreshSession(result.user.id);
        setRefreshSessionCookie(res, refresh.rawToken, refresh.expiresAt, req);
        sendSuccess(res, { ...browserSafeSessionResult(result), csrfToken }, 200);
      } else {
        clearRefreshSessionCookie(res, req);
        sendSuccess(res, result, 200);
      }
    } catch (err) {
      next(err);
    }
  }
);

