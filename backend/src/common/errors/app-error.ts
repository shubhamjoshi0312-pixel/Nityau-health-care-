import { ErrorCodes, ErrorCodeType } from './error-codes.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCodeType;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code: ErrorCodeType = ErrorCodes.INTERNAL_SERVER_ERROR,
    details?: unknown
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message: string, code: ErrorCodeType = ErrorCodes.BAD_REQUEST, details?: unknown): AppError {
    return new AppError(message, 400, code, details);
  }

  static validation(message: string, details?: unknown): AppError {
    return new AppError(message, 422, ErrorCodes.VALIDATION_ERROR, details);
  }

  static unauthorized(message = 'Authentication required', code: ErrorCodeType = ErrorCodes.UNAUTHORIZED): AppError {
    return new AppError(message, 401, code);
  }

  static forbidden(message = 'Access denied', code: ErrorCodeType = ErrorCodes.FORBIDDEN): AppError {
    return new AppError(message, 403, code);
  }

  static notFound(message = 'Resource not found', code: ErrorCodeType = ErrorCodes.RESOURCE_NOT_FOUND): AppError {
    return new AppError(message, 404, code);
  }

  static conflict(message: string, code: ErrorCodeType = ErrorCodes.CONFLICT): AppError {
    return new AppError(message, 409, code);
  }

  static tooManyRequests(message = 'Rate limit exceeded. Please try again later.'): AppError {
    return new AppError(message, 429, ErrorCodes.TOO_MANY_REQUESTS);
  }

  static internal(message = 'An unexpected internal error occurred'): AppError {
    return new AppError(message, 500, ErrorCodes.INTERNAL_SERVER_ERROR);
  }
}
