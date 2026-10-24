import { type ErrorCode, ErrorCodes } from './error-codes.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode = 500,
    code: ErrorCode = ErrorCodes.INTERNAL_ERROR,
    details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static unauthorized(message: string, code: ErrorCode = ErrorCodes.UNAUTHORIZED): AppError {
    return new AppError(message, 401, code);
  }

  static forbidden(
    message: string,
    code: ErrorCode = ErrorCodes.INSUFFICIENT_PERMISSIONS
  ): AppError {
    return new AppError(message, 403, code);
  }

  static notFound(message: string, code: ErrorCode = ErrorCodes.RESOURCE_NOT_FOUND): AppError {
    return new AppError(message, 404, code);
  }

  static badRequest(message: string, code: ErrorCode = ErrorCodes.BAD_REQUEST): AppError {
    return new AppError(message, 400, code);
  }

  static conflict(message: string, code: ErrorCode = ErrorCodes.CONFLICT): AppError {
    return new AppError(message, 409, code);
  }

  static validation(message: string, details?: unknown): AppError {
    return new AppError(message, 422, ErrorCodes.VALIDATION_ERROR, details);
  }

  static tooManyRequests(
    message: string,
    details?: unknown,
    code: ErrorCode = ErrorCodes.RATE_LIMIT_EXCEEDED
  ): AppError {
    return new AppError(message, 429, code, details);
  }

  static serviceUnavailable(
    message: string,
    code: ErrorCode = ErrorCodes.SERVICE_UNAVAILABLE
  ): AppError {
    return new AppError(message, 503, code);
  }

  static internal(message: string): AppError {
    return new AppError(message, 500, ErrorCodes.INTERNAL_ERROR);
  }
}
