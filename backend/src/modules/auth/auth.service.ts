import { env } from '../../config/env.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { cryptoUtil } from '../../common/utils/crypto.util.js';
import { logger } from '../../common/utils/logger.util.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { smsAdapter } from './sms.adapter.js';
import { RequestOtpInput, VerifyOtpInput } from './auth.schemas.js';
import { OtpRecord, RequestOtpResponse, VerifyOtpResponse } from './auth.types.js';
import { isDatabaseConnected, prisma } from '../../database/prisma.js';
import { auditService } from '../../common/services/audit.service.js';
import { AuditAction } from '@prisma/client';
import { generatePatientId } from '../../common/utils/patient-id.util.js';

export class AuthService {
  // In-memory OTP & Token stores (Abstracted to facilitate drop-in Redis adapter)
  private static otpStore = new Map<string, OtpRecord>();
  private static activeRefreshFamilies = new Set<string>();

  /**
   * Generates, salts, hashes, stores, and dispatches a cryptographically secure OTP.
   */
  async requestOtp(
    input: RequestOtpInput,
    requestId?: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<RequestOtpResponse> {
    const { mobile } = input;
    const now = Date.now();

    // 1. Rate-limit cooldown check: prevent rapid resend abuse
    const existing = AuthService.otpStore.get(mobile);
    if (existing && now < existing.lastRequestedAt + env.OTP_RESEND_COOLDOWN_SECONDS * 1000) {
      const waitSeconds = Math.ceil(
        (existing.lastRequestedAt + env.OTP_RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000
      );
      throw AppError.badRequest(
        `Please wait ${waitSeconds} seconds before requesting a new OTP`,
        ErrorCodes.OTP_COOLDOWN_ACTIVE
      );
    }

    // 2. Generate cryptographically secure 6-digit OTP
    const rawOtp = cryptoUtil.generateOtp();

    // 3. Generate cryptographic random salt & hash OTP with pepper secret
    // Plain text OTP is never stored in memory or database
    const salt = cryptoUtil.generateSalt(16);
    const hashedOtp = cryptoUtil.hashOtp(mobile, rawOtp, salt);
    const expiresAt = now + env.OTP_EXPIRY_SECONDS * 1000;

    // 4. Save to storage
    AuthService.otpStore.set(mobile, {
      mobile,
      hashedOtp,
      salt,
      expiresAt,
      attemptsRemaining: env.OTP_MAX_ATTEMPTS,
      lastRequestedAt: now,
    });

    // 5. Dispatch via SMS Adapter
    await smsAdapter.sendOtp(mobile, rawOtp);

    // 6. Record audit event
    await auditService.record({
      action: AuditAction.OTP_REQUESTED,
      resourceType: 'UserAuth',
      resourceId: mobile,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { mobileMasked: `******${mobile.slice(-4)}` },
    });

    logger.info('OTP generated and dispatched successfully', { mobile }, requestId);

    // 7. Response payload
    const response: RequestOtpResponse = {
      message: 'OTP has been dispatched to your mobile number.',
      expiresInSeconds: env.OTP_EXPIRY_SECONDS,
    };

    // STRICT PRODUCTION GUARD: Development debug OTP is ONLY included if NODE_ENV === 'development'
    if (env.NODE_ENV === 'development') {
      response.devDebugNote = 'DEVELOPMENT MODE ONLY: Real SMS was not sent. Check server logs or use debug code.';
      response.devOtp = rawOtp;
    }

    return response;
  }

  /**
   * Validates OTP hash, enforces attempt limits, consumes OTP, and generates token pair.
   */
  async verifyOtp(
    input: VerifyOtpInput,
    requestId?: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<VerifyOtpResponse> {
    const { mobile, otp } = input;
    const now = Date.now();

    const record = AuthService.otpStore.get(mobile);
    if (!record) {
      throw AppError.badRequest(
        'No active OTP request found for this mobile number. Please request a new OTP.',
        ErrorCodes.INVALID_OTP
      );
    }

    // Check expiration
    if (now > record.expiresAt) {
      AuthService.otpStore.delete(mobile);
      throw AppError.badRequest('OTP has expired. Please request a new one.', ErrorCodes.OTP_EXPIRED);
    }

    // Check attempt limits
    if (record.attemptsRemaining <= 0) {
      AuthService.otpStore.delete(mobile);
      throw AppError.badRequest(
        'Maximum verification attempts exceeded. Please request a new OTP.',
        ErrorCodes.OTP_MAX_ATTEMPTS_EXCEEDED
      );
    }

    // Constant-time hash verification using record-specific salt
    const isValid = cryptoUtil.verifyOtpHash(mobile, otp, record.salt, record.hashedOtp);

    if (!isValid) {
      record.attemptsRemaining -= 1;
      AuthService.otpStore.set(mobile, record);

      if (record.attemptsRemaining <= 0) {
        AuthService.otpStore.delete(mobile);
        throw AppError.badRequest(
          'Maximum attempts exceeded. Please request a new OTP.',
          ErrorCodes.OTP_MAX_ATTEMPTS_EXCEEDED
        );
      }

      throw AppError.badRequest(
        `Invalid OTP. ${record.attemptsRemaining} attempt(s) remaining.`,
        ErrorCodes.INVALID_OTP
      );
    }

    // Consume OTP immediately upon successful verification
    AuthService.otpStore.delete(mobile);

    // CRITICAL DATABASE SAFETY:
    // In production, real business operations MUST NOT silently operate without persistent PostgreSQL.
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error('CRITICAL: Cannot authenticate user in production without active PostgreSQL connection.');
      throw new AppError(
        'Database service is currently unavailable. Please try again shortly.',
        503,
        ErrorCodes.DATABASE_UNAVAILABLE
      );
    }

    // Fetch or create user in Database
    let userId: string;
    let userRole = UserRole.PATIENT;
    let isNewUser = false;

    if (isDatabaseConnected()) {
      try {
        let user = await prisma.user.findUnique({ where: { mobile } });
        if (!user) {
          isNewUser = true;
          user = await prisma.user.create({
            data: {
              mobile,
              role: UserRole.PATIENT,
            },
          });
          // Also create initial patient profile with human-readable Patient ID
          const newPatientId = generatePatientId();
          await prisma.patient.create({
            data: {
              userId: user.id,
              patientId: newPatientId,
              fullName: `Patient ${mobile.slice(-4)}`,
            },
          });
          await auditService.record({
            actorId: user.id,
            action: AuditAction.PATIENT_PROFILE_CREATED,
            resourceType: 'PatientProfile',
            resourceId: newPatientId,
            ipAddress: clientContext?.ip,
            userAgent: clientContext?.userAgent,
            details: { mobileMasked: `******${mobile.slice(-4)}` },
          });
        }
        userId = user.id;
        userRole = user.role as UserRole;
      } catch (dbError) {
        logger.error('Database query/persistence failed during OTP verification', dbError);
        if (env.NODE_ENV === 'production') {
          throw new AppError(
            'Database error occurred while processing authentication.',
            500,
            ErrorCodes.DATABASE_UNAVAILABLE
          );
        }
        userId = `dev-fallback-${mobile}`;
      }
    } else {
      // Explicit non-production degraded mode (for isolated local development & unit tests only)
      logger.warn('[NON-PRODUCTION TEST MODE] Database offline. Using isolated development test double.');
      userId = `dev-user-${mobile}`;
    }

    // Record audit event
    await auditService.record({
      actorId: userId.startsWith('dev-') ? undefined : userId,
      action: AuditAction.OTP_VERIFIED,
      resourceType: 'UserAuth',
      resourceId: userId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: { mobileMasked: `******${mobile.slice(-4)}`, isNewUser },
    });

    // Generate token family ID for refresh token rotation & reuse detection
    const tokenFamilyId = cryptoUtil.generateRandomToken(16);
    AuthService.activeRefreshFamilies.add(tokenFamilyId);

    const tokenPayload = {
      userId,
      mobile,
      role: userRole,
      tokenFamilyId,
    };

    const accessToken = cryptoUtil.signAccessToken(tokenPayload);
    const refreshToken = cryptoUtil.signRefreshToken(tokenPayload);

    logger.info('User successfully authenticated via OTP', { userId, mobile, role: userRole }, requestId);

    return {
      user: {
        id: userId,
        mobile,
        role: userRole,
        isNewUser,
      },
      tokens: {
        accessToken,
        refreshToken,
        tokenType: 'Bearer',
        expiresIn: env.JWT_ACCESS_EXPIRY,
      },
    };
  }

  /**
   * Helper for tests or maintenance: clears store
   */
  static clearStores(): void {
    AuthService.otpStore.clear();
    AuthService.activeRefreshFamilies.clear();
  }

  /**
   * Helper for unit tests: inject an active OTP record
   */
  static setMockOtpRecord(mobile: string, record: OtpRecord): void {
    AuthService.otpStore.set(mobile, record);
  }
}

export const authService = new AuthService();
