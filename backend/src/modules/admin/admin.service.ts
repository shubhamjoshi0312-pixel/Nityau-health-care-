import crypto from 'crypto';
import { AuditAction } from '@prisma/client';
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
import { cryptoUtil } from '../../common/utils/crypto.util.js';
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

const LEGACY_PRIVACY_AUDIT_RESOURCE_TYPES = new Set([
  'PrivacyAccountRequest',
  'PrivacyDataRightsRequest',
  'PrivacyGrievanceTicket',
]);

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
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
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
            action: AuditAction.USER_REGISTERED,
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
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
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
            action: AuditAction.USER_REGISTERED,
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
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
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

        if (currentTarget.isActive && !input.isActive) {
          await tx.refreshToken.updateMany({
            where: { userId: currentTarget.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          await auditService.record({
            actorId: actor.id,
            action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
            resourceType: 'UserSessions',
            resourceId: currentTarget.id,
            details: { reason: 'ACCOUNT_DEACTIVATED' },
          }, tx);
        }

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
            action: AuditAction.USER_LOGOUT,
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
      if (log.detailsJson && !LEGACY_PRIVACY_AUDIT_RESOURCE_TYPES.has(log.resourceType)) {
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
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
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
      await tx.refreshToken.updateMany({
        where: { userId: saved.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditService.record({
        actorId: actor.id,
        action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
        resourceType: 'UserSessions',
        resourceId: saved.id,
        details: { reason: 'ADMIN_PASSWORD_RESET' },
      }, tx);

      await auditService.record(
        {
          actorId: actor.id,
          action: AuditAction.USER_LOGOUT,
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
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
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
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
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
      await tx.refreshToken.updateMany({
        where: { userId: saved.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditService.record({
        actorId: saved.id,
        action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
        resourceType: 'UserSessions',
        resourceId: saved.id,
        details: { reason: 'SUPER_ADMIN_EMERGENCY_RECOVERY' },
      }, tx);

      await auditService.record(
        {
          actorId: saved.id,
          action: AuditAction.USER_LOGOUT,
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
}

export const adminService = new AdminService();

