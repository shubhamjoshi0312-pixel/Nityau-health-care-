import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AuthTokenPayload } from '../types/common.types.js';

export const cryptoUtil = {
  /**
   * Generates a cryptographically secure 6-digit OTP string.
   */
  generateOtp(): string {
    const value = crypto.randomInt(100000, 1000000);
    return value.toString();
  },

  /**
   * Generates a cryptographically secure random salt hex string.
   */
  generateSalt(bytes = 16): string {
    return crypto.randomBytes(bytes).toString('hex');
  },

  /**
   * Hashes an OTP with a dedicated high-entropy pepper secret, random salt, and mobile number.
   * This prevents practical offline dictionary or rainbow table attacks against the 6-digit space.
   */
  hashOtp(mobile: string, otp: string, salt: string): string {
    return crypto
      .createHmac('sha256', env.OTP_HMAC_SECRET)
      .update(`${salt}:${mobile}:${otp}`)
      .digest('hex');
  },

  /**
   * Verifies an OTP using timing-safe comparison to mitigate timing attacks.
   */
  verifyOtpHash(mobile: string, plainOtp: string, salt: string, expectedHash: string): boolean {
    const calculatedHash = this.hashOtp(mobile, plainOtp, salt);
    const calculatedBuffer = Buffer.from(calculatedHash, 'hex');
    const expectedBuffer = Buffer.from(expectedHash, 'hex');

    if (calculatedBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(calculatedBuffer, expectedBuffer);
  },

  /**
   * Generates a cryptographically random token string for refresh tokens or session keys.
   */
  generateRandomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
  },

  /**
   * Signs a short-lived Access JWT token.
   */
  signAccessToken(payload: AuthTokenPayload): string {
    return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_EXPIRY as jwt.SignOptions['expiresIn'],
    });
  },

  /**
   * Signs a rotating Refresh JWT token.
   */
  signRefreshToken(payload: AuthTokenPayload): string {
    return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
      expiresIn: env.JWT_REFRESH_EXPIRY as jwt.SignOptions['expiresIn'],
    });
  },

  /**
   * Verifies an Access JWT token.
   */
  verifyAccessToken(token: string): AuthTokenPayload {
    return jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthTokenPayload;
  },

  /**
   * Verifies a Refresh JWT token.
   */
  verifyRefreshToken(token: string): AuthTokenPayload {
    return jwt.verify(token, env.JWT_REFRESH_SECRET) as AuthTokenPayload;
  },
};
