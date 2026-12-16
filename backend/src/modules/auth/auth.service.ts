import crypto from 'crypto';
import { AuditAction } from '@prisma/client';
import { prisma, type UserEntity } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { cryptoUtil } from '../../common/utils/crypto.util.js';
import { generatePatientId } from '../../common/utils/patient-id.util.js';
import { auditService } from '../../common/services/audit.service.js';
import { env } from '../../config/env.js';
import {
  validateChangePasswordInput,
  validateLoginInput,
  validateRegisterInput,
} from './auth.schemas.js';

export interface SanitizedUserResponse {
  id: string;
  mobile: string;
  role: UserRole;
  fullName: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export const SanitizedUserResponse = {};

export interface AuthSessionResponse {
  user: SanitizedUserResponse;
  accessToken: string;
  expiresIn: string;
}
export const AuthSessionResponse = {};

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

export class AuthService {
  /**
   * Registers a user account with Node.js crypto.scrypt password hashing.
   * Never stores plaintext passwords or returns password hashes/salts.
   */
  async register(
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AuthSessionResponse> {
    const input = validateRegisterInput(rawInput);
    const requestedRole = input.role ?? UserRole.PATIENT;

    if (requestedRole !== UserRole.PATIENT) {
      throw AppError.forbidden(
        'Public self-registration is limited to PATIENT accounts. Provider and staff accounts must be provisioned by an AYUVDWAR SUPER_ADMIN.',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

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

    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          mobile: input.mobile,
          passwordHash: hash,
          passwordSalt: salt,
          role: requestedRole,
          fullName: input.fullName,
          isActive: true,
        },
      });

      if (requestedRole === UserRole.PATIENT) {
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

        await auditService.record(
          {
            actorId: user.id,
            action: AuditAction.PATIENT_PROFILE_CREATED,
            resourceType: 'PatientProfile',
            resourceId: patientId,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: { patientId },
          },
          tx
        );
      }

      await auditService.record(
        {
          actorId: user.id,
          action: AuditAction.USER_REGISTERED,
          resourceType: 'User',
          resourceId: user.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: { role: requestedRole },
        },
        tx
      );

      return user;
    });

    const accessToken = cryptoUtil.signAccessToken({
      userId: createdUser.id,
      mobile: createdUser.mobile,
      role: createdUser.role as UserRole,
    });

    return {
      user: sanitizeUser(createdUser),
      accessToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    };
  }

  /**
   * Authenticates a user using crypto.scrypt + crypto.timingSafeEqual.
   */
  async login(
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AuthSessionResponse> {
    const input = validateLoginInput(rawInput);

    const user = await prisma.user.findUnique({
      where: { mobile: input.mobile },
    });

    if (!user) {
      // Perform dummy scrypt derivation to mitigate timing-based account enumeration
      await cryptoUtil.hashPassword(input.password);
      await auditService.record({
        actorId: 'anonymous',
        action: AuditAction.USER_LOGIN_FAILED,
        resourceType: 'User',
        resourceId: 'unknown',
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'USER_NOT_FOUND' },
      });
      throw AppError.unauthorized('Invalid mobile number or password', ErrorCodes.UNAUTHORIZED);
    }

    const isPasswordValid = await cryptoUtil.verifyPassword(
      input.password,
      user.passwordHash,
      user.passwordSalt
    );

    if (!isPasswordValid) {
      await auditService.record({
        actorId: user.id,
        action: AuditAction.USER_LOGIN_FAILED,
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'INVALID_PASSWORD' },
      });
      throw AppError.unauthorized('Invalid mobile number or password', ErrorCodes.UNAUTHORIZED);
    }

    if (!user.isActive) {
      throw AppError.forbidden('User account is deactivated', ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await auditService.record({
      actorId: user.id,
      action: AuditAction.USER_LOGIN_SUCCESS,
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { role: user.role },
    });

    const accessToken = cryptoUtil.signAccessToken({
      userId: updatedUser.id,
      mobile: updatedUser.mobile,
      role: updatedUser.role as UserRole,
    });

    return {
      user: sanitizeUser(updatedUser),
      accessToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    };
  }

  private lastRefreshTokenCleanupAtMs = 0;
  private static readonly REFRESH_TOKEN_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

  /** Remove expired rows only after their replay-detection window has ended. */
  async pruneExpiredRefreshTokens(now: Date = new Date(), force = false): Promise<number> {
    const currentMs = now.getTime();
    if (
      !force &&
      this.lastRefreshTokenCleanupAtMs > 0 &&
      currentMs - this.lastRefreshTokenCleanupAtMs < AuthService.REFRESH_TOKEN_CLEANUP_INTERVAL_MS
    ) {
      return 0;
    }
    this.lastRefreshTokenCleanupAtMs = currentMs;
    try {
      const replayRetentionCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const result = await prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: replayRetentionCutoff } } });
      return result.count;
    } catch {
      return 0;
    }
  }

  /**
   * Creates a new refresh-token family for a browser session. Raw tokens are returned
   * only to the route layer for an HttpOnly cookie and are never included in JSON responses.
   */
  async createRefreshSession(userId: string): Promise<{ rawToken: string; expiresAt: Date }> {
    await this.pruneExpiredRefreshTokens();
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw AppError.unauthorized('Active user account required', ErrorCodes.UNAUTHORIZED);
    }
    const rawToken = cryptoUtil.generateRefreshToken();
    const expiresAt = new Date(Date.now() + AuthService.parseDurationMs(env.JWT_REFRESH_EXPIRES_IN));
    await prisma.refreshToken.create({
      data: {
        familyId: crypto.randomUUID(),
        userId,
        tokenHash: cryptoUtil.hashRefreshToken(rawToken),
        expiresAt,
      },
    });
    return { rawToken, expiresAt };
  }

  /**
   * Rotates a one-time refresh credential in a DB transaction. A consumed-token replay
   * revokes every token in its family. The consumed row is retained as the replay marker.
   */
  async rotateRefreshToken(
    rawToken: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<{ user: SanitizedUserResponse; accessToken: string; expiresIn: string; rawToken: string; expiresAt: Date }> {
    if (!rawToken || rawToken.length < 40 || rawToken.length > 128) {
      throw AppError.unauthorized('Refresh session is invalid or expired', ErrorCodes.UNAUTHORIZED);
    }
    await this.pruneExpiredRefreshTokens();
    const tokenHash = cryptoUtil.hashRefreshToken(rawToken);
    const now = new Date();
    const outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.refreshToken.findUnique({ where: { tokenHash } });
      if (!current) return { kind: 'invalid' as const };
      if (current.consumedAt) {
        await tx.refreshToken.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await auditService.record({
          actorId: current.userId,
          action: AuditAction.REFRESH_TOKEN_REUSE_DETECTED,
          resourceType: 'RefreshTokenFamily',
          resourceId: current.familyId,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
        }, tx);
        return { kind: 'replay' as const, userId: current.userId, familyId: current.familyId };
      }
      if (current.revokedAt || current.expiresAt <= now) return { kind: 'invalid' as const };

      const user = await tx.user.findUnique({ where: { id: current.userId } });
      if (!user || !user.isActive) {
        await tx.refreshToken.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await auditService.record({
          actorId: current.userId,
          action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
          resourceType: 'RefreshTokenFamily',
          resourceId: current.familyId,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: { reason: 'USER_INACTIVE' },
        }, tx);
        return { kind: 'inactive' as const, userId: current.userId, familyId: current.familyId };
      }

      // Conditional update is the single-use gate. Concurrent requests cannot both rotate.
      const claimed = await tx.refreshToken.updateMany({
        where: { id: current.id, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now, lastUsedAt: now },
      });
      if (claimed.count !== 1) {
        await tx.refreshToken.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await auditService.record({
          actorId: current.userId,
          action: AuditAction.REFRESH_TOKEN_REUSE_DETECTED,
          resourceType: 'RefreshTokenFamily',
          resourceId: current.familyId,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
        }, tx);
        return { kind: 'replay' as const, userId: current.userId, familyId: current.familyId };
      }

      const nextRawToken = cryptoUtil.generateRefreshToken();
      // Keep a fixed family expiry; rotation must not extend a compromised session indefinitely.
      const expiresAt = current.expiresAt;
      const next = await tx.refreshToken.create({
        data: {
          familyId: current.familyId,
          userId: current.userId,
          tokenHash: cryptoUtil.hashRefreshToken(nextRawToken),
          expiresAt,
        },
      });
      await tx.refreshToken.update({
        where: { id: current.id },
        data: { replacedByTokenId: next.id },
      });
      await auditService.record({
        actorId: user.id,
        action: AuditAction.REFRESH_TOKEN_ROTATED,
        resourceType: 'RefreshTokenFamily',
        resourceId: current.familyId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
      }, tx);
      return { kind: 'rotated' as const, user, familyId: current.familyId, rawToken: nextRawToken, expiresAt };
    }, { isolationLevel: 'ReadCommitted' });

    if (outcome.kind === 'replay') {
      throw AppError.unauthorized('Refresh token reuse detected; sign in again', ErrorCodes.UNAUTHORIZED);
    }
    if (outcome.kind !== 'rotated') {
      throw AppError.unauthorized('Refresh session is invalid or expired', ErrorCodes.UNAUTHORIZED);
    }

    const accessToken = cryptoUtil.signAccessToken({
      userId: outcome.user.id,
      mobile: outcome.user.mobile,
      role: outcome.user.role as UserRole,
    });
    return {
      user: sanitizeUser(outcome.user),
      accessToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      rawToken: outcome.rawToken,
      expiresAt: outcome.expiresAt,
    };
  }

  async revokeRefreshSession(rawToken?: string, userId?: string): Promise<void> {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      if (rawToken) {
        const current = await tx.refreshToken.findUnique({
          where: { tokenHash: cryptoUtil.hashRefreshToken(rawToken) },
        });
        if (current && !current.revokedAt) {
          await tx.refreshToken.updateMany({
            where: { familyId: current.familyId, revokedAt: null },
            data: { revokedAt: now },
          });
          await auditService.record({
            actorId: current.userId,
            action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
            resourceType: 'RefreshTokenFamily',
            resourceId: current.familyId,
            details: { reason: 'USER_LOGOUT' },
          }, tx);
        }
      } else if (userId) {
        const activeRows = await tx.refreshToken.findMany({
          where: { userId, revokedAt: null },
        });
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        const families = [...new Set(activeRows.map((row: any) => String(row.familyId)))];
        for (const familyId of families) {
          await auditService.record({
            actorId: userId,
            action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
            resourceType: 'RefreshTokenFamily',
            resourceId: familyId,
            details: { reason: 'ALL_USER_SESSIONS_REVOKED' },
          }, tx);
        }
      }
    });
  }

  private static parseDurationMs(value: string): number {
    const match = /^(\\d+)\\s*([smhd]?)$/i.exec(value.trim());
    if (!match) return 30 * 24 * 60 * 60 * 1000;
    const amount = Number(match[1]);
    const unit = (match[2] || 's').toLowerCase();
    const multiplier = unit === 'd' ? 86400000 : unit === 'h' ? 3600000 : unit === 'm' ? 60000 : 1000;
    return Math.min(Math.max(amount * multiplier, 60000), 90 * 24 * 60 * 60 * 1000);
  }

  /**
   * Returns the authenticated user's session profile without password hashes or salts.
   */
  async getMe(userId: string): Promise<SanitizedUserResponse> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw AppError.notFound('User account not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return sanitizeUser(user);
  }

  private lastRevokedTokenCleanupAtMs = 0;
  private static readonly REVOKED_TOKEN_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

  /**
   * Prunes expired RevokedToken rows using a bounded cooldown interval (default 15 minutes)
   * so cleanup never runs on every request or spawns duplicate background timers.
   */
  async pruneExpiredRevokedTokens(
    now: Date = new Date(),
    force: boolean = false
  ): Promise<number> {
    const currentMs = now.getTime();
    if (
      !force &&
      this.lastRevokedTokenCleanupAtMs > 0 &&
      currentMs - this.lastRevokedTokenCleanupAtMs < AuthService.REVOKED_TOKEN_CLEANUP_INTERVAL_MS
    ) {
      return 0;
    }

    this.lastRevokedTokenCleanupAtMs = currentMs;
    try {
      const result = await prisma.revokedToken.deleteMany({
        where: { expiresAt: { lt: now } },
      });
      return result.count;
    } catch {
      return 0;
    }
  }

  resetCleanupCooldownForTests(): void {
    this.lastRevokedTokenCleanupAtMs = 0;
  }

  /**
   * Revokes the current JWT access token by recording its jti in RevokedToken.
   */
  async logout(
    actor: { id: string; jti?: string; exp?: number },
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<{ loggedOut: boolean; revokedAt: string }> {
    const now = new Date();
    await this.pruneExpiredRevokedTokens(now, false);

    if (actor.jti) {
      const expiresAt = actor.exp
        ? new Date(actor.exp * 1000)
        : new Date(now.getTime() + 15 * 60 * 1000);
      try {
        await prisma.revokedToken.create({
          data: {
            jti: actor.jti,
            userId: actor.id,
            expiresAt,
            reason: 'USER_LOGOUT',
          },
        });
      } catch (err: unknown) {
        const isUniqueViolation =
          Boolean(err) &&
          typeof err === 'object' &&
          'code' in (err as Record<string, unknown>) &&
          (err as { code?: unknown }).code === 'P2002';
        if (!isUniqueViolation) {
          throw err;
        }
      }
    }

    await auditService.record({
      actorId: actor.id,
      action: AuditAction.USER_LOGOUT,
      resourceType: 'UserSession',
      resourceId: actor.jti || actor.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
    });

    return {
      loggedOut: true,
      revokedAt: now.toISOString(),
    };
  }

  /**
   * Changes the authenticated user's password after verifying currentPassword with scrypt + timingSafeEqual.
   * Rejects identical newPassword, revokes the current token jti, issues a rotated session token,
   * and logs a sanitized audit record without plaintext passwords or hashes.
   */
  async changePassword(
    actor: { id: string; jti?: string; exp?: number },
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AuthSessionResponse & { passwordChangedAt: string }> {
    const input = validateChangePasswordInput(rawInput);

    if (input.currentPassword === input.newPassword) {
      throw AppError.validation(
        'New password must be different from current password',
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: actor.id },
    });
    if (!user) {
      throw AppError.notFound('User account not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (!user.isActive) {
      throw AppError.forbidden('User account is deactivated', ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const isCurrentValid = await cryptoUtil.verifyPassword(
      input.currentPassword,
      user.passwordHash,
      user.passwordSalt
    );
    if (!isCurrentValid) {
      await auditService.record({
        actorId: user.id,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'UserPassword',
        resourceId: user.id,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          operation: 'SELF_PASSWORD_CHANGE_FAILED',
          reason: 'INVALID_CURRENT_PASSWORD',
        },
      });
      throw AppError.unauthorized('Current password is incorrect', ErrorCodes.UNAUTHORIZED);
    }

    const { hash, salt } = await cryptoUtil.hashPassword(input.newPassword);
    const now = new Date();

    const updatedUser = await prisma.$transaction(async (tx) => {
      const saved = await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: hash,
          passwordSalt: salt,
        },
      });

      if (actor.jti) {
        const expiresAt = actor.exp
          ? new Date(actor.exp * 1000)
          : new Date(now.getTime() + 15 * 60 * 1000);
        try {
          await tx.revokedToken.create({
            data: {
              jti: actor.jti,
              userId: user.id,
              expiresAt,
              reason: 'PASSWORD_CHANGED_TOKEN_ROTATED',
            },
          });
        } catch {
          // Ignore duplicate jti revocation
        }
      }

      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditService.record({
        actorId: user.id,
        action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
        resourceType: 'UserSessions',
        resourceId: user.id,
        details: { reason: 'PASSWORD_CHANGED' },
      }, tx);

      await auditService.record(
        {
          actorId: user.id,
          action: AuditAction.USER_LOGOUT,
          resourceType: 'UserPassword',
          resourceId: user.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            operation: 'SELF_PASSWORD_CHANGED',
            previousTokenRevoked: Boolean(actor.jti),
            role: user.role,
          },
        },
        tx
      );

      return saved;
    });

    const accessToken = cryptoUtil.signAccessToken({
      userId: updatedUser.id,
      mobile: updatedUser.mobile,
      role: updatedUser.role as UserRole,
    });

    return {
      user: sanitizeUser(updatedUser),
      accessToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      passwordChangedAt: now.toISOString(),
    };
  }
}

export const authService = new AuthService();

