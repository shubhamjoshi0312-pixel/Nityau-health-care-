import crypto from 'crypto';
import { z } from 'zod';
import type { AuditAction } from '@prisma/client';
import {
  isPrismaSerializationError,
  isPrismaUniqueConstraintError,
  prisma,
  runSerializableTransaction,
  type UserEntity,
} from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { cryptoUtil, hashDeterministicSha256, maskLicenseNumber } from '../../common/utils/crypto.util.js';
import { googleDriveStorageProvider } from '../medical-records/google-drive-storage.provider.js';
import { decodeAndVerifyMedicalFileBytes, sanitizeMedicalFileName } from '../medical-records/medical-records.schemas.js';
import { generatePatientId } from '../../common/utils/patient-id.util.js';
import { auditService } from '../../common/services/audit.service.js';
import { HomeCareService } from '../home-care/home-care.service.js';
import type { HomeCareBookingResponse } from '../home-care/home-care.types.js';
import type { SanitizedUserResponse } from '../auth/auth.service.js';
import {
  adminResetUserPasswordSchema,
  bootstrapSuperAdminSchema,
  createManagedUserSchema,
  recoverSuperAdminSchema,
  updateUserStatusSchema,
  validateAdminAuditLogQuery,
  validateAdminBookingQueueQuery,
  validateAdminUserListQuery,
} from './admin.schemas.js';

const RESTRICTED_ADMIN_ROLES = new Set<UserRole>([
  UserRole.SUPER_ADMIN,
  UserRole.OPERATIONS_ADMIN,
  UserRole.FINANCE_ADMIN,
  UserRole.CLINICAL_ADMIN,
  UserRole.SUPPORT_ADMIN,
]);

const FORBIDDEN_DETAIL_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'passwordhash',
  'passwordsalt',
  'token',
  'accesstoken',
  'refreshtoken',
  'otp',
  'testotp',
  'pendingstartotp',
  'pendingendotp',
  'startotphash',
  'endotphash',
  'secret',
  'bootstraptoken',
  'accountnumber',
  'ifsccode',
  'upiid',
  'accountdetailsencrypted',
  'accountdestination',
  'registrationnumber',
  'registrationnumberencrypted',
  'clinicaddress',
  'clinicaddressencrypted',
  'patientaddress',
  'patientaddressencrypted',
  'clinicalnotes',
  'clinicalnotesencrypted',
  'completionotp',
  'completionotpciphertext',
  'completionotphmac',
  'collectionotp',
  'collectionotpciphertext',
  'collectionotphmac',
  'documentnumber',
  'documentnumberencrypted',
  'reportsummary',
  'reportsummaryencrypted',
  'reportcontent',
  'reportcontentencrypted',
  'reportbase64',
  'reportpayloadencrypted',
  'webhooksignature',
]);

function sanitizeUser(user: UserEntity): SanitizedUserResponse {
  return {
    id: user.id,
    mobile: user.mobile,
    role: user.role as UserRole,
    fullName: user.fullName,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function sanitizeAuditDetailsObject(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_DETAIL_KEYS.has(k.toLowerCase())) {
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = sanitizeAuditDetailsObject(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function isConstantTimeMatch(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB) && provided.length === expected.length;
}

export interface AdminBookingQueueItem extends HomeCareBookingResponse {
  patientSummary: {
    userId: string;
    fullName: string | null;
    mobile: string | null;
  };
  assignments: Array<{
    id: string;
    staffUserId: string;
    availabilityId: string;
    assignedByUserId: string | null;
    status: string;
    acceptedAt: string | null;
    rejectedAt: string | null;
    createdAt: string;
  }>;
}
export const AdminBookingQueueItem = {};

export interface SanitizedAuditLogItem {
  id: string;
  actorId: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  ipAddress: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}
export const SanitizedAuditLogItem = {};

export class AdminService {
  /**
   * Fail-closed, single-use bootstrap for the initial SUPER_ADMIN account.
   *
   * Security Invariants:
   * 1. Disabled (503) unless ADMIN_BOOTSTRAP_TOKEN is explicitly configured (>= 32 chars, non-placeholder).
   * 2. Requires constant-time matching X-Admin-Bootstrap-Token header (403 on mismatch).
   * 3. Permanently locked (409 CONFLICT) once at least 1 SUPER_ADMIN account exists in the database.
   * 4. Never returns or logs plaintext passwords, password hashes, or bootstrap tokens.
   */
  async bootstrapInitialSuperAdmin(
    rawInput: unknown,
    providedBootstrapToken: string | undefined,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<SanitizedUserResponse> {
    const configuredToken = (process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim();
    const lowerConfigured = configuredToken.toLowerCase();
    if (
      configuredToken.length < 32 ||
      lowerConfigured.includes('placeholder') ||
      lowerConfigured.includes('changeme')
    ) {
      throw AppError.serviceUnavailable(
        'Admin bootstrap is disabled: ADMIN_BOOTSTRAP_TOKEN is not configured',
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    if (
      !providedBootstrapToken ||
      !isConstantTimeMatch(providedBootstrapToken.trim(), configuredToken)
    ) {
      await auditService.record({
        actorId: 'anonymous',
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'AdminBootstrap',
        resourceId: 'initial_super_admin',
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'INVALID_ADMIN_BOOTSTRAP_TOKEN' },
      });
      throw AppError.forbidden(
        'Invalid or missing admin bootstrap token',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const parsed = bootstrapSuperAdminSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid admin bootstrap payload', parsed.error.issues);
    }
    const input = parsed.data;

    const existingSuperAdminCount = await prisma.user.count({
      where: { role: UserRole.SUPER_ADMIN },
    });
    if (existingSuperAdminCount > 0) {
      throw AppError.conflict(
        'Initial SUPER_ADMIN has already been bootstrapped; use an authenticated SUPER_ADMIN account',
        ErrorCodes.CONFLICT
      );
    }

    const existingMobile = await prisma.user.findUnique({
      where: { mobile: input.mobile },
    });
    if (existingMobile) {
      throw AppError.conflict(
        'An account with this mobile number is already registered',
        ErrorCodes.CONFLICT
      );
    }

    const { hash, salt } = await cryptoUtil.hashPassword(input.password);

    try {
      const createdAdmin = await runSerializableTransaction(async (tx) => {
        const recheckSuperAdmins = await tx.user.count({
          where: { role: UserRole.SUPER_ADMIN },
        });
        if (recheckSuperAdmins > 0) {
          throw AppError.conflict(
            'Initial SUPER_ADMIN has already been bootstrapped; use an authenticated SUPER_ADMIN account',
            ErrorCodes.CONFLICT
          );
        }

        const existingMobileInTx = await tx.user.findUnique({
          where: { mobile: input.mobile },
        });
        if (existingMobileInTx) {
          throw AppError.conflict(
            'An account with this mobile number is already registered',
            ErrorCodes.CONFLICT
          );
        }

        const adminUser = await tx.user.create({
          data: {
            mobile: input.mobile,
            passwordHash: hash,
            passwordSalt: salt,
            role: UserRole.SUPER_ADMIN,
            fullName: input.fullName,
            isActive: true,
          },
        });

        await auditService.record(
          {
            actorId: adminUser.id,
            action: 'USER_REGISTERED',
            resourceType: 'User',
            resourceId: adminUser.id,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: {
              bootstrap: true,
              role: UserRole.SUPER_ADMIN,
            },
          },
          tx
        );

        return adminUser;
      });

      return sanitizeUser(createdAdmin);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'Initial SUPER_ADMIN bootstrap conflict: an account or SUPER_ADMIN already exists',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  /**
   * Allows an authenticated SUPER_ADMIN to provision administrative or clinical staff accounts.
   */
  async createManagedUser(
    actor: { id: string; role: UserRole },
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<SanitizedUserResponse> {
    if (actor.role !== UserRole.SUPER_ADMIN) {
      await auditService.record({
        actorId: actor.id,
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'User',
        resourceId: 'create_managed_user',
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { actorRole: actor.role, reason: 'SUPER_ADMIN_REQUIRED_FOR_USER_PROVISIONING' },
      });
      throw AppError.forbidden(
        'Only SUPER_ADMIN can provision administrative or staff accounts',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const parsed = createManagedUserSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid user provisioning payload', parsed.error.issues);
    }
    const input = parsed.data;

    const existing = await prisma.user.findUnique({
      where: { mobile: input.mobile },
    });
    if (existing) {
      throw AppError.conflict(
        'An account with this mobile number is already registered',
        ErrorCodes.CONFLICT
      );
    }

    const { hash, salt } = await cryptoUtil.hashPassword(input.password);
    const nameParts = input.fullName.trim().split(/\s+/);
    const firstName = nameParts[0] || input.fullName.trim();
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : null;

    try {
      const createdUser = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            mobile: input.mobile,
            passwordHash: hash,
            passwordSalt: salt,
            role: input.role,
            fullName: input.fullName,
            isActive: true,
          },
        });

        if (input.role === UserRole.PATIENT) {
          const patientId = generatePatientId();
          await tx.patient.create({
            data: {
              userId: user.id,
              patientId,
              firstName,
              lastName,
              fullName: input.fullName,
            },
          });
        }

        await auditService.record(
          {
            actorId: actor.id,
            action: 'USER_REGISTERED',
            resourceType: 'User',
            resourceId: user.id,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: {
              provisionedByAdminId: actor.id,
              targetRole: input.role,
            },
          },
          tx
        );

        return user;
      });

      return sanitizeUser(createdUser);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw AppError.conflict(
          'An account with this mobile number is already registered',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  /**
   * Lists users with bounded pagination and optional role/isActive filters.
   * Never exposes passwordHash or passwordSalt.
   */
  async listUsers(query: Record<string, unknown> = {}): Promise<{
    items: SanitizedUserResponse[];
    pagination: { limit: number; offset: number; total: number };
  }> {
    const filters = validateAdminUserListQuery(query);
    const whereClause = {
      ...(filters.role !== undefined ? { role: filters.role } : {}),
      ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: filters.limit,
        skip: filters.offset,
      }),
      prisma.user.count({
        where: whereClause,
      }),
    ]);

    return {
      items: users.map(sanitizeUser),
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
        total,
      },
    };
  }

  /**
   * Activates or deactivates a user account with privilege-escalation and self-lockout guards.
   */
  async updateUserStatus(
    actor: { id: string; role: UserRole },
    targetUserId: string,
    rawBody: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<SanitizedUserResponse> {
    const parsed = updateUserStatusSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid user status update payload', parsed.error.issues);
    }
    const input = parsed.data;

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
    });
    if (!targetUser) {
      throw AppError.notFound('Target user account not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // 1. Prevent self-deactivation lockout
    if (actor.id === targetUser.id && !input.isActive) {
      throw AppError.conflict(
        'Administrators cannot deactivate their own active session account',
        ErrorCodes.CONFLICT
      );
    }

    // 2. Prevent non-SUPER_ADMIN from mutating SUPER_ADMIN or peer administrative accounts
    const targetRole = targetUser.role as UserRole;
    if (actor.role !== UserRole.SUPER_ADMIN && RESTRICTED_ADMIN_ROLES.has(targetRole)) {
      await auditService.record({
        actorId: actor.id,
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'User',
        resourceId: targetUser.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          actorRole: actor.role,
          targetRole,
          reason: 'NON_SUPER_ADMIN_CANNOT_MUTATE_ADMIN_STATUS',
        },
      });
      throw AppError.forbidden(
        `Role ${actor.role} cannot modify status of administrative role ${targetRole}`,
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    try {
      const updatedUser = await runSerializableTransaction(async (tx) => {
        // Re-verify actor is still active inside the serializable transaction
        // (prevents a concurrently deactivated SUPER_ADMIN from deactivating the remaining active SUPER_ADMIN)
        const currentActor = await tx.user.findUnique({
          where: { id: actor.id },
        });
        if (!currentActor || !currentActor.isActive) {
          throw AppError.conflict(
            'Administrator account is no longer active and cannot modify user status',
            ErrorCodes.CONFLICT
          );
        }

        const currentTarget = await tx.user.findUnique({
          where: { id: targetUser.id },
        });
        if (!currentTarget) {
          throw AppError.notFound('Target user account not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        const currentTargetRole = currentTarget.role as UserRole;

        // 3. Prevent deactivating the last active SUPER_ADMIN inside serializable transaction
        if (currentTargetRole === UserRole.SUPER_ADMIN && !input.isActive && currentTarget.isActive) {
          const activeSuperAdmins = await tx.user.count({
            where: { role: UserRole.SUPER_ADMIN, isActive: true },
          });
          if (activeSuperAdmins <= 1) {
            throw AppError.conflict(
              'Cannot deactivate the last active SUPER_ADMIN account',
              ErrorCodes.CONFLICT
            );
          }
        }

        const updated = await tx.user.update({
          where: { id: currentTarget.id },
          data: { isActive: input.isActive },
        });

        if (currentTargetRole === UserRole.SUPER_ADMIN && !input.isActive) {
          const remainingActiveSuperAdmins = await tx.user.count({
            where: { role: UserRole.SUPER_ADMIN, isActive: true },
          });
          if (remainingActiveSuperAdmins < 1) {
            throw AppError.conflict(
              'Cannot deactivate the last active SUPER_ADMIN account',
              ErrorCodes.CONFLICT
            );
          }
        }

        await auditService.record(
          {
            actorId: actor.id,
            action: 'USER_LOGOUT',
            resourceType: 'User',
            resourceId: currentTarget.id,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: {
              operation: 'USER_STATUS_UPDATED',
              previousIsActive: currentTarget.isActive,
              newIsActive: input.isActive,
              targetRole: currentTargetRole,
              reason: input.reason,
            },
          },
          tx
        );

        return updated;
      });

      return sanitizeUser(updatedUser);
    } catch (err) {
      if (isPrismaUniqueConstraintError(err) || isPrismaSerializationError(err)) {
        throw AppError.conflict(
          'User status update conflict due to concurrent administrative modification',
          ErrorCodes.CONFLICT
        );
      }
      throw err;
    }
  }

  /**
   * Lists the global home-care booking queue for operations/clinical admins with bounded pagination
   * and optional status, serviceType, shiftType, serviceDate, and pincode filters.
   */
  async listHomeCareBookingQueue(query: Record<string, unknown> = {}): Promise<{
    items: AdminBookingQueueItem[];
    pagination: { limit: number; offset: number; total: number };
  }> {
    const filters = validateAdminBookingQueueQuery(query);
    const whereClause = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.serviceType ? { serviceType: filters.serviceType } : {}),
      ...(filters.shiftType ? { shiftType: filters.shiftType } : {}),
      ...(filters.serviceDate ? { serviceDate: filters.serviceDate } : {}),
      ...(filters.pincode ? { pincode: filters.pincode } : {}),
    };

    const [bookings, total] = await Promise.all([
      prisma.homeCareBooking.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: filters.limit,
        skip: filters.offset,
      }),
      prisma.homeCareBooking.count({
        where: whereClause,
      }),
    ]);

    const items: AdminBookingQueueItem[] = await Promise.all(
      bookings.map(async (booking) => {
        const [patientUser, assignments] = await Promise.all([
          prisma.user.findUnique({ where: { id: booking.patientUserId } }),
          prisma.homeCareAssignment.findMany({
            where: { bookingId: booking.id },
            orderBy: { createdAt: 'desc' },
          }),
        ]);

        const mapped = HomeCareService.mapEntityToResponse(booking);
        return {
          ...mapped,
          address: {
            line: '[Minimized in queue — inspect booking detail]',
            landmark: null,
            city: mapped.address.city,
            state: mapped.address.state,
            pincode: mapped.address.pincode,
          },
          patientNotes: null,
          careRequirements: null,
          patientSummary: {
            userId: booking.patientUserId,
            fullName: patientUser?.fullName ?? null,
            mobile: patientUser?.mobile ?? null,
          },
          assignments: assignments.map((a) => ({
            id: a.id,
            staffUserId: a.staffUserId,
            availabilityId: a.availabilityId,
            assignedByUserId: a.assignedByUserId,
            status: String(a.status),
            acceptedAt: a.acceptedAt ? a.acceptedAt.toISOString() : null,
            rejectedAt: a.rejectedAt ? a.rejectedAt.toISOString() : null,
            createdAt: a.createdAt.toISOString(),
          })),
        };
      })
    );

    return {
      items,
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
        total,
      },
    };
  }

  /**
   * Returns a single home-care booking with patient and assignment summaries for admin dispatch.
   */
  async getHomeCareBookingForAdmin(bookingId: string): Promise<AdminBookingQueueItem> {
    const booking = await prisma.homeCareBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) {
      throw AppError.notFound('Home-care booking not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const [patientUser, assignments] = await Promise.all([
      prisma.user.findUnique({ where: { id: booking.patientUserId } }),
      prisma.homeCareAssignment.findMany({
        where: { bookingId: booking.id },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      ...HomeCareService.mapEntityToResponse(booking),
      patientSummary: {
        userId: booking.patientUserId,
        fullName: patientUser?.fullName ?? null,
        mobile: patientUser?.mobile ?? null,
      },
      assignments: assignments.map((a) => ({
        id: a.id,
        staffUserId: a.staffUserId,
        availabilityId: a.availabilityId,
        assignedByUserId: a.assignedByUserId,
        status: String(a.status),
        acceptedAt: a.acceptedAt ? a.acceptedAt.toISOString() : null,
        rejectedAt: a.rejectedAt ? a.rejectedAt.toISOString() : null,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Queries structured audit logs with bounded pagination and optional actorId, action,
   * resourceType, and resourceId filters.
   */
  async listAuditLogs(query: Record<string, unknown> = {}): Promise<{
    items: SanitizedAuditLogItem[];
    pagination: { limit: number; offset: number; total: number };
  }> {
    const filters = validateAdminAuditLogQuery(query);
    const whereClause = {
      ...(filters.actorId ? { actorId: filters.actorId } : {}),
      ...(filters.action ? { action: filters.action } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: filters.limit,
        skip: filters.offset,
      }),
      prisma.auditLog.count({
        where: whereClause,
      }),
    ]);

    const items: SanitizedAuditLogItem[] = logs.map((log) => {
      let parsedDetails: Record<string, unknown> | null = null;
      if (log.detailsJson) {
        try {
          parsedDetails = sanitizeAuditDetailsObject(JSON.parse(log.detailsJson));
        } catch {
          parsedDetails = null;
        }
      }

      return {
        id: log.id,
        actorId: log.actorId,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        ipAddress: log.ipAddress,
        userAgent: log.userAgent,
        details: parsedDetails,
        createdAt: log.createdAt.toISOString(),
      };
    });

    return {
      items,
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
        total,
      },
    };
  }

  /**
   * Allows an authenticated active SUPER_ADMIN to reset a user's password with a mandatory audit reason.
   * Never logs or returns plaintext passwords, hashes, or salts.
   */
  async adminResetUserPassword(
    actor: { id: string; role: UserRole },
    targetUserId: string,
    rawBody: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<{ user: SanitizedUserResponse; passwordResetAt: string }> {
    if (actor.role !== UserRole.SUPER_ADMIN) {
      await auditService.record({
        actorId: actor.id,
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'UserPassword',
        resourceId: targetUserId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          actorRole: actor.role,
          reason: 'SUPER_ADMIN_REQUIRED_FOR_ADMIN_PASSWORD_RESET',
        },
      });
      throw AppError.forbidden(
        'Only SUPER_ADMIN can reset user passwords administratively',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const parsed = adminResetUserPasswordSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid administrative password reset payload', parsed.error.issues);
    }
    const input = parsed.data;

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
    });
    if (!targetUser) {
      throw AppError.notFound('Target user account not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const { hash, salt } = await cryptoUtil.hashPassword(input.newPassword);
    const now = new Date();

    const updatedUser = await runSerializableTransaction(async (tx) => {
      const currentActor = await tx.user.findUnique({
        where: { id: actor.id },
      });
      if (!currentActor || !currentActor.isActive || currentActor.role !== UserRole.SUPER_ADMIN) {
        throw AppError.forbidden(
          'Active SUPER_ADMIN account is required to perform administrative password reset',
          ErrorCodes.INSUFFICIENT_PERMISSIONS
        );
      }

      const saved = await tx.user.update({
        where: { id: targetUser.id },
        data: {
          passwordHash: hash,
          passwordSalt: salt,
        },
      });

      await auditService.record(
        {
          actorId: actor.id,
          action: 'USER_LOGOUT',
          resourceType: 'UserPassword',
          resourceId: saved.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            operation: 'ADMIN_USER_PASSWORD_RESET',
            resetBySuperAdminId: actor.id,
            targetRole: saved.role,
            reason: input.reason,
          },
        },
        tx
      );

      return saved;
    });

    return {
      user: sanitizeUser(updatedUser),
      passwordResetAt: now.toISOString(),
    };
  }

  /**
   * Fail-closed emergency SUPER_ADMIN password recovery protected by constant-time X-Admin-Bootstrap-Token verification.
   *
   * Security Invariants:
   * 1. Disabled (503) unless ADMIN_BOOTSTRAP_TOKEN is explicitly configured (>= 32 chars, non-placeholder).
   * 2. Requires constant-time matching X-Admin-Bootstrap-Token header (403 on mismatch).
   * 3. Strictly restricted to existing accounts with role === UserRole.SUPER_ADMIN (403 if target is not SUPER_ADMIN).
   * 4. Reactivates the SUPER_ADMIN account if deactivated and rotates passwordHash + passwordSalt.
   */
  async recoverSuperAdminPassword(
    rawInput: unknown,
    providedBootstrapToken: string | undefined,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<{ user: SanitizedUserResponse; recoveredAt: string }> {
    const configuredToken = (process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim();
    const lowerConfigured = configuredToken.toLowerCase();
    if (
      configuredToken.length < 32 ||
      lowerConfigured.includes('placeholder') ||
      lowerConfigured.includes('changeme')
    ) {
      throw AppError.serviceUnavailable(
        'Super Admin recovery is disabled: ADMIN_BOOTSTRAP_TOKEN is not configured',
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }

    if (
      !providedBootstrapToken ||
      !isConstantTimeMatch(providedBootstrapToken.trim(), configuredToken)
    ) {
      await auditService.record({
        actorId: 'anonymous',
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'SuperAdminRecovery',
        resourceId: 'recover_super_admin',
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'INVALID_ADMIN_BOOTSTRAP_TOKEN_FOR_RECOVERY' },
      });
      throw AppError.forbidden(
        'Invalid or missing admin bootstrap token for SUPER_ADMIN recovery',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const parsed = recoverSuperAdminSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ');
      throw AppError.validation(msg || 'Invalid SUPER_ADMIN recovery payload', parsed.error.issues);
    }
    const input = parsed.data;

    const existingUser = await prisma.user.findUnique({
      where: { mobile: input.mobile },
    });
    if (!existingUser) {
      throw AppError.notFound(
        'No SUPER_ADMIN account found for the provided mobile number',
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    if ((existingUser.role as UserRole) !== UserRole.SUPER_ADMIN) {
      await auditService.record({
        actorId: existingUser.id,
        action: 'UNAUTHORIZED_ACCESS_BLOCKED',
        resourceType: 'SuperAdminRecovery',
        resourceId: existingUser.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          targetRole: existingUser.role,
          reason: 'BOOTSTRAP_RECOVERY_RESTRICTED_TO_SUPER_ADMIN_ONLY',
        },
      });
      throw AppError.forbidden(
        'Emergency bootstrap-token recovery is strictly restricted to SUPER_ADMIN accounts',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const { hash, salt } = await cryptoUtil.hashPassword(input.newPassword);
    const now = new Date();

    const updatedSuperAdmin = await runSerializableTransaction(async (tx) => {
      const saved = await tx.user.update({
        where: { id: existingUser.id },
        data: {
          passwordHash: hash,
          passwordSalt: salt,
          isActive: true,
        },
      });

      await auditService.record(
        {
          actorId: saved.id,
          action: 'USER_LOGOUT',
          resourceType: 'SuperAdminRecovery',
          resourceId: saved.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            operation: 'SUPER_ADMIN_EMERGENCY_PASSWORD_RECOVERED',
            role: UserRole.SUPER_ADMIN,
            reason: input.reason,
          },
        },
        tx
      );

      return saved;
    });

    return {
      user: sanitizeUser(updatedSuperAdmin),
      recoveredAt: now.toISOString(),
    };
  }

  private assertAdminActor(
    actor: { id: string; role: UserRole },
    allowedRoles: UserRole[]
  ): void {
    if (!actor || !actor.id || !allowedRoles.includes(actor.role)) {
      throw AppError.forbidden(
        'Insufficient administrative permissions',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
  }

  /**
   * Lists real, role-filtered pending admin notifications derived from live database entities
   * with persistent read/unread state backed by AuditLog receipts (zero duplicates on repeated logins).
   */
  async listAdminLoginNotifications(
    actor: { id: string; role: UserRole },
    query?: Record<string, unknown>
  ): Promise<{
    unreadCount: number;
    totalCount: number;
    generatedAt: string;
    items: Array<{
      id: string;
      category:
        | 'PARTNER_KYC_VERIFICATION'
        | 'SERVICE_APPROVAL'
        | 'LAB_CATALOG_APPROVAL'
        | 'BOOKING_INTERVENTION'
        | 'DISPUTE_COMPLAINT'
        | 'PAYMENT_VERIFICATION'
        | 'REFUND_REQUEST'
        | 'PAYOUT_REQUEST'
        | 'FAILED_TRANSACTION'
        | 'SYSTEM_ALERT';
      severity: 'HIGH' | 'MEDIUM' | 'INFO';
      title: string;
      message: string;
      resourceType: string;
      resourceId: string;
      targetScreen: 'overview' | 'bookings' | 'booking-detail' | 'users' | 'audit-logs' | 'marketplace';
      targetSection: string;
      createdAt: string;
      isRead: boolean;
      readAt: string | null;
    }>;
  }> {
    this.assertAdminActor(actor, [
      UserRole.SUPER_ADMIN,
      UserRole.OPERATIONS_ADMIN,
      UserRole.FINANCE_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.SUPPORT_ADMIN,
    ]);

    const canSeePartnerAndServiceApprovals =
      actor.role === UserRole.SUPER_ADMIN ||
      actor.role === UserRole.OPERATIONS_ADMIN ||
      actor.role === UserRole.CLINICAL_ADMIN;

    const canSeeBookingsAndDisputes =
      actor.role === UserRole.SUPER_ADMIN ||
      actor.role === UserRole.OPERATIONS_ADMIN ||
      actor.role === UserRole.CLINICAL_ADMIN ||
      actor.role === UserRole.SUPPORT_ADMIN;

    const canSeeFinance =
      actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.FINANCE_ADMIN;

    const isSuperAdmin = actor.role === UserRole.SUPER_ADMIN;

    // Wave 1: Fetch read receipts and partner/service queues (max 4 concurrent queries)
    const [readReceipts, rawPartners, rawServices, pendingHomeCareBookings] = await Promise.all([
      prisma.auditLog.findMany({
        where: {
          actorId: actor.id,
          resourceType: 'AdminNotificationReadReceipt',
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      canSeePartnerAndServiceApprovals
        ? prisma.partnerProfile.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeePartnerAndServiceApprovals
        ? prisma.partnerServiceCatalog.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeeBookingsAndDisputes
        ? prisma.homeCareBooking.findMany({
            where: { status: 'PENDING_ASSIGNMENT' },
            orderBy: { createdAt: 'desc' },
            take: 50,
          })
        : Promise.resolve([]),
    ]);

    // Wave 2: Fetch marketplace bookings, disputes, payments, and refunds
    const [rawMarketplaceBookings, rawDisputes, rawPayments, rawRefunds] = await Promise.all([
      canSeeBookingsAndDisputes
        ? prisma.marketplaceBooking.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeeBookingsAndDisputes
        ? prisma.serviceDisputeTicket.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeeFinance
        ? prisma.paymentLedgerEntry.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
      canSeeFinance
        ? prisma.refundRequest.findMany({ orderBy: { createdAt: 'desc' } })
        : Promise.resolve([]),
    ]);

    // Wave 3: Fetch payout requests, payout accounts, recoveries, and Google Drive storage status
    const [rawPayoutRequests, rawPayoutAccounts, rawRecoveries, rawDriveConfigs] =
      await Promise.all([
        canSeeFinance
          ? prisma.partnerPayoutRequest.findMany({ orderBy: { createdAt: 'desc' } })
          : Promise.resolve([]),
        canSeeFinance
          ? prisma.partnerPayoutAccount.findMany({ orderBy: { createdAt: 'desc' } })
          : Promise.resolve([]),
        canSeeFinance
          ? prisma.partnerRecoveryLedger.findMany({ orderBy: { createdAt: 'desc' } })
          : Promise.resolve([]),
        isSuperAdmin
          ? prisma.googleDriveStorageConfig.findMany({ orderBy: { updatedAt: 'desc' } })
          : Promise.resolve([]),
      ]);

    const readAtByNotifId = new Map<string, string>();
    for (const receipt of readReceipts) {
      if (!readAtByNotifId.has(receipt.resourceId)) {
        readAtByNotifId.set(receipt.resourceId, receipt.createdAt.toISOString());
      }
    }

    const items: Array<{
      id: string;
      category:
        | 'PARTNER_KYC_VERIFICATION'
        | 'SERVICE_APPROVAL'
        | 'LAB_CATALOG_APPROVAL'
        | 'BOOKING_INTERVENTION'
        | 'DISPUTE_COMPLAINT'
        | 'PAYMENT_VERIFICATION'
        | 'REFUND_REQUEST'
        | 'PAYOUT_REQUEST'
        | 'FAILED_TRANSACTION'
        | 'SYSTEM_ALERT';
      severity: 'HIGH' | 'MEDIUM' | 'INFO';
      title: string;
      message: string;
      resourceType: string;
      resourceId: string;
      targetScreen: 'overview' | 'bookings' | 'booking-detail' | 'users' | 'audit-logs' | 'marketplace';
      targetSection: string;
      createdAt: string;
      isRead: boolean;
      readAt: string | null;
    }> = [];

    const pushNotif = (notif: Omit<(typeof items)[number], 'isRead' | 'readAt'>) => {
      const readAt = readAtByNotifId.get(notif.id) ?? null;
      items.push({
        ...notif,
        isRead: readAt !== null,
        readAt,
      });
    };

    // 1. Partner Registrations & KYC Verification Pending
    for (const p of rawPartners) {
      if (
        p.verificationStatus === 'PENDING_ADMIN_REVIEW' ||
        p.verificationStatus === 'DRAFT'
      ) {
        pushNotif({
          id: `notif_partner_kyc_${p.id}`,
          category: 'PARTNER_KYC_VERIFICATION',
          severity: 'HIGH',
          title: `Partner KYC Verification Pending: ${p.displayName}`,
          message: `${p.partnerCategory} partner in ${p.serviceCity} (${p.servicePincode}) is awaiting Owner KYC review (${p.verificationStatus}).`,
          resourceType: 'PartnerProfile',
          resourceId: String(p.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-partners-table',
          createdAt: (p.updatedAt instanceof Date ? p.updatedAt : new Date(p.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 2. Service & Lab Test Catalogue Approvals Pending
    for (const s of rawServices) {
      if (s.approvalStatus === 'PENDING_APPROVAL') {
        const code = String(s.serviceCode || '');
        const isLabTest = code.startsWith('LAB-');
        const priceInr = ((Number(s.basePricePaise) || 0) / 100).toFixed(2);
        pushNotif({
          id: isLabTest ? `notif_lab_catalog_${s.id}` : `notif_service_approval_${s.id}`,
          category: isLabTest ? 'LAB_CATALOG_APPROVAL' : 'SERVICE_APPROVAL',
          severity: 'MEDIUM',
          title: isLabTest
            ? `Lab Test Catalogue Approval: ${s.title || code}`
            : `Partner Service Approval: ${s.title || code}`,
          message: `Code ${code} submitted at ₹${priceInr} (${s.deliveryMode}) is awaiting clinical/admin approval.`,
          resourceType: 'PartnerServiceCatalog',
          resourceId: String(s.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-services-table',
          createdAt: (s.updatedAt instanceof Date ? s.updatedAt : new Date(s.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 3. Bookings Requiring Admin Intervention (Home-Care Dispatch & Unresponsive Marketplace Bookings)
    for (const b of pendingHomeCareBookings) {
      pushNotif({
        id: `notif_hc_booking_${b.id}`,
        category: 'BOOKING_INTERVENTION',
        severity: 'HIGH',
        title: `Home-Care Staff Dispatch Required: ${b.bookingReference}`,
        message: `${b.serviceType} (${b.shiftType}) on ${b.serviceDate} in ${b.city} (${b.pincode}) requires staff assignment.`,
        resourceType: 'HomeCareBooking',
        resourceId: String(b.id),
        targetScreen: 'bookings',
        targetSection: 'bookings-list-container',
        createdAt: b.createdAt.toISOString(),
      });
    }

    for (const mb of rawMarketplaceBookings) {
      if (
        mb.bookingStatus === 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION' ||
        mb.continuityHandoverRequired === true
      ) {
        pushNotif({
          id: `notif_mp_booking_${mb.id}_${mb.bookingStatus}`,
          category: 'BOOKING_INTERVENTION',
          severity: mb.continuityHandoverRequired ? 'HIGH' : 'MEDIUM',
          title: mb.continuityHandoverRequired
            ? `Clinical Handover Required: ${mb.bookingReference}`
            : `Booking Awaiting Completion Confirmation: ${mb.bookingReference}`,
          message: mb.continuityHandoverRequired
            ? `Active booking ${mb.bookingReference} requires continuity-of-care handover review.`
            : `Booking ${mb.bookingReference} is in ${mb.bookingStatus} and may require admin review.`,
          resourceType: 'MarketplaceBooking',
          resourceId: String(mb.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-unresponsive-table',
          createdAt: (mb.updatedAt instanceof Date ? mb.updatedAt : new Date(mb.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 4. Complaints & Disputes
    for (const d of rawDisputes) {
      if (d.status === 'OPEN' || d.status === 'UNDER_REVIEW') {
        pushNotif({
          id: `notif_dispute_${d.id}`,
          category: 'DISPUTE_COMPLAINT',
          severity: 'HIGH',
          title: `Open Service Dispute (${d.category})`,
          message: `Dispute ticket ${d.id} for booking ${d.bookingId} is ${d.status} and requires resolution.`,
          resourceType: 'ServiceDisputeTicket',
          resourceId: String(d.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-disputes-table',
          createdAt: (d.createdAt instanceof Date ? d.createdAt : new Date(d.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 5. Payment Verifications & Failed Payment Transactions
    for (const pay of rawPayments) {
      const amountInr = ((Number(pay.amountPaise) || 0) / 100).toFixed(2);
      if (pay.verificationStatus === 'PENDING_ADMIN_VERIFICATION') {
        pushNotif({
          id: `notif_payment_verify_${pay.id}`,
          category: 'PAYMENT_VERIFICATION',
          severity: 'HIGH',
          title: `Payment Verification Pending (₹${amountInr})`,
          message: `Booking payment ${pay.id} (${pay.paymentChannel}) is awaiting manual UTR/receipt verification.`,
          resourceType: 'PaymentLedgerEntry',
          resourceId: String(pay.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-payments-table',
          createdAt: (pay.createdAt instanceof Date ? pay.createdAt : new Date(pay.createdAt || Date.now())).toISOString(),
        });
      } else if (pay.verificationStatus === 'REJECTED_INVALID_UTR') {
        pushNotif({
          id: `notif_payment_failed_${pay.id}`,
          category: 'FAILED_TRANSACTION',
          severity: 'MEDIUM',
          title: `Rejected/Failed Payment Transaction (₹${amountInr})`,
          message: `Payment entry ${pay.id} for booking ${pay.bookingId} was marked REJECTED_INVALID_UTR.`,
          resourceType: 'PaymentLedgerEntry',
          resourceId: String(pay.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-payments-table',
          createdAt: (pay.updatedAt instanceof Date ? pay.updatedAt : new Date(pay.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 6. Refund Requests
    for (const r of rawRefunds) {
      if (r.refundStatus === 'PENDING_APPROVAL') {
        const amountInr = ((Number(r.requestedAmountPaise) || 0) / 100).toFixed(2);
        pushNotif({
          id: `notif_refund_${r.id}`,
          category: 'REFUND_REQUEST',
          severity: 'HIGH',
          title: `Refund Request Pending Approval (₹${amountInr})`,
          message: `Refund request ${r.id} for booking ${r.bookingId} requires finance/admin review.`,
          resourceType: 'RefundRequest',
          resourceId: String(r.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-refunds-table',
          createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 7. Partner Payout Requests, Payout Account Verifications & Failed Payouts
    for (const po of rawPayoutRequests) {
      const amountInr = ((Number(po.netPayoutAmountPaise ?? po.requestedAmountPaise) || 0) / 100).toFixed(2);
      if (po.status === 'REQUESTED' || po.payoutStatus === 'REQUESTED') {
        pushNotif({
          id: `notif_payout_req_${po.id}`,
          category: 'PAYOUT_REQUEST',
          severity: 'HIGH',
          title: `Partner Payout Request Pending (₹${amountInr})`,
          message: `Payout request ${po.id} for partner profile ${po.partnerProfileId} awaits manual UPI transfer and UTR settlement.`,
          resourceType: 'PartnerPayoutRequest',
          resourceId: String(po.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-payouts-table',
          createdAt: (po.createdAt instanceof Date ? po.createdAt : new Date(po.createdAt || Date.now())).toISOString(),
        });
      } else if (po.status === 'FAILED' || po.payoutStatus === 'FAILED') {
        pushNotif({
          id: `notif_payout_failed_${po.id}`,
          category: 'FAILED_TRANSACTION',
          severity: 'HIGH',
          title: `Failed Partner Payout Transaction (₹${amountInr})`,
          message: `Payout request ${po.id} failed (${po.failureReason || 'transfer error'}) and requires finance review.`,
          resourceType: 'PartnerPayoutRequest',
          resourceId: String(po.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-payouts-table',
          createdAt: (po.updatedAt instanceof Date ? po.updatedAt : new Date(po.createdAt || Date.now())).toISOString(),
        });
      }
    }

    for (const pa of rawPayoutAccounts) {
      if (pa.verificationStatus === 'PENDING_VERIFICATION') {
        pushNotif({
          id: `notif_payout_account_${pa.id}`,
          category: 'PAYOUT_REQUEST',
          severity: 'MEDIUM',
          title: `Partner UPI Payout Account Verification: ${pa.beneficiaryName}`,
          message: `Payout account (${pa.accountDestinationMasked || 'UPI VPA'}) awaits verification before payouts can be settled.`,
          resourceType: 'PartnerPayoutAccount',
          resourceId: String(pa.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-payout-accounts-table',
          createdAt: (pa.createdAt instanceof Date ? pa.createdAt : new Date(pa.createdAt || Date.now())).toISOString(),
        });
      }
    }

    for (const rec of rawRecoveries) {
      if (rec.recoveryStatus === 'DISPUTED_BY_PARTNER') {
        const remInr = ((Number(rec.remainingAmountPaise) || 0) / 100).toFixed(2);
        pushNotif({
          id: `notif_recovery_dispute_${rec.id}`,
          category: 'FAILED_TRANSACTION',
          severity: 'HIGH',
          title: `Partner Disputed Recovery Balance (₹${remInr})`,
          message: `Recovery ledger ${rec.id} was disputed by partner ${rec.partnerProfileId} and awaits resolution.`,
          resourceType: 'PartnerRecoveryLedger',
          resourceId: String(rec.id),
          targetScreen: 'marketplace',
          targetSection: 'marketplace-recoveries-table',
          createdAt: (rec.updatedAt instanceof Date ? rec.updatedAt : new Date(rec.createdAt || Date.now())).toISOString(),
        });
      }
    }

    // 8. System Alerts (SUPER_ADMIN Google Drive Private Storage connection status)
    if (isSuperAdmin) {
      const connectedDrive = rawDriveConfigs.find((c) => c.status === 'CONNECTED');
      if (!connectedDrive) {
        pushNotif({
          id: 'notif_system_google_drive_disconnected',
          category: 'SYSTEM_ALERT',
          severity: 'INFO',
          title: 'Google Drive Private Medical Storage Not Connected',
          message: 'Connect Google Drive OAuth in Overview to enable live cloud storage for patient medical records and lab reports.',
          resourceType: 'GoogleDriveStorageConfig',
          resourceId: 'PRIMARY_DRIVE_VAULT',
          targetScreen: 'overview',
          targetSection: 'overview-google-drive-storage-card',
          createdAt: new Date().toISOString(),
        });
      }
    }

    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const unreadOnly = query?.unreadOnly === 'true' || query?.unreadOnly === true;
    const filteredItems = unreadOnly ? items.filter((i) => !i.isRead) : items;
    const unreadCount = items.filter((i) => !i.isRead).length;

    return {
      unreadCount,
      totalCount: items.length,
      generatedAt: new Date().toISOString(),
      items: filteredItems,
    };
  }

  /**
   * Marks a single admin notification as read idempotently and records an AuditLog receipt.
   */
  async markAdminNotificationRead(
    actor: { id: string; role: UserRole },
    notificationId: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<{ notificationId: string; isRead: true; readAt: string }> {
    this.assertAdminActor(actor, [
      UserRole.SUPER_ADMIN,
      UserRole.OPERATIONS_ADMIN,
      UserRole.FINANCE_ADMIN,
      UserRole.CLINICAL_ADMIN,
      UserRole.SUPPORT_ADMIN,
    ]);

    const cleanId = String(notificationId || '').trim();
    if (!cleanId || cleanId.length > 160) {
      throw AppError.validation('Valid notificationId is required');
    }

    const existingReceipts = await prisma.auditLog.findMany({
      where: {
        actorId: actor.id,
        resourceType: 'AdminNotificationReadReceipt',
        resourceId: cleanId,
      },
      take: 1,
    });

    if (existingReceipts.length > 0) {
      return {
        notificationId: cleanId,
        isRead: true,
        readAt: existingReceipts[0].createdAt.toISOString(),
      };
    }

    const now = new Date();
    await auditService.record({
      actorId: actor.id,
      action: 'USER_LOGIN_SUCCESS',
      resourceType: 'AdminNotificationReadReceipt',
      resourceId: cleanId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        operation: 'ADMIN_NOTIFICATION_MARKED_READ',
        notificationId: cleanId,
        markedReadAt: now.toISOString(),
      },
    });

    return {
      notificationId: cleanId,
      isRead: true,
      readAt: now.toISOString(),
    };
  }

  /**
   * Marks all current unread notifications for the authenticated admin as read idempotently.
   */
  async markAllAdminNotificationsRead(
    actor: { id: string; role: UserRole },
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<{ markedReadCount: number; unreadCount: 0; readAt: string }> {
    const current = await this.listAdminLoginNotifications(actor);
    const unreadItems = current.items.filter((item) => !item.isRead);
    const now = new Date();

    for (const item of unreadItems) {
      await auditService.record({
        actorId: actor.id,
        action: 'USER_LOGIN_SUCCESS',
        resourceType: 'AdminNotificationReadReceipt',
        resourceId: item.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          operation: 'ADMIN_NOTIFICATION_MARKED_READ_BATCH',
          notificationId: item.id,
          category: item.category,
          markedReadAt: now.toISOString(),
        },
      });
    }

    return {
      markedReadCount: unreadItems.length,
      unreadCount: 0,
      readAt: now.toISOString(),
    };
  }

  async getOwnNursingStaffProfile(userId: string) {
    const profile = await prisma.nursingStaffProfile.findUnique({ where: { userId } });
    if (!profile) return null;
    return {
      userId: profile.userId,
      gender: profile.gender,
      qualification: profile.qualification,
      qualificationOther: profile.qualificationOther,
      registrationAuthority: profile.registrationAuthority,
      registrationNumberMasked: profile.registrationNumberMasked,
      registrationExpiryDate: profile.registrationExpiryDate?.toISOString() ?? null,
      governmentIdStatus: profile.governmentIdStatus,
      policeVerificationStatus: profile.policeVerificationStatus,
      verificationStatus: profile.verificationStatus,
      reviewedAt: profile.reviewedAt?.toISOString() ?? null,
      rejectionReason: profile.rejectionReason,
      hasGovernmentIdDocument: Boolean(profile.governmentIdReference),
      hasPoliceVerificationDocument: Boolean(profile.policeVerificationReference),
    };
  }

  async submitNursingStaffProfile(
    user: { id: string; role: UserRole },
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    const schema = z.object({
      gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'NOT_SPECIFIED']),
      qualification: z.enum(['ANM', 'GNM', 'BSC_NURSING', 'OTHER']),
      qualificationOther: z.string().trim().max(120).optional().nullable(),
      registrationAuthority: z.string().trim().min(3).max(160),
      registrationNumber: z.string().trim().min(3).max(80),
      registrationExpiryDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
      governmentIdFile: z.object({
        fileName: z.string().trim().min(1).max(160),
        mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
        fileContentBase64: z.string().min(8).max(7_000_000),
      }).strict(),
      policeVerificationFile: z.object({
        fileName: z.string().trim().min(1).max(160),
        mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
        fileContentBase64: z.string().min(8).max(7_000_000),
      }).strict(),
    }).strict();
    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) throw AppError.validation('Invalid nursing profile submission', parsed.error.issues);

    const nursingRoles = new Set<UserRole>([
      UserRole.STAFF_NURSE, UserRole.CRITICAL_CARE_NURSE, UserRole.ICU_NURSE,
    ]);
    if (!nursingRoles.has(user.role)) {
      throw AppError.forbidden('Only registered nursing staff can submit a nursing profile', ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const staffUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!staffUser || !staffUser.isActive) throw AppError.conflict('Active nursing staff account required', ErrorCodes.CONFLICT);

    const input = parsed.data;
    if (input.qualification === 'OTHER' && !input.qualificationOther?.trim()) {
      throw AppError.validation('Please describe the nursing qualification');
    }
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.registrationExpiryDate);
    let expiry = new Date(input.registrationExpiryDate);
    if (dateOnlyMatch) {
      const year = Number(dateOnlyMatch[1]);
      const month = Number(dateOnlyMatch[2]);
      const day = Number(dateOnlyMatch[3]);
      const calendarDate = new Date(Date.UTC(year, month - 1, day));
      if (
        month < 1 || month > 12 || day < 1 || day > 31 ||
        calendarDate.getUTCFullYear() !== year ||
        calendarDate.getUTCMonth() !== month - 1 ||
        calendarDate.getUTCDate() !== day
      ) {
        throw AppError.validation('Invalid nursing registration expiry date');
      }
      // Date inputs represent a calendar day in India; keep the registration valid
      // through the end of that day instead of expiring at 05:30 IST.
      expiry = new Date(`${input.registrationExpiryDate}T23:59:59.999+05:30`);
    }
    if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
      throw AppError.validation('Nursing registration must be current and not expired');
    }
    if (Number.isNaN(expiry.getTime())) throw AppError.validation('Invalid registration expiry date');
    const registrationHash = hashDeterministicSha256(input.registrationNumber, 'ayuvdwar-nursing-registration');
    const existing = await prisma.nursingStaffProfile.findUnique({ where: { userId: user.id } });
    const duplicate = await prisma.nursingStaffProfile.findUnique({ where: { registrationNumberHash: registrationHash } });
    if (duplicate && duplicate.userId !== user.id) {
      throw AppError.conflict('This nursing registration number is already linked to another account', ErrorCodes.CONFLICT);
    }

    const governmentBytes = decodeAndVerifyMedicalFileBytes(input.governmentIdFile.fileContentBase64, input.governmentIdFile.mimeType);
    const policeBytes = decodeAndVerifyMedicalFileBytes(input.policeVerificationFile.fileContentBase64, input.policeVerificationFile.mimeType);
    const governmentDocId = crypto.randomUUID();
    const policeDocId = crypto.randomUUID();
    const uploaded: string[] = [];
    try {
      const governmentUpload = await googleDriveStorageProvider.uploadPatientDocument({
        opaquePatientUuid: user.id,
        documentId: governmentDocId,
        safeFileName: sanitizeMedicalFileName('government-id-proof', input.governmentIdFile.mimeType),
        mimeType: input.governmentIdFile.mimeType,
        fileBuffer: governmentBytes.fileBuffer,
        checksumSha256: governmentBytes.checksumSha256,
      });
      uploaded.push(governmentUpload.driveFileId);
      const policeUpload = await googleDriveStorageProvider.uploadPatientDocument({
        opaquePatientUuid: user.id,
        documentId: policeDocId,
        safeFileName: sanitizeMedicalFileName('police-verification-proof', input.policeVerificationFile.mimeType),
        mimeType: input.policeVerificationFile.mimeType,
        fileBuffer: policeBytes.fileBuffer,
        checksumSha256: policeBytes.checksumSha256,
      });
      uploaded.push(policeUpload.driveFileId);

      const data = {
        gender: input.gender,
        qualification: input.qualification,
        qualificationOther: input.qualification === 'OTHER' ? input.qualificationOther!.trim() : null,
        registrationAuthority: input.registrationAuthority,
        registrationNumberHash: registrationHash,
        registrationNumberMasked: maskLicenseNumber(input.registrationNumber),
        registrationExpiryDate: expiry,
        governmentIdStatus: 'PENDING' as const,
        governmentIdReference: governmentUpload.driveFileId,
        policeVerificationStatus: 'PENDING' as const,
        policeVerificationReference: policeUpload.driveFileId,
        verificationStatus: 'PENDING_REVIEW' as const,
        reviewedByAdminUserId: null,
        reviewedAt: null,
        rejectionReason: null,
      };
      const saved = existing
        ? await prisma.nursingStaffProfile.update({ where: { userId: user.id }, data })
        : await prisma.nursingStaffProfile.create({ data: { userId: user.id, ...data } });
      await auditService.record({
        actorId: user.id, action: 'PARTNER_VERIFICATION_STATUS_UPDATED',
        resourceType: 'NursingStaffProfile', resourceId: saved.id,
        ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
        details: { event: 'NURSING_PROFILE_SUBMITTED', verificationStatus: saved.verificationStatus },
      });
      return {
        userId: saved.userId, qualification: saved.qualification,
        registrationNumberMasked: saved.registrationNumberMasked,
        verificationStatus: saved.verificationStatus,
        governmentIdStatus: saved.governmentIdStatus,
        policeVerificationStatus: saved.policeVerificationStatus,
        submittedAt: saved.updatedAt.toISOString(),
        hasGovernmentIdDocument: Boolean(saved.governmentIdReference),
        hasPoliceVerificationDocument: Boolean(saved.policeVerificationReference),
      };
    } catch (error) {
      await Promise.all(uploaded.map((driveFileId) =>
        googleDriveStorageProvider.deletePatientDocument({ driveFileId }).catch(() => undefined)
      ));
      throw error;
    }
  }

  async listNursingStaffProfiles(query: Record<string, unknown> = {}) {
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const offset = Math.max(0, Number(query.offset) || 0);
    const allowedStatuses = new Set(['DRAFT', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED']);
    const status = typeof query.status === 'string' ? query.status.trim() : undefined;
    if (status && !allowedStatuses.has(status)) {
      throw AppError.validation('Invalid nursing verification status filter');
    }
    const where = status ? { verificationStatus: status } : undefined;
    const [profiles, total] = await Promise.all([
      prisma.nursingStaffProfile.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit, skip: offset }),
      prisma.nursingStaffProfile.count({ where }),
    ]);
    const items = await Promise.all(profiles.map(async (profile) => {
      const user = await prisma.user.findUnique({ where: { id: profile.userId } });
      return {
        userId: profile.userId, fullName: user?.fullName ?? null, mobile: user?.mobile ?? null,
        gender: profile.gender, qualification: profile.qualification,
        registrationAuthority: profile.registrationAuthority,
        registrationNumberMasked: profile.registrationNumberMasked,
        registrationExpiryDate: profile.registrationExpiryDate?.toISOString() ?? null,
        governmentIdStatus: profile.governmentIdStatus,
        policeVerificationStatus: profile.policeVerificationStatus,
        hasGovernmentIdDocument: Boolean(profile.governmentIdReference),
        hasPoliceVerificationDocument: Boolean(profile.policeVerificationReference),
        verificationStatus: profile.verificationStatus,
        reviewedAt: profile.reviewedAt?.toISOString() ?? null,
        rejectionReason: profile.rejectionReason, createdAt: profile.createdAt.toISOString(),
      };
    }));
    return { items, total, limit, offset };
  }

  async downloadNursingVerificationDocument(
    actor: { id: string; role: UserRole },
    userId: string,
    documentType: 'GOVERNMENT_ID' | 'POLICE_VERIFICATION',
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    if (![UserRole.SUPER_ADMIN, UserRole.CLINICAL_ADMIN].includes(actor.role)) {
      throw AppError.forbidden('Clinical admin access is required for nursing verification documents', ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const profile = await prisma.nursingStaffProfile.findUnique({ where: { userId } });
    if (!profile) throw AppError.notFound('Nursing staff profile not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const driveFileId = documentType === 'GOVERNMENT_ID'
      ? profile.governmentIdReference
      : profile.policeVerificationReference;
    if (!driveFileId) throw AppError.notFound('Verification document not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const downloaded = await googleDriveStorageProvider.downloadPatientDocument({ driveFileId });
    await auditService.record({
      actorId: actor.id, action: 'MEDICAL_RECORD_SHARE_ACCESSED',
      resourceType: 'NursingStaffVerificationDocument', resourceId: profile.id,
      ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
      details: { userId, documentType },
    });
    return downloaded;
  }

  async reviewNursingStaffProfile(
    actor: { id: string; role: UserRole },
    userId: string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    const inputSchema = z.object({
      governmentIdStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
      policeVerificationStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
      decision: z.enum(['PENDING_REVIEW', 'VERIFIED', 'REJECTED']),
      rejectionReason: z.string().trim().min(5).max(500).optional(),
    }).strict();
    const parsed = inputSchema.safeParse(rawInput);
    if (!parsed.success) throw AppError.validation('Invalid nurse verification review payload', parsed.error.issues);
    const profile = await prisma.nursingStaffProfile.findUnique({ where: { userId } });
    if (!profile) throw AppError.notFound('Nursing staff profile not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const staffUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!staffUser || !staffUser.isActive) {
      throw AppError.conflict('Inactive or missing staff accounts cannot be verified', ErrorCodes.CONFLICT);
    }
    const nursingRoles = new Set<UserRole>([
      UserRole.STAFF_NURSE,
      UserRole.CRITICAL_CARE_NURSE,
      UserRole.ICU_NURSE,
    ]);
    if (!nursingRoles.has(staffUser.role as UserRole)) {
      throw AppError.conflict('Only registered nursing roles can be approved through nursing verification', ErrorCodes.CONFLICT);
    }
    const governmentIdStatus = parsed.data.governmentIdStatus ?? profile.governmentIdStatus;
    const policeVerificationStatus = parsed.data.policeVerificationStatus ?? profile.policeVerificationStatus;
    if (parsed.data.decision === 'VERIFIED' && (
      governmentIdStatus !== 'VERIFIED' || policeVerificationStatus !== 'VERIFIED' ||
      !['ANM', 'GNM', 'BSC_NURSING'].includes(profile.qualification) ||
      !profile.registrationNumberHash ||
      !profile.registrationAuthority.trim() ||
      !profile.registrationNumberMasked.trim() ||
      !profile.governmentIdReference ||
      !profile.policeVerificationReference ||
      (!profile.registrationExpiryDate || profile.registrationExpiryDate.getTime() <= Date.now())
    )) {
      throw AppError.conflict(
        'Nurse cannot be verified until ID, police check, recognized qualification, and current registration are approved',
        ErrorCodes.CONFLICT
      );
    }
    if (parsed.data.decision === 'REJECTED' && !parsed.data.rejectionReason) {
      throw AppError.validation('A rejection reason is required');
    }
    const updated = await prisma.nursingStaffProfile.update({
      where: { userId },
      data: {
        governmentIdStatus, policeVerificationStatus,
        verificationStatus: parsed.data.decision,
        reviewedByAdminUserId: actor.id, reviewedAt: new Date(),
        rejectionReason: parsed.data.decision === 'REJECTED' ? parsed.data.rejectionReason! : null,
      },
    });
    await auditService.record({
      actorId: actor.id, action: 'PARTNER_VERIFICATION_STATUS_UPDATED',
      resourceType: 'NursingStaffProfile', resourceId: updated.id,
      ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
      details: { userId, decision: updated.verificationStatus, governmentIdStatus, policeVerificationStatus },
    });
    return {
      userId: updated.userId, governmentIdStatus: updated.governmentIdStatus,
      policeVerificationStatus: updated.policeVerificationStatus,
      verificationStatus: updated.verificationStatus,
      reviewedAt: updated.reviewedAt?.toISOString() ?? null, rejectionReason: updated.rejectionReason,
    };
  }

}

export const adminService = new AdminService();


