import { ConsentPurpose } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';

export const updateSingleConsentSchema = z
  .object({
    purpose: z.nativeEnum(ConsentPurpose),
    isGranted: z.boolean(),
    consentVersion: z.string().trim().min(1).max(20).default('1.0'),
    withdrawalReason: z.string().trim().max(400).optional(),
    targetUserId: z.string().trim().optional(),
  })
  .strict();

export const createAccountLifecycleRequestSchema = z
  .object({
    requestType: z.enum(['TEMPORARY_DEACTIVATION', 'PERMANENT_DELETION']),
    reason: z.string().trim().min(5, 'Please provide a reason (at least 5 characters)').max(500),
    confirmUnderstandConsequences: z.boolean(),
    targetUserId: z.string().trim().optional(),
  })
  .strict();

export const adminReviewAccountLifecycleRequestSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT', 'PLACE_ON_HOLD']),
    reviewNotes: z.string().trim().min(5).max(500),
  })
  .strict();

export const createDataRightsRequestSchema = z
  .object({
    requestType: z.enum(['DATA_PORTABILITY_COPY', 'DATA_CORRECTION', 'DATA_ERASURE']),
    targetFields: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
    details: z.string().trim().min(5).max(800),
    proposedCorrections: z
      .object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        city: z.string().trim().min(2).max(80).optional(),
        state: z.string().trim().min(2).max(80).optional(),
        pincode: z
          .string()
          .trim()
          .regex(/^[1-9][0-9]{5}$/, 'Invalid 6-digit Indian PIN code')
          .optional(),
      })
      .strict()
      .optional(),
    targetUserId: z.string().trim().optional(),
  })
  .strict();

export const createPrivacyGrievanceSchema = z
  .object({
    category: z.enum([
      'CONSENT_AND_DATA_SHARING',
      'ACCOUNT_DELETION_OR_RETENTION',
      'INACCURATE_PERSONAL_OR_CLINICAL_DATA',
      'UNAUTHORIZED_ACCESS_CONCERN',
      'BILLING_OR_PAYMENT_PRIVACY',
      'OTHER_PRIVACY_GRIEVANCE',
    ]),
    subject: z.string().trim().min(4).max(140),
    description: z.string().trim().min(10).max(1200),
    preferredContactMobile: z
      .string()
      .trim()
      .regex(/^[6-9][0-9]{9}$/, 'Must be a valid 10-digit Indian mobile number')
      .optional(),
  })
  .strict();

export const adminReviewPrivacyGrievanceSchema = z
  .object({
    status: z.enum(['IN_REVIEW', 'RESOLVED']),
    resolutionNotes: z.string().trim().min(5).max(1000),
  })
  .strict();

export function parseOrThrowValidation<T>(schema: z.ZodType<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const fieldErrors = parsed.error.issues.map((i) => ({
      field: i.path.join('.') || 'payload',
      message: i.message,
    }));
    throw AppError.validation(
      'Invalid privacy or data-rights request input',
      fieldErrors
    );
  }
  return parsed.data;
}
