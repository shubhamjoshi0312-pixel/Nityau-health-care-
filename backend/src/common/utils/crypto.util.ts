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
   * Creates an opaque 256-bit refresh credential. The returned raw value must only be
   * sent once to the client in an HttpOnly cookie and must never be persisted or logged.
   */
  generateRefreshToken(): string {
    return crypto.randomBytes(32).toString('base64url');
  },

  /**
   * Produces a domain-separated HMAC digest for a refresh credential.
   * The dedicated refresh secret is intentionally independent from JWT_ACCESS_SECRET.
   */
  hashRefreshToken(rawToken: string): string {
    return crypto
      .createHmac('sha256', env.JWT_REFRESH_SECRET)
      .update(`ayuvdwar:refresh-token:v1:${rawToken}`, 'utf8')
      .digest('hex');
  },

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

function isStagingOrProduction(): boolean {
  const currentEnv = (process.env.NODE_ENV || '').trim().toLowerCase();
  return currentEnv === 'staging' || currentEnv === 'production';
}

/**
 * v1 ciphertext was created with the legacy JWT-derived key. Keep that key
 * available for decryption only so existing partner records remain readable.
 * All new sensitive fields use a separate v2 key.
 */
function deriveFieldEncryptionKey(version: 'v1' | 'v2'): Buffer {
  if (version === 'v1') {
    const legacySecret = process.env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET;
    return crypto.createHash('sha256').update(`nityaayu-aes256gcm-v1:${legacySecret}`, 'utf8').digest();
  }

  const dedicatedSecret = process.env.MARKETPLACE_FIELD_ENCRYPTION_KEY?.trim() || '';
  if (isStagingOrProduction()) {
    if (
      Buffer.byteLength(dedicatedSecret, 'utf8') < 32 ||
      /^(replace_with|changeme|placeholder|example)/i.test(dedicatedSecret)
    ) {
      throw new Error(
        'MARKETPLACE_FIELD_ENCRYPTION_KEY must be explicitly configured with at least 32 bytes in staging and production.'
      );
    }
    return crypto.createHash('sha256').update(`nityaayu-aes256gcm-v2:${dedicatedSecret}`, 'utf8').digest();
  }

  const developmentSecret = dedicatedSecret || process.env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET;
  return crypto.createHash('sha256').update(`nityaayu-aes256gcm-v2:${developmentSecret}`, 'utf8').digest();
}

/**
 * Encrypts sensitive field data (payout bank details, license registration numbers,
 * patient visit addresses, clinical notes, completion OTPs) using AES-256-GCM with
 * a random 12-byte IV and 16-byte authentication tag.
 */
export function encryptFieldAes256Gcm(plaintext: string): string {
  const key = deriveFieldEncryptionKey('v2');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v2:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts AES-256-GCM ciphertext produced by encryptFieldAes256Gcm.
 */
export function decryptFieldAes256Gcm(serialized: string): string {
  const parts = serialized.split(':');
  if (parts.length !== 4 || (parts[0] !== 'v1' && parts[0] !== 'v2')) {
    throw new Error('Invalid AES-256-GCM serialized ciphertext envelope');
  }
  const [version, ivHex, authTagHex, ciphertextHex] = parts;
  // Buffer.from(hex) silently truncates malformed input; validate the envelope first.
  if (
    !/^[0-9a-f]{24}$/i.test(ivHex) ||
    !/^[0-9a-f]{32}$/i.test(authTagHex) ||
    !/^(?:[0-9a-f]{2})*$/i.test(ciphertextHex)
  ) {
    throw new Error('Invalid AES-256-GCM serialized ciphertext envelope');
  }
  const key = deriveFieldEncryptionKey(version as 'v1' | 'v2');
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Computes a deterministic SHA-256 hex digest for uniqueness indexing (e.g. license number hash,
 * account destination hash, idempotency payload hash) without storing plaintext.
 */
/**
 * Encrypts privacy request payload JSON with an independent AES-256-GCM key.
 * Ciphertext is versioned and authenticated; never log the plaintext or key.
 */
export function encryptPrivacyPayload(plaintext: string): string {
  const key = crypto.createHash('sha256')
    .update(`ayuvdwar:privacy-payload:v1:${env.PRIVACY_DATA_ENCRYPTION_KEY}`, 'utf8')
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `p1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

/** Authenticates and decrypts a privacy payload; tampering fails closed. */
export function decryptPrivacyPayload(serialized: string): string {
  const parts = serialized.split(':');
  if (parts.length !== 4 || parts[0] !== 'p1' ||
      !/^[0-9a-f]{24}$/i.test(parts[1]) ||
      !/^[0-9a-f]{32}$/i.test(parts[2]) ||
      !/^(?:[0-9a-f]{2})*$/i.test(parts[3])) {
    throw new Error('Invalid encrypted privacy payload envelope');
  }
  const key = crypto.createHash('sha256')
    .update(`ayuvdwar:privacy-payload:v1:${env.PRIVACY_DATA_ENCRYPTION_KEY}`, 'utf8')
    .digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'hex'));
  decipher.setAuthTag(Buffer.from(parts[2], 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(parts[3], 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

export function hashDeterministicSha256(value: string, domain = 'marketplace'): string {
  return crypto
    .createHash('sha256')
    .update(`${domain}:${value.trim().toUpperCase()}`, 'utf8')
    .digest('hex');
}

/**
 * Computes a SHA-256 hex digest over raw bytes (e.g. raw webhook request body).
 */
export function hashRawPayloadSha256(rawBuffer: Buffer): string {
  return crypto.createHash('sha256').update(rawBuffer).digest('hex');
}

/**
 * Masks a registration/license number showing only the last 4 alphanumeric characters.
 */
export function maskLicenseNumber(rawLicense: string): string {
  const cleaned = rawLicense.trim();
  if (cleaned.length <= 4) {
    return `****${cleaned}`;
  }
  return `${'*'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

/**
 * Masks a bank account or UPI destination showing only the last 4 characters.
 */
export function maskAccountDestination(rawDestination: string): string {
  const cleaned = rawDestination.trim();
  if (cleaned.length <= 4) {
    return `****${cleaned}`;
  }
  return `XXXX-${cleaned.slice(-4)}`;
}

/**
 * Generates a cryptographically random 6-digit completion OTP.
 */
export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Computes an HMAC-SHA256 digest for a booking completion OTP bound to bookingId.
 */
export function hashCompletionOtpHmac(otp: string, bookingId: string): string {
  return cryptoUtil.hashOtp(otp, `marketplace-completion:${bookingId}`);
}

/**
 * Verifies a booking completion OTP in constant time against its stored HMAC-SHA256 digest.
 */
export function verifyCompletionOtpHmac(
  otp: string,
  bookingId: string,
  expectedHmacHex: string | null
): boolean {
  return cryptoUtil.verifyOtpHash(otp, `marketplace-completion:${bookingId}`, expectedHmacHex);
}

/**
 * Returns the configured HMAC signing secret for a payment gateway webhook provider.
 */
export function getWebhookSigningSecret(providerCode = 'RAZORPAY'): string {
  const normalizedProvider = providerCode.trim().toUpperCase();
  if (!/^[A-Z0-9_]+$/.test(normalizedProvider)) {
    throw new Error('Invalid marketplace webhook provider code.');
  }

  const envKey = `MARKETPLACE_WEBHOOK_SECRET_${normalizedProvider}`;
  const providerSecret = process.env[envKey]?.trim() || '';

  if (isStagingOrProduction()) {
    if (
      Buffer.byteLength(providerSecret, 'utf8') < 32 ||
      /^(replace_with|changeme|placeholder|example)/i.test(providerSecret)
    ) {
      throw new Error(
        `${envKey} must be explicitly configured with at least 32 bytes in staging and production.`
      );
    }
    return providerSecret;
  }

  return (
    providerSecret ||
    process.env.MARKETPLACE_WEBHOOK_SECRET ||
    `whsec_nityaayu_${env.JWT_ACCESS_SECRET}`
  );
}

export interface WebhookVerificationResult {
  verified: boolean;
  reason?: string;
  payloadSha256: string;
  eventTimestamp: Date;
}
export const WebhookVerificationResult = {};

/**
 * Computes the expected HMAC-SHA256 signature over `<timestamp>.<rawBodyBytes>`.
 */
export function computeWebhookHmacSignature(
  rawBody: Buffer,
  timestampHeader: string,
  secret: string
): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(`${timestampHeader}.`, 'utf8');
  hmac.update(rawBody);
  return hmac.digest('hex');
}

/**
 * Verifies a payment webhook HMAC-SHA256 signature over raw request bytes in constant time,
 * enforcing a 5-minute timestamp skew window and computing payloadSha256.
 */
export function verifyWebhookHmacSignature(params: {
  providerCode?: string;
  timestampHeader: string;
  signatureHeader: string;
  rawBodyBuffer: Buffer;
  nowMs?: number;
  maxSkewSeconds?: number;
}): WebhookVerificationResult {
  const payloadSha256 = Buffer.isBuffer(params.rawBodyBuffer)
    ? hashRawPayloadSha256(params.rawBodyBuffer)
    : '';
  const tsTrimmed = (params.timestampHeader || '').trim();
  const parsedEpochSec = Number(tsTrimmed);
  const eventTimestamp =
    Number.isFinite(parsedEpochSec) && parsedEpochSec > 1_000_000_000
      ? new Date(parsedEpochSec > 1e12 ? parsedEpochSec : parsedEpochSec * 1000)
      : new Date(tsTrimmed);

  if (
    !params.signatureHeader ||
    !tsTrimmed ||
    !Buffer.isBuffer(params.rawBodyBuffer) ||
    Number.isNaN(eventTimestamp.getTime())
  ) {
    return {
      verified: false,
      reason: 'Missing or malformed webhook timestamp or signature header',
      payloadSha256,
      eventTimestamp: new Date(),
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const maxSkewMs = (params.maxSkewSeconds ?? 300) * 1000;
  if (Math.abs(nowMs - eventTimestamp.getTime()) > maxSkewMs) {
    return {
      verified: false,
      reason: 'Webhook timestamp outside allowed 5-minute replay window',
      payloadSha256,
      eventTimestamp,
    };
  }

  const secret = getWebhookSigningSecret(params.providerCode || 'NITYAAYU_PG');
  const expectedHex = computeWebhookHmacSignature(params.rawBodyBuffer, tsTrimmed, secret);
  const rawSig = params.signatureHeader.trim().replace(/^sha256=/i, '');
  if (!/^[0-9a-fA-F]+$/.test(rawSig) || rawSig.length !== expectedHex.length) {
    return {
      verified: false,
      reason: 'Webhook HMAC signature mismatch',
      payloadSha256,
      eventTimestamp,
    };
  }

  const candidateBuf = Buffer.from(rawSig, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (
    candidateBuf.length === 0 ||
    candidateBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(candidateBuf, expectedBuf)
  ) {
    return {
      verified: false,
      reason: 'Webhook HMAC signature mismatch',
      payloadSha256,
      eventTimestamp,
    };
  }

  return {
    verified: true,
    payloadSha256,
    eventTimestamp,
  };
}


