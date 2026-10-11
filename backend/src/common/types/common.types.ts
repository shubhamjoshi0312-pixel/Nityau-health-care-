import { Request } from 'express';
import { UserRole } from './roles.enum.js';

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  requestId?: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorDetail;
}

export interface AuthTokenPayload {
  userId: string;
  mobile: string;
  role: UserRole;
  tokenFamilyId?: string;
}

export interface AuthenticatedUser {
  id: string;
  userId: string;
  mobile: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  id?: string;
  user?: AuthenticatedUser;
}
