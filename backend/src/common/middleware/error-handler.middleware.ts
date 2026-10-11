import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import { sendError } from '../utils/response.util.js';
import { logger } from '../utils/logger.util.js';
import { AuthenticatedRequest } from '../types/common.types.js';

export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void => {
  const customReq = req as AuthenticatedRequest;
  const requestId = customReq.id;

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error(`Server error: ${err.message}`, err, { path: req.path }, requestId);
    } else {
      logger.warn(`Client operational error: ${err.message}`, { path: req.path, code: err.code }, requestId);
    }

    sendError(res, err.statusCode, err.code, err.message, requestId, err.details);
    return;
  }

  // Handle SyntaxError from malformed JSON bodies
  if ('type' in err && (err as { type: string }).type === 'entity.parse.failed') {
    sendError(res, 400, ErrorCodes.BAD_REQUEST, 'Malformed JSON payload provided', requestId);
    return;
  }

  // Unhandled / Internal unexpected error - mask internal details
  logger.error('Unhandled internal application error', err, { path: req.path }, requestId);
  sendError(
    res,
    500,
    ErrorCodes.INTERNAL_SERVER_ERROR,
    'An unexpected internal error occurred. Please try again later.',
    requestId
  );
};
