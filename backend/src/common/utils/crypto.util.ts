import crypto from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { UserRole } from '../types/roles.enum.js';

export interface AccessTokenPayload {
  userId: string;
  mobile: string;
  role: UserRole;
  jti?: string;
  iss?: string;
  aud?: string;
  exp?: number;
  iat?: number;
}
export const AccessTokenPayload = {};

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
};

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export const cryptoUtil = {
  /**
   * Hashes a plaintext password using Node.js crypto.scrypt and a unique 16-byte random salt.
   * Never stores or logs plaintext passwords.
   */
  async hashPassword(password: string): Promise<{ hash: string; salt: string }> {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = await scryptAsync(password, salt);
    return {
      hash: derivedKey.toString('hex'),
      salt,
    };
  },

  /**
   * Verifies a candidate password against a stored hex hash and salt using timing-safe comparison.
   */
  async verifyPassword(
    password: string,
    storedHashHex: string,
    storedSalt: string
  ): Promise<boolean> {
    if (!storedHashHex || !storedSalt) {
      return false;
    }
    const derivedKey = await scryptAsync(password, storedSalt);
    const storedBuffer = Buffer.from(storedHashHex, 'hex');
    if (storedBuffer.length !== derivedKey.length) {
      return false;
    }
    return crypto.timingSafeEqual(storedBuffer, derivedKey);
  },

  /**
   * Hashes a one-time shift verification code using HMAC-SHA256 so raw OTPs are never persisted.
   */
  hashOtp(otp: string, contextSalt: string): string {
    return crypto
      .createHmac('sha256', env.JWT_ACCESS_SECRET)
      .update(`${contextSalt}:${otp.trim()}`)
      .digest('hex');
  },

  /**
   * Verifies a candidate OTP against a stored HMAC-SHA256 hash using timing-safe comparison.
   */
  verifyOtpHash(otp: string, contextSalt: string, expectedHashHex: string | null): boolean {
    if (!otp || !expectedHashHex) {
      return false;
    }
    const candidateHex = this.hashOtp(otp, contextSalt);
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    const expectedBuf = Buffer.from(expectedHashHex, 'hex');
    if (candidateBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(candidateBuf, expectedBuf);
  },

  /**
   * Signs a short-lived JWT access token with validated issuer, audience, expiry, and unique jti.
   */
  signAccessToken(
    payload: { userId: string; mobile: string; role: UserRole; jti?: string },
    expiresIn: string = env.JWT_ACCESS_EXPIRES_IN
  ): string {
    const jti = payload.jti || crypto.randomUUID();
    const options: SignOptions = {
      expiresIn: expiresIn as SignOptions['expiresIn'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithm: 'HS256',
    };
    return jwt.sign(
      {
        userId: payload.userId,
        mobile: payload.mobile,
        role: payload.role,
        jti,
      },
      env.JWT_ACCESS_SECRET,
      options
    );
  },

  /**
   * Verifies a Bearer JWT access token including signature, expiry, issuer, and audience.
   */
  verifyAccessToken(token: string): AccessTokenPayload {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithms: ['HS256'],
    }) as AccessTokenPayload;
  },
};
