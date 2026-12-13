import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';

const shortText = (max: number) => z.string().trim().min(1).max(max);

const investigationSchema = z.object({
  name: shortText(120),
  code: z.string().trim().max(80).optional(),
  instructions: z.string().trim().max(500).optional(),
}).strict();

const medicineSchema = z.object({
  name: shortText(160),
  strength: shortText(80),
  dosageForm: shortText(60),
  dose: shortText(100),
  route: shortText(60),
  frequency: shortText(100),
  duration: shortText(100),
  instructions: z.string().trim().max(600).optional(),
}).strict();

const injectableSchema = z.object({
  name: shortText(160),
  strength: shortText(80),
  dose: shortText(100),
  route: shortText(60),
  frequency: shortText(100),
  duration: shortText(100),
  administrationBy: z.literal('QUALIFIED_HEALTHCARE_PROFESSIONAL'),
  setting: z.string().trim().max(160).optional(),
  instructions: z.string().trim().max(600).optional(),
}).strict();

const followUpSchema = z.object({
  required: z.boolean(),
  reason: z.string().trim().max(500).optional(),
  facilityName: z.string().trim().max(160).optional(),
  facilityAddress: z.string().trim().max(400).optional(),
  appointmentAt: z.string().datetime({ offset: true }).optional(),
}).strict().superRefine((value, context) => {
  if (value.required && !value.reason?.trim()) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['reason'],
      message: 'A reason is required when clinician follow-up is marked as required.',
    });
  }
});

export const prescriptionContentSchema = z.object({
  investigations: z.array(investigationSchema).max(40).default([]),
  medicines: z.array(medicineSchema).max(40).default([]),
  injectables: z.array(injectableSchema).max(20).default([]),
  followUp: followUpSchema,
  advice: z.string().trim().max(4000).default(''),
}).strict();

export const createConsultationEncounterSchema = z.object({
  patientId: z.string().uuid(),
  mode: z.enum(['AUDIO', 'VIDEO', 'IN_CLINIC']),
}).strict();

export const createPrescriptionDraftSchema = z.object({
  encounterId: z.string().uuid(),
  content: prescriptionContentSchema,
}).strict();

export const editPrescriptionDraftSchema = z.object({
  content: prescriptionContentSchema,
  amendmentReason: z.string().trim().min(5).max(500).optional(),
}).strict();

export function parsePrescriptionInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    throw AppError.validation(details[0]?.message || 'Invalid prescription payload', details);
  }
  return parsed.data;
}
