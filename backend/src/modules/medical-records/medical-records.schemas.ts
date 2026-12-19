import crypto from 'node:crypto';
import { MedicalDocumentCategory, MedicalDocumentSourceType } from '@prisma/client';
import { z } from 'zod';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';
import { env } from '../../config/env.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}

export const ALLOWED_MEDICAL_RECORD_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;

export type AllowedMedicalRecordMimeType =
  (typeof ALLOWED_MEDICAL_RECORD_MIME_TYPES)[number];

const FORBIDDEN_DOUBLE_EXTENSION_PATTERN =
  /\.(exe|sh|bat|cmd|js|mjs|cjs|ts|html|htm|svg|php|py|rb|pl|jar|apk|msi|dll|scr)(\.|$)/i;

export const MEDICAL_DOCUMENT_CATEGORIES = [
  MedicalDocumentCategory.PRESCRIPTION,
  MedicalDocumentCategory.DISCHARGE_SUMMARY,
  MedicalDocumentCategory.DIAGNOSTIC_REPORT,
  MedicalDocumentCategory.LAB_REPORT,
  MedicalDocumentCategory.IMAGING_SCAN,
  MedicalDocumentCategory.VACCINATION_RECORD,
  MedicalDocumentCategory.OTHER,
] as const;

export const MEDICAL_DOCUMENT_SOURCES = [
  MedicalDocumentSourceType.PATIENT_UPLOADED,
  MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
] as const;

export const uploadPatientMedicalRecordSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Document title must be at least 2 characters')
    .max(160, 'Document title must not exceed 160 characters'),
  category: z.nativeEnum(MedicalDocumentCategory),
  hospitalOrLabName: z
    .string()
    .trim()
    .max(160, 'Hospital or lab name must not exceed 160 characters')
    .optional()
    .nullable(),
  doctorName: z
    .string()
    .trim()
    .max(120, 'Doctor name must not exceed 120 characters')
    .optional()
    .nullable(),
  reportDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}/, 'reportDate must be a valid YYYY-MM-DD or ISO date'),
  notes: z
    .string()
    .trim()
    .max(1000, 'Notes must not exceed 1000 characters')
    .optional()
    .nullable(),
  fileName: z
    .string()
    .trim()
    .min(1, 'File name is required')
    .max(200, 'File name must not exceed 200 characters'),
  mimeType: z.enum(ALLOWED_MEDICAL_RECORD_MIME_TYPES, { message: 'Unsupported file type. Only PDF (application/pdf), PNG (image/png), and JPEG (image/jpeg) medical documents are permitted.' }),
  fileContentBase64: z
    .string()
    .trim()
    .min(8, 'File content is required'),
  grantCareRecordConsent: z.boolean().optional(),
});

export const LAB_SAMPLE_STATUSES = [
  'SAMPLE_COLLECTED',
  'RECEIVED_AT_LAB',
  'PROCESSING',
  'REPORT_READY',
  'RECOLLECTION_REQUIRED',
  'REJECTED',
] as const;

export type LabSampleStatusType = (typeof LAB_SAMPLE_STATUSES)[number];

export const LAB_SAMPLE_TYPES = [
  'BLOOD',
  'URINE',
  'SWAB',
  'STOOL',
  'SPUTUM',
  'BIOPSY',
  'OTHER',
] as const;

export type LabSampleTypeValue = (typeof LAB_SAMPLE_TYPES)[number];

export const updateLabSampleStatusSchema = z.object({
  sampleType: z.enum(LAB_SAMPLE_TYPES).optional(),
  sampleBarcode: z.string().trim().min(4).max(64).regex(/^[A-Za-z0-9._-]+$/).optional().nullable(),
  status: z.enum(LAB_SAMPLE_STATUSES),
  reason: z.string().trim().max(400).optional().nullable(),
  collectionMode: z.enum(['HOME_COLLECTION', 'LAB_WALK_IN']).optional(),
  collectorName: z.string().trim().max(120).optional().nullable(),
  collectorMobile: z.string().trim().regex(/^[6-9][0-9]{9}$/).optional().nullable(),
  collectorPhone: z.string().trim().regex(/^[6-9][0-9]{9}$/).optional().nullable(),
  collectionAddress: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
}).superRefine((data, ctx) => {
  if (data.status === 'SAMPLE_COLLECTED' && (data.collectionMode ?? 'HOME_COLLECTION') === 'HOME_COLLECTION') {
    if (!data.collectorName || data.collectorName.trim().length < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['collectorName'], message: 'Collector name is required for home sample collection.' });
    }
    if (!data.collectorMobile && !data.collectorPhone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['collectorMobile'], message: 'A valid collector mobile number is required for home sample collection.' });
    }
    if (!data.collectionAddress || data.collectionAddress.trim().length < 5) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['collectionAddress'], message: 'A complete collection address is required for home sample collection.' });
    }
  }
  if (
    (data.status === 'RECOLLECTION_REQUIRED' || data.status === 'REJECTED') &&
    (!data.reason || data.reason.trim().length < 5)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['reason'],
      message: 'A clinical reason of at least 5 characters is required for recollection or rejection.',
    });
  }
});

export const listLabPartnerDashboardQuerySchema = z.object({
  bookingStatus: z.string().trim().max(80).optional(),
  sampleStatus: z.enum(LAB_SAMPLE_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
});

export const uploadLabPartnerReportSchema = z.object({
  bookingId: z.string().uuid('bookingId must be a valid UUID'),
  patientId: z.string().trim().optional(),
  title: z
    .string()
    .trim()
    .min(2, 'Report title must be at least 2 characters')
    .max(160, 'Report title must not exceed 160 characters'),
  category: z
    .nativeEnum(MedicalDocumentCategory)
    .optional()
    .default(MedicalDocumentCategory.LAB_REPORT),
  doctorName: z
    .string()
    .trim()
    .max(120, 'Doctor/Pathologist name must not exceed 120 characters')
    .optional()
    .nullable(),
  reportDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}/, 'reportDate must be a valid YYYY-MM-DD or ISO date'),
  notes: z
    .string()
    .trim()
    .max(1000, 'Clinical notes must not exceed 1000 characters')
    .optional()
    .nullable(),
  fileName: z
    .string()
    .trim()
    .min(1, 'File name is required')
    .max(200, 'File name must not exceed 200 characters'),
  mimeType: z.enum(ALLOWED_MEDICAL_RECORD_MIME_TYPES, { message: 'Unsupported file type. Only PDF (application/pdf), PNG (image/png), and JPEG (image/jpeg) lab reports are permitted.' }),
  fileContentBase64: z
    .string()
    .trim()
    .min(8, 'Lab report file content is required'),
  sampleBarcode: z.string().trim().min(4).max(64).regex(/^[A-Za-z0-9._-]+$/).optional().nullable(),
  sampleType: z.enum(LAB_SAMPLE_TYPES).optional().nullable(),
});

export const createMedicalDocumentShareSchema = z.object({
  recipientPartnerProfileId: z
    .string()
    .uuid('recipientPartnerProfileId must be a valid UUID'),
  purpose: z
    .string()
    .trim()
    .min(3, 'Sharing purpose must be at least 3 characters')
    .max(300, 'Sharing purpose must not exceed 300 characters'),
  expiresInHours: z
    .number()
    .int()
    .min(1, 'Share expiry must be at least 1 hour')
    .max(720, 'Share expiry cannot exceed 720 hours (30 days)')
    .optional()
    .default(72),
  explicitConsentConfirmed: z.literal(true, { message: 'Explicit patient consent confirmation (explicitConsentConfirmed: true) is required before sharing medical records.' }),
});

export const listPatientMedicalRecordsQuerySchema = z.object({
  category: z.nativeEnum(MedicalDocumentCategory).optional(),
  sourceType: z.nativeEnum(MedicalDocumentSourceType).optional(),
  fromDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'fromDate must be YYYY-MM-DD')
    .optional(),
  toDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'toDate must be YYYY-MM-DD')
    .optional(),
  search: z.string().trim().max(120).optional(),
});

export const revokeGoogleDriveStorageSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Revocation reason must be at least 3 characters')
    .max(240, 'Revocation reason must not exceed 240 characters'),
});

export function parseOrThrowMedicalValidation<T>(
  schema: z.ZodType<T>,
  payload: unknown
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      details[0]?.message || 'Invalid medical record request payload',
      422,
      details
    );
  }
  return parsed.data;
}

/**
 * Sanitizes an untrusted filename, blocks executable/script double extensions,
 * and enforces the canonical extension matching the verified MIME type.
 */
export function sanitizeMedicalFileName(
  rawFileName: string,
  mimeType: AllowedMedicalRecordMimeType
): string {
  const strippedPath = rawFileName
    .replace(/\\/g, '/')
    .split('/')
    .pop() || 'medical_report';

  if (FORBIDDEN_DOUBLE_EXTENSION_PATTERN.test(strippedPath)) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Executable, script, or unsafe file extensions are strictly prohibited.',
      422
    );
  }

  const expectedExt =
    mimeType === 'application/pdf'
      ? '.pdf'
      : mimeType === 'image/png'
        ? '.png'
        : '.jpg';

  const withoutExt = strippedPath
    .replace(/\.(pdf|png|jpe?g)$/i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 96);

  const safeBase = withoutExt || 'medical_report';
  return `${safeBase}${expectedExt}`;
}

/**
 * Decodes base64 file content (stripping optional data URL prefix), enforces
 * byte-size bounds, verifies binary magic-byte signatures against declared MIME type,
 * and computes SHA-256 checksum.
 */
export function decodeAndVerifyMedicalFileBytes(
  fileContentBase64: string,
  mimeType: AllowedMedicalRecordMimeType
): {
  fileBuffer: Buffer;
  fileSizeBytes: number;
  checksumSha256: string;
} {
  const cleanedBase64 = fileContentBase64
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');

  if (!cleanedBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Invalid base64 encoding in medical document upload.',
      422
    );
  }

  const fileBuffer = Buffer.from(cleanedBase64, 'base64');
  const fileSizeBytes = fileBuffer.byteLength;
  const maxBytes = env.MEDICAL_RECORD_MAX_UPLOAD_BYTES;

  if (fileSizeBytes <= 0) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Uploaded medical document is empty (0 bytes).',
      422
    );
  }

  if (fileSizeBytes > maxBytes) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      `Uploaded file exceeds the maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      422
    );
  }

  // Verify binary magic bytes match the declared MIME type
  if (mimeType === 'application/pdf') {
    // PDF files must start with "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
    const header = fileBuffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'File signature verification failed: file content is not a valid PDF document (%PDF- magic header missing).',
        422
      );
    }
  } else if (mimeType === 'image/png') {
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (
      fileBuffer.byteLength < 8 ||
      !fileBuffer.subarray(0, 8).equals(pngSignature)
    ) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'File signature verification failed: file content is not a valid PNG image.',
        422
      );
    }
  } else if (mimeType === 'image/jpeg') {
    // JPEG magic bytes: FF D8 FF
    if (
      fileBuffer.byteLength < 3 ||
      fileBuffer[0] !== 0xff ||
      fileBuffer[1] !== 0xd8 ||
      fileBuffer[2] !== 0xff
    ) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'File signature verification failed: file content is not a valid JPEG image.',
        422
      );
    }
  }

  const checksumSha256 = crypto
    .createHash('sha256')
    .update(fileBuffer)
    .digest('hex');

  return {
    fileBuffer,
    fileSizeBytes,
    checksumSha256,
  };
}

export const createLabStaffMembershipSchema = z.object({
  staffUserId: z.string().uuid().optional(),
  staffMobile: z.string().trim().regex(/^[6-9]\d{9}$/).optional(),
}).refine((input) => Boolean(input.staffUserId) !== Boolean(input.staffMobile), {
  message: 'Provide exactly one registered collector user ID or 10-digit mobile number.',
});

export const assignLabCollectorSchema = z.object({
  staffMembershipId: z.string().uuid(),
});

export const collectorSpecimenScanSchema = z.object({
  barcode: z.string().trim().min(6).max(64).regex(/^[A-Za-z0-9_-]+$/),
  specimenType: z.enum(['EDTA', 'SERUM', 'FLUORIDE', 'URINE', 'OTHER']),
  testServiceCatalogId: z.string().uuid().optional(),
}).strict();

export const collectorLiveAvailabilitySchema = z.object({
  status: z.enum(['ONLINE', 'BUSY', 'OFFLINE']),
  servicePinCodes: z.array(z.string().trim().regex(/^[1-9]\d{5}$/)).min(1).max(30),
  serviceRadiusKm: z.number().int().min(1).max(100).default(10),
  etaMinutes: z.number().int().min(1).max(240).optional(),
}).strict();

export const collectorAssignmentDecisionSchema = z.object({
  accept: z.boolean(),
});

export const collectorLocationUpdateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(10000).optional(),
  consentConfirmed: z.literal(true),
});

export const patientCollectorLocationConsentSchema = z.object({
  granted: z.boolean(),
  consentVersion: z.string().trim().min(1).max(20).default('1.0'),
});

export const collectorAssignmentStatusSchema = z.object({
  status: z.enum(['EN_ROUTE', 'ARRIVED']),
});

export const collectorPickupOtpVerificationSchema = z.object({
  otp: z.string().regex(/^\d{4}$/, 'Pickup verification code must be exactly 4 digits.'),
});

export const collectorLocationConsentSchema = z.object({
  granted: z.boolean(),
  consentVersion: z.string().trim().min(1).max(20).default('1.0'),
});


export const patientPickupLocationUpdateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(10000).optional(),
  consentConfirmed: z.literal(true),
});
