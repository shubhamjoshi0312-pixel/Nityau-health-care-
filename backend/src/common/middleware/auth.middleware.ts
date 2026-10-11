import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/common.types.js';
import { UserRole } from '../types/roles.enum.js';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import { cryptoUtil } from '../utils/crypto.util.js';

export const authenticateToken = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(AppError.unauthorized('Authorization Bearer token required', ErrorCodes.UNAUTHORIZED));
    return;
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = cryptoUtil.verifyAccessToken(token);
    req.user = {
      id: payload.userId,
      userId: payload.userId,
      mobile: payload.mobile,
      role: payload.role,
    };
    next();
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'TokenExpiredError') {
      next(AppError.unauthorized('Token has expired', ErrorCodes.TOKEN_EXPIRED));
      return;
    }
    next(AppError.unauthorized('Invalid authorization token', ErrorCodes.INVALID_TOKEN));
  }
};

/**
 * Reusable Role-Based Access Control (RBAC) middleware foundation.
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        AppError.forbidden(
          `Access forbidden for role: ${req.user.role}. Required roles: [${allowedRoles.join(', ')}]`,
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        )
      );
      return;
    }

    next();
  };
};
