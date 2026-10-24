import type { Request } from 'express';
import { UserRole } from './roles.enum.js';

export interface AuthenticatedUser {
  id: string;
  userId: string;
  mobile: string;
  role: UserRole;
  jti?: string;
  exp?: number;
}
export const AuthenticatedUser = {};

export interface AuthenticatedRequest extends Request {
  id?: string;
  user?: AuthenticatedUser;
}
export const AuthenticatedRequest = {};

export interface PaginationParams {
  limit: number;
  offset: number;
}
export const PaginationParams = {};

export function parseBoundedPagination(
  query: Record<string, unknown>,
  defaultLimit = 20,
  maxLimit = 50
): PaginationParams {
  const rawLimit = query.limit !== undefined ? Number(query.limit) : defaultLimit;
  const rawOffset = query.offset !== undefined ? Number(query.offset) : 0;

  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(1, Math.floor(rawLimit)), maxLimit)
    : defaultLimit;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  return { limit, offset };
}
