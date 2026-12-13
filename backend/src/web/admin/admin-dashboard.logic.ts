import { UserRole } from '../../common/types/roles.enum.js';

export type AdminDashboardSection =
  | 'OVERVIEW'
  | 'BOOKING_QUEUE'
  | 'BOOKING_DETAIL'
  | 'USERS'
  | 'AUDIT_LOGS'
  | 'MARKETPLACE_OPS';

export type AdminViewStatus =
  | 'IDLE'
  | 'LOADING'
  | 'READY'
  | 'EMPTY'
  | 'OFFLINE'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'SERVER_ERROR';

export interface AdminRoleCapabilities {
  isAllowedAdminConsole: boolean;
  canViewOverview: boolean;
  canViewBookingQueue: boolean;
  canDispatchBookings: boolean;
  canViewUsers: boolean;
  canMutateUserStatus: boolean;
  canCreateUsers: boolean;
  canViewAuditLogs: boolean;
  canVerifyMarketplacePartners: boolean;
  canManageMarketplaceFinance: boolean;
  canReviewClinicalSops: boolean;
  canViewClinicalDetails: boolean;
}
export const AdminRoleCapabilities = {};

const ALLOWED_ADMIN_ROLES = new Set<string>([
  UserRole.SUPER_ADMIN,
  UserRole.OPERATIONS_ADMIN,
  UserRole.CLINICAL_ADMIN,
  UserRole.SUPPORT_ADMIN,
  UserRole.FINANCE_ADMIN,
]);

/**
 * Evaluates administrative console capabilities for a user role.
 * Supplementary to server-side RBAC middleware (`requireRole`).
 * Strictly blocks FINANCE_ADMIN from unnecessary clinical details (canViewClinicalDetails = false).
 */
export function getAdminRoleCapabilities(role: string | null | undefined): AdminRoleCapabilities {
  const normalized = (role || '').trim().toUpperCase();
  const isAllowedAdminConsole = ALLOWED_ADMIN_ROLES.has(normalized);

  if (!isAllowedAdminConsole) {
    return {
      isAllowedAdminConsole: false,
      canViewOverview: false,
      canViewBookingQueue: false,
      canDispatchBookings: false,
      canViewUsers: false,
      canMutateUserStatus: false,
      canCreateUsers: false,
      canViewAuditLogs: false,
      canVerifyMarketplacePartners: false,
      canManageMarketplaceFinance: false,
      canReviewClinicalSops: false,
      canViewClinicalDetails: false,
    };
  }

  const isFinanceOnly = normalized === UserRole.FINANCE_ADMIN;

  return {
    isAllowedAdminConsole: true,
    canViewOverview: true,
    canViewBookingQueue: !isFinanceOnly,
    canDispatchBookings:
      normalized === UserRole.SUPER_ADMIN || normalized === UserRole.OPERATIONS_ADMIN,
    canViewUsers:
      normalized === UserRole.SUPER_ADMIN || normalized === UserRole.OPERATIONS_ADMIN,
    canMutateUserStatus:
      normalized === UserRole.SUPER_ADMIN || normalized === UserRole.OPERATIONS_ADMIN,
    canCreateUsers: normalized === UserRole.SUPER_ADMIN,
    canViewAuditLogs:
      normalized === UserRole.SUPER_ADMIN ||
      normalized === UserRole.OPERATIONS_ADMIN ||
      normalized === UserRole.CLINICAL_ADMIN,
    canVerifyMarketplacePartners:
      normalized === UserRole.SUPER_ADMIN ||
      normalized === UserRole.OPERATIONS_ADMIN ||
      normalized === UserRole.CLINICAL_ADMIN,
    canManageMarketplaceFinance:
      normalized === UserRole.SUPER_ADMIN || normalized === UserRole.FINANCE_ADMIN,
    canReviewClinicalSops:
      normalized === UserRole.SUPER_ADMIN || normalized === UserRole.CLINICAL_ADMIN,
    canViewClinicalDetails: !isFinanceOnly,
  };
}

/**
 * Encodes arbitrary user/server strings so HTML metacharacters cannot execute as markup or script.
 */
export function escapeHtmlText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Extracts the `nityaayu_csrf` cookie value from a browser `document.cookie` string.
 * Never reads or touches HttpOnly session tokens or Web Storage (localStorage/sessionStorage).
 */
export function extractCsrfTokenFromCookieString(cookieString: string | undefined): string | null {
  if (!cookieString || typeof cookieString !== 'string') {
    return null;
  }
  const parts = cookieString.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    if (name === 'nityaayu_csrf') {
      const rawVal = part.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawVal) || null;
      } catch {
        return rawVal || null;
      }
    }
  }
  return null;
}

export interface PaginationViewState {
  limit: number;
  offset: number;
  total: number;
  currentPage: number;
  totalPages: number;
  hasPrevious: boolean;
  hasNext: boolean;
  previousOffset: number;
  nextOffset: number;
}
export const PaginationViewState = {};

export function computePaginationState(
  limit: number,
  offset: number,
  total: number,
  maxLimit = 50
): PaginationViewState {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit || 20)), maxLimit);
  const safeOffset = Math.max(0, Math.floor(offset || 0));
  const safeTotal = Math.max(0, Math.floor(total || 0));
  const currentPage = Math.floor(safeOffset / safeLimit) + 1;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const hasPrevious = safeOffset > 0;
  const hasNext = safeOffset + safeLimit < safeTotal;

  return {
    limit: safeLimit,
    offset: safeOffset,
    total: safeTotal,
    currentPage,
    totalPages,
    hasPrevious,
    hasNext,
    previousOffset: hasPrevious ? Math.max(0, safeOffset - safeLimit) : 0,
    nextOffset: hasNext ? safeOffset + safeLimit : safeOffset,
  };
}

export function validateBookingFilterInput(filters: {
  serviceDate?: string;
  pincode?: string;
}): { valid: boolean; error?: string } {
  if (filters.serviceDate && filters.serviceDate.trim() !== '') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(filters.serviceDate.trim())) {
      return {
        valid: false,
        error: 'Service date filter must be in YYYY-MM-DD format.',
      };
    }
  }
  if (filters.pincode && filters.pincode.trim() !== '') {
    if (!/^[1-9][0-9]{5}$/.test(filters.pincode.trim())) {
      return {
        valid: false,
        error: 'Pincode filter must be a 6-digit Indian pincode.',
      };
    }
  }
  return { valid: true };
}

export function validateStatusReasonInput(reason: string): { valid: boolean; error?: string } {
  const trimmed = (reason || '').trim();
  if (trimmed.length < 3) {
    return {
      valid: false,
      error: 'Please enter a reason of at least 3 characters for the account status change.',
    };
  }
  if (trimmed.length > 300) {
    return {
      valid: false,
      error: 'Reason must not exceed 300 characters.',
    };
  }
  return { valid: true };
}

export function mapHttpStatusToViewStatus(httpStatus: number, errorCode?: string): AdminViewStatus {
  if (httpStatus === 0) {
    return 'OFFLINE';
  }
  if (
    httpStatus === 401 ||
    errorCode === 'UNAUTHORIZED' ||
    errorCode === 'TOKEN_EXPIRED' ||
    errorCode === 'INVALID_TOKEN'
  ) {
    return 'UNAUTHORIZED';
  }
  if (httpStatus === 403 || errorCode === 'INSUFFICIENT_PERMISSIONS') {
    return 'FORBIDDEN';
  }
  if (httpStatus === 409 || errorCode === 'CONFLICT') {
    return 'CONFLICT';
  }
  if (httpStatus === 422 || httpStatus === 400 || errorCode === 'VALIDATION_ERROR') {
    return 'VALIDATION_ERROR';
  }
  return 'SERVER_ERROR';
}
