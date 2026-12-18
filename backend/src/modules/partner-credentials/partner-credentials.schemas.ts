import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';
import { env } from '../../config/env.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}

export const ALLOWED_PARTNER_CREDENTIAL_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;

export const PARTNER_CREDENTIAL_UPLOAD_MAX_BYTES = Math.min(
  env.MEDICAL_RECORD_MAX_UPLOAD_BYTES,
  10 * 1024 * 1024
);

export const PARTNER_CREDENTIAL_TYPES = [
  'PHARMACY_RETAIL_DRUG_LICENSE',
  'PHARMACIST_REGISTRATION_CERTIFICATE',
  'PHARMACIST_DECLARATION',
  'PHARMACY_PREMISES_PROOF',
  'DELIVERY_IDENTITY_PROOF',
  'DELIVERY_ADDRESS_PROOF',
  'OTHER',
] as const;

const credentialUploadSchema = z.object({
  credentialType: z.enum(PARTNER_CREDENTIAL_TYPES),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(ALLOWED_PARTNER_CREDENTIAL_MIME_TYPES),
  fileContentBase64: z.string().trim().min(8),
  expiresAt: z.string().datetime().optional().nullable(),
});

export type PartnerCredentialUploadInput = z.infer<typeof credentialUploadSchema>;

export function parsePartnerCredentialUpload(payload: unknown): PartnerCredentialUploadInput {
  const parsed = credentialUploadSchema.safeParse(payload);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      details[0]?.message || 'Invalid partner credential upload.',
      422,
      details
    );
  }

  if (parsed.data.expiresAt && new Date(parsed.data.expiresAt).getTime() <= Date.now()) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Credential expiry date must be in the future.',
      422
    );
  }

  return parsed.data;
}

/** Safe display filename only. Storage object names must use opaque IDs, never this value. */
export function sanitizePartnerCredentialFileName(
  rawFileName: string,
  mimeType: (typeof ALLOWED_PARTNER_CREDENTIAL_MIME_TYPES)[number]
): string {
  const leaf = rawFileName.split(/[\\/]/).pop() || 'credential';
  if (/[.](exe|sh|bat|cmd|js|mjs|cjs|ts|html?|svg|php|py|rb|pl|jar|apk|msi|dll|scr)([.]|$)/i.test(leaf)) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Executable or script file extensions are not allowed.',
      422
    );
  }
  const extension = mimeType === 'application/pdf' ? '.pdf' : mimeType === 'image/png' ? '.png' : '.jpg';
  const base = leaf
    .replace(/[.](pdf|png|jpe?g)$/i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[.]+|[.]+$/g, '')
    .slice(0, 80);
  return (base || 'credential') + extension;
}

export function decodeAndVerifyPartnerCredential(
  fileContentBase64: string,
  mimeType: (typeof ALLOWED_PARTNER_CREDENTIAL_MIME_TYPES)[number]
): { fileBuffer: Buffer; fileSizeBytes: number; checksumSha256: string } {
  const base64 = fileContentBase64
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Invalid base64 credential file.', 422);
  }

  const fileBuffer = Buffer.from(base64, 'base64');
  if (fileBuffer.toString('base64') !== base64) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Malformed base64 credential file.', 422);
  }
  if (fileBuffer.length === 0 || fileBuffer.length > PARTNER_CREDENTIAL_UPLOAD_MAX_BYTES) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Credential file exceeds the allowed upload size.',
      422
    );
  }

  const valid =
    mimeType === 'application/pdf'
      ? fileBuffer.subarray(0, 5).toString('ascii') === '%PDF-'
      : mimeType === 'image/png'
        ? fileBuffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        : fileBuffer.length >= 3 && fileBuffer[0] === 0xff && fileBuffer[1] === 0xd8 && fileBuffer[2] === 0xff;

  if (!valid) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Credential file signature does not match its declared file type.',
      422
    );
  }

  return {
    fileBuffer,
    fileSizeBytes: fileBuffer.length,
    checksumSha256: crypto.createHash('sha256').update(fileBuffer).digest('hex'),
  };
}
