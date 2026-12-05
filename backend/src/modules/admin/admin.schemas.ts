import { z } from 'zod';
import {
  AuditAction,
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
} from '@prisma/client';
import { UserRole } from '../../common/types/roles.enum.js';
import { parseBoundedPagination, type PaginationParams } from '../../common/types/common.types.js';
import { AppError } from '../../common/errors/app-error.js';

const indianMobileSchema = z
  .string()
  .trim()
  .regex(/^[6-9][0-9]{9}$/, 'Invalid Indian mobile number (must be 10 digits starting with 6-9)');

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .refine(
    (val) => /[A-Za-z]/.test(val) && /[0-9]/.test(val),
    'Password must contain at least one letter and one number'
  );

export const bootstrapSuperAdminSchema = z
  .object({
    mobile: indianMobileSchema,
    password: strongPasswordSchema,
    fullName: z.string().trim().min(2, 'fullName is required').max(100),
  })
  .strict();

// Explicit allowlist: SUPER_ADMIN can provision operational, clinical, provider and patient
// accounts, but can never create another SUPER_ADMIN through the generic managed-user endpoint.
// New enum roles remain blocked here until their onboarding and authorization flow is reviewed.
export const MANAGED_USER_ROLES: readonly UserRole[] = [
  UserRole.PATIENT,
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
  UserRole.DOCTOR,
  UserRole.PHYSIOTHERAPIST,
  UserRole.PHLEBOTOMIST,
  UserRole.LAB,
  UserRole.PHARMACY,
  UserRole.DELIVERY,
  UserRole.HOSPITAL,
  UserRole.FINANCE_ADMIN,
  UserRole.OPERATIONS_ADMIN,
  UserRole.SUPPORT_ADMIN,
  UserRole.CLINICAL_ADMIN,
];

export const createManagedUserSchema = z
  .object({
    mobile: indianMobileSchema,
    password: strongPasswordSchema,
    fullName: z.string().trim().min(2, 'fullName is required').max(100),
    role: z
      .nativeEnum(UserRole)
      .refine((role) => MANAGED_USER_ROLES.includes(role), {
        message: 'This role cannot be provisioned through the generic managed-user endpoint',
      }),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    isActive: z.boolean({
      required_error: 'isActive boolean is required',
      invalid_type_error: 'isActive must be a boolean',
    }),
    reason: z
      .string()
      .trim()
      .min(3, 'Status change reason must be at least 3 characters')
      .max(300, 'Status change reason must not exceed 300 characters'),
  })
  .strict();

export const adminResetUserPasswordSchema = z
  .object({
    newPassword: strongPasswordSchema,
    reason: z
      .string()
      .trim()
      .min(5, 'Password reset reason must be at least 5 characters')
      .max(300, 'Password reset reason must not exceed 300 characters'),
  })
  .strict();

export const recoverSuperAdminSchema = z
  .object({
    mobile: indianMobileSchema,
    newPassword: strongPasswordSchema,
    reason: z
      .string()
      .trim()
      .min(5, 'Recovery reason must be at least 5 characters')
      .max(300, 'Recovery reason must not exceed 300 characters'),
  })
  .strict();

export interface AdminBookingQueueFilters extends PaginationParams {
  status?: HomeCareBookingStatus;
  serviceType?: HomeCareServiceType;
  shiftType?: HomeCareShiftType;
  serviceDate?: string;
  pincode?: string;
}
export const AdminBookingQueueFilters = {};

export function validateAdminBookingQueueQuery(
  query: Record<string, unknown>
): AdminBookingQueueFilters {
  const { limit, offset } = parseBoundedPagination(query, 20, 50);
  const filters: AdminBookingQueueFilters = { limit, offset };

  if (query.status !== undefined && query.status !== '') {
    const rawStatus = String(query.status).trim();
    if (!Object.values(HomeCareBookingStatus).includes(rawStatus as HomeCareBookingStatus)) {
      throw AppError.validation(`Invalid booking status filter: ${rawStatus}`);
    }
    filters.status = rawStatus as HomeCareBookingStatus;
  }

  if (query.serviceType !== undefined && query.serviceType !== '') {
    const rawService = String(query.serviceType).trim();
    if (!Object.values(HomeCareServiceType).includes(rawService as HomeCareServiceType)) {
      throw AppError.validation(`Invalid serviceType filter: ${rawService}`);
    }
    filters.serviceType = rawService as HomeCareServiceType;
  }

  if (query.shiftType !== undefined && query.shiftType !== '') {
    const rawShift = String(query.shiftType).trim();
    if (!Object.values(HomeCareShiftType).includes(rawShift as HomeCareShiftType)) {
      throw AppError.validation(`Invalid shiftType filter: ${rawShift}`);
    }
    filters.shiftType = rawShift as HomeCareShiftType;
  }

  if (query.serviceDate !== undefined && query.serviceDate !== '') {
    const rawDate = String(query.serviceDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      throw AppError.validation('Invalid serviceDate filter (must be YYYY-MM-DD)');
    }
    filters.serviceDate = rawDate;
  }

  if (query.pincode !== undefined && query.pincode !== '') {
    const rawPin = String(query.pincode).trim();
    if (!/^[1-9][0-9]{5}$/.test(rawPin)) {
      throw AppError.validation('Invalid pincode filter (must be a 6-digit Indian pincode)');
    }
    filters.pincode = rawPin;
  }

  return filters;
}

export interface AdminUserListFilters extends PaginationParams {
  role?: UserRole;
  isActive?: boolean;
}
export const AdminUserListFilters = {};

export function validateAdminUserListQuery(query: Record<string, unknown>): AdminUserListFilters {
  const { limit, offset } = parseBoundedPagination(query, 20, 50);
  const filters: AdminUserListFilters = { limit, offset };

  if (query.role !== undefined && query.role !== '') {
    const rawRole = String(query.role).trim();
    if (!Object.values(UserRole).includes(rawRole as UserRole)) {
      throw AppError.validation(`Invalid user role filter: ${rawRole}`);
    }
    filters.role = rawRole as UserRole;
  }

  if (query.isActive !== undefined && query.isActive !== '') {
    const rawActive = String(query.isActive).trim().toLowerCase();
    if (rawActive !== 'true' && rawActive !== 'false') {
      throw AppError.validation('Invalid isActive filter (must be true or false)');
    }
    filters.isActive = rawActive === 'true';
  }

  return filters;
}

export interface AdminAuditLogFilters extends PaginationParams {
  actorId?: string;
  action?: AuditAction;
  resourceType?: string;
  resourceId?: string;
}
export const AdminAuditLogFilters = {};

export function validateAdminAuditLogQuery(query: Record<string, unknown>): AdminAuditLogFilters {
  const { limit, offset } = parseBoundedPagination(query, 20, 100);
  const filters: AdminAuditLogFilters = { limit, offset };

  if (query.actorId !== undefined && query.actorId !== '') {
    filters.actorId = String(query.actorId).trim();
  }

  if (query.action !== undefined && query.action !== '') {
    const rawAction = String(query.action).trim();
    if (!Object.values(AuditAction).includes(rawAction as AuditAction)) {
      throw AppError.validation(`Invalid audit action filter: ${rawAction}`);
    }
    filters.action = rawAction as AuditAction;
  }

  if (query.resourceType !== undefined && query.resourceType !== '') {
    filters.resourceType = String(query.resourceType).trim();
  }

  if (query.resourceId !== undefined && query.resourceId !== '') {
    filters.resourceId = String(query.resourceId).trim();
  }

  return filters;
}
