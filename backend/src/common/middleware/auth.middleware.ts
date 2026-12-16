import type { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/common.types.js';
import { UserRole } from '../types/roles.enum.js';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import { cryptoUtil } from '../utils/crypto.util.js';
import {
  clearAuthSessionCookies,
  clearExpiredAccessSessionCookie,
  CSRF_HEADER_NAME,
  isStateChangingMethod,
  NITYAAYU_CSRF_COOKIE,
  NITYAAYU_SESSION_COOKIE,
  parseCookieHeader,
  verifyCsrfDoubleSubmit,
  verifySameOriginHeader,
} from '../utils/cookie-session.util.js';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';

/**
 * Verifies Bearer JWT access tokens or HttpOnly session cookies (signature, expiry, issuer,
 * audience, required claims, revocation status, active user state, and CSRF/Origin checks for
 * cookie-authenticated state-changing requests) and attaches req.user.
 */
export const authenticateToken = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  const parsedCookies = parseCookieHeader(req.headers.cookie);

  let token = '';
  let authSource: 'BEARER' | 'COOKIE' = 'BEARER';

  if (authHeader !== undefined) {
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      next(
        AppError.unauthorized('Missing or malformed Authorization header', ErrorCodes.UNAUTHORIZED)
      );
      return;
    }
    token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      next(AppError.unauthorized('Empty Bearer token', ErrorCodes.UNAUTHORIZED));
      return;
    }
    authSource = 'BEARER';
  } else if (parsedCookies[NITYAAYU_SESSION_COOKIE]) {
    token = parsedCookies[NITYAAYU_SESSION_COOKIE].trim();
    if (!token) {
      clearAuthSessionCookies(res, req);
      next(
        AppError.unauthorized('Missing or malformed Authorization header', ErrorCodes.UNAUTHORIZED)
      );
      return;
    }
    authSource = 'COOKIE';
  } else {
    next(
      AppError.unauthorized('Missing or malformed Authorization header', ErrorCodes.UNAUTHORIZED)
    );
    return;
  }

  try {
    const decoded = cryptoUtil.verifyAccessToken(token) as {
      id?: string;
      userId?: string;
      mobile?: string;
      role?: UserRole;
      jti?: string;
      exp?: number;
    };

    const resolvedId = decoded.userId || decoded.id;
    if (!resolvedId || !decoded.role) {
      if (authSource === 'COOKIE') {
        clearAuthSessionCookies(res, req);
      }
      next(
        AppError.unauthorized('Token payload missing identity claims', ErrorCodes.INVALID_TOKEN)
      );
      return;
    }

    let authoritativeRole: UserRole = decoded.role;
    let authoritativeMobile: string = decoded.mobile || '';

    if (isDatabaseConnected()) {
      if (decoded.jti) {
        const revoked = await prisma.revokedToken.findUnique({
          where: { jti: decoded.jti },
        });
        if (revoked) {
          if (authSource === 'COOKIE') {
            clearAuthSessionCookies(res, req);
          }
          next(
            AppError.unauthorized('Access token has been revoked', ErrorCodes.INVALID_TOKEN)
          );
          return;
        }
      }

      const existingUser = await prisma.user.findUnique({
        where: { id: resolvedId },
      });
      if (!existingUser) {
        if (authSource === 'COOKIE') {
          clearAuthSessionCookies(res, req);
        }
        next(AppError.unauthorized('User account not found', ErrorCodes.UNAUTHORIZED));
        return;
      }
      if (!existingUser.isActive) {
        if (authSource === 'COOKIE') {
          clearAuthSessionCookies(res, req);
        }
        next(
          AppError.unauthorized('User account is deactivated', ErrorCodes.UNAUTHORIZED)
        );
        return;
      }
      authoritativeRole = existingUser.role as UserRole;
      authoritativeMobile = existingUser.mobile;
    }

    // Enforce Origin/Referer and Double-Submit CSRF verification on cookie-authenticated mutations
    if (authSource === 'COOKIE' && isStateChangingMethod(req.method)) {
      if (!verifySameOriginHeader(req)) {
        next(
          AppError.forbidden(
            'Cross-origin state-changing cookie request blocked',
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          )
        );
        return;
      }

      const csrfCookie = parsedCookies[NITYAAYU_CSRF_COOKIE];
      const csrfHeader = req.header(CSRF_HEADER_NAME);
      if (!verifyCsrfDoubleSubmit(csrfCookie, csrfHeader)) {
        next(
          AppError.forbidden(
            'CSRF token missing or invalid for cookie-authenticated request',
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          )
        );
        return;
      }
    }

    req.user = {
      id: resolvedId,
      userId: resolvedId,
      mobile: authoritativeMobile,
      role: authoritativeRole,
      jti: decoded.jti,
      exp: decoded.exp,
    };
    next();
  } catch (err: any) {
    if (err?.name === 'TokenExpiredError') {
      if (authSource === 'COOKIE') {
        clearExpiredAccessSessionCookie(res, req);
      }
      next(AppError.unauthorized('Access token has expired', ErrorCodes.TOKEN_EXPIRED));
      return;
    }
    if (authSource === 'COOKIE') {
      clearAuthSessionCookies(res, req);
    }
    next(AppError.unauthorized('Invalid or tampered access token', ErrorCodes.INVALID_TOKEN));
  }
};

/**
 * Enforces role-based access control across NityaAyu healthcare roles.
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(
        AppError.unauthorized('Authentication required before role check', ErrorCodes.UNAUTHORIZED)
      );
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        AppError.forbidden(
          `Access forbidden for role: ${req.user.role}`,
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        )
      );
      return;
    }

    next();
  };
};
