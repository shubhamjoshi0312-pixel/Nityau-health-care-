import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import { AuthenticatedRequest } from '../types/common.types.js';
import { env, isStagingOrProductionEnv } from '../../config/env.js';
import { logger, redactSensitiveText } from '../utils/logger.util.js';

const SENSITIVE_INTERNAL_ERROR_PATTERNS =
  /(?:postgres(?:ql)?|prisma|sql|select\s+|insert\s+|update\s+|delete\s+|password authentication|econnrefused|enotfound|etimedout|host\s+")/i;

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const authReq = req as AuthenticatedRequest;

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: redactSensitiveText(err.message),
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      requestId: authReq.id,
    });
    return;
  }

  // body-parser reports oversized JSON payloads as entity.too.large (HTTP 413).
  // Return a safe client error instead of leaking it into the generic 500 handler.
  if (
    err &&
    typeof err === 'object' &&
    ('type' in err && (err as { type?: unknown }).type === 'entity.too.large' ||
      'status' in err && (err as { status?: unknown }).status === 413)
  ) {
    res.status(413).json({
      success: false,
      error: {
        code: ErrorCodes.BAD_REQUEST,
        message: 'Request body exceeds the 100 KB limit',
      },
      requestId: authReq.id,
    });
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  ) {
    res.status(409).json({
      success: false,
      error: {
        code: ErrorCodes.CONFLICT,
        message: 'Resource conflict: a record with the same unique identifier already exists',
      },
      requestId: authReq.id,
    });
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2034'
  ) {
    res.status(409).json({
      success: false,
      error: {
        code: ErrorCodes.CONFLICT,
        message:
          'Transaction conflict detected due to concurrent modification. Please retry the request.',
      },
      requestId: authReq.id,
    });
    return;
  }

  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error';

  // Keep the client response generic in staging/production, but emit enough
  // non-sensitive diagnostics to identify the failing subsystem in Render.
  const errorName = err instanceof Error ? err.name : 'UnknownError';
  const errorCode =
    err && typeof err === 'object' && 'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : undefined;
  // Prisma P2011 is a NOT NULL violation. Log only the allowlisted model and
  // constraint identifiers so production diagnostics can identify the failing
  // database field without exposing query parameters, row data, or raw metadata.
  const prismaMeta =
    err && typeof err === 'object' && 'meta' in err &&
    (err as { meta?: unknown }).meta && typeof (err as { meta?: unknown }).meta === 'object'
      ? (err as { meta: Record<string, unknown> }).meta
      : undefined;
  const prismaModelName =
    typeof prismaMeta?.modelName === 'string'
      ? redactSensitiveText(prismaMeta.modelName).slice(0, 80)
      : undefined;
  const prismaConstraint =
    typeof prismaMeta?.constraint === 'string'
      ? redactSensitiveText(prismaMeta.constraint).slice(0, 120)
      : undefined;

  logger.error('Unhandled API request error', {
    requestId: authReq.id,
    method: req.method,
    path: req.path,
    errorName,
    ...(errorCode ? { errorCode } : {}),
    ...(prismaModelName ? { prismaModelName } : {}),
    ...(prismaConstraint ? { prismaConstraint } : {}),
  });
  const isSensitiveOrProd =
    isStagingOrProductionEnv(env.NODE_ENV) || SENSITIVE_INTERNAL_ERROR_PATTERNS.test(rawMessage);
  const safeMessage = isSensitiveOrProd
    ? 'Internal server error'
    : redactSensitiveText(rawMessage);

  res.status(500).json({
    success: false,
    error: {
      code: ErrorCodes.INTERNAL_ERROR,
      message: safeMessage,
    },
    requestId: authReq.id,
  });
};
