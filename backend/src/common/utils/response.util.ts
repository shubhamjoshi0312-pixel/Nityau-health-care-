import { Response } from 'express';
import { ApiSuccessResponse, ApiErrorResponse } from '../types/common.types.js';
import { ErrorCodeType } from '../errors/error-codes.js';

export const sendSuccess = <T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: Record<string, unknown>
): Response<ApiSuccessResponse<T>> => {
  return res.status(statusCode).json({
    success: true,
    data,
    ...(meta && { meta }),
  });
};

export const sendError = (
  res: Response,
  statusCode: number,
  code: ErrorCodeType,
  message: string,
  requestId?: string,
  details?: unknown
): Response<ApiErrorResponse> => {
  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(requestId && { requestId }),
      ...(details !== undefined && { details }),
    },
  });
};
