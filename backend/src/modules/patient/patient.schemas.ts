import { z } from 'zod';
import { Gender, BloodGroup } from '@prisma/client';

const indianMobileRegex = /^(\+91[\-\s]?)?[6-9]\d{9}$/;
const indianPincodeRegex = /^[1-9][0-9]{5}$/;

const bloodGroupInputSchema = z
  .string()
  .transform((val) => {
    const normalized = val.trim().toUpperCase();
    const map: Record<string, BloodGroup> = {
      'A+': BloodGroup.A_POSITIVE,
      'A_POSITIVE': BloodGroup.A_POSITIVE,
      'A-': BloodGroup.A_NEGATIVE,
      'A_NEGATIVE': BloodGroup.A_NEGATIVE,
      'B+': BloodGroup.B_POSITIVE,
      'B_POSITIVE': BloodGroup.B_POSITIVE,
      'B-': BloodGroup.B_NEGATIVE,
      'B_NEGATIVE': BloodGroup.B_NEGATIVE,
      'AB+': BloodGroup.AB_POSITIVE,
      'AB_POSITIVE': BloodGroup.AB_POSITIVE,
      'AB-': BloodGroup.AB_NEGATIVE,
      'AB_NEGATIVE': BloodGroup.AB_NEGATIVE,
      'O+': BloodGroup.O_POSITIVE,
      'O_POSITIVE': BloodGroup.O_POSITIVE,
      'O-': BloodGroup.O_NEGATIVE,
      'O_NEGATIVE': BloodGroup.O_NEGATIVE,
      'UNKNOWN': BloodGroup.UNKNOWN,
      'NOT_SPECIFIED': BloodGroup.NOT_SPECIFIED,
    };
    return map[normalized] ?? BloodGroup.UNKNOWN;
  })
  .pipe(z.nativeEnum(BloodGroup));

export const emergencyContactSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
    relationship: z.string().trim().min(2, 'Relationship must be at least 2 characters').max(50),
    mobile: z
      .string()
      .trim()
      .refine((val) => indianMobileRegex.test(val), {
        message: 'Emergency contact mobile must be a valid 10-digit Indian phone number',
      })
      .transform((val) => {
        const digits = val.replace(/\D/g, '');
        return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
      }),
    priority: z.number().int().min(1).max(5).default(1),
    isActive: z.boolean().default(true),
  })
  .strict();

export const allergyRecordSchema = z
  .object({
    allergen: z.string().trim().min(2, 'Allergen name must be at least 2 characters').max(100),
    reaction: z.string().trim().max(255).optional(),
    severity: z.enum(['UNKNOWN', 'MILD', 'MODERATE', 'SEVERE']).default('UNKNOWN'),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const importantMedicalInfoSchema = z
  .object({
    conditions: z.array(z.string().trim().max(100)).max(20).default([]),
    surgeries: z.array(z.string().trim().max(100)).max(20).default([]),
    implants: z.array(z.string().trim().max(100)).max(10).default([]),
    alerts: z.array(z.string().trim().max(200)).max(10).default([]),
  })
  .strict();

export const updatePatientProfileSchema = z
  .object({
    firstName: z.string().trim().min(1, 'First name cannot be empty').max(50).optional(),
    middleName: z.string().trim().max(50).optional().nullable(),
    lastName: z.string().trim().min(1, 'Last name cannot be empty').max(50).optional(),
    dateOfBirth: z
      .string()
      .optional()
      .nullable()
      .refine(
        (val) => {
          if (!val) return true;
          const d = new Date(val);
          if (isNaN(d.getTime())) return false;
          const now = new Date();
          const minDate = new Date(now.getFullYear() - 130, now.getMonth(), now.getDate());
          return d <= now && d >= minDate;
        },
        { message: 'Date of birth must be a valid past date within the last 130 years' }
      ),
    gender: z.nativeEnum(Gender).optional(),
    bloodGroup: bloodGroupInputSchema.optional(),
    addressLine1: z.string().trim().max(255).optional().nullable(),
    addressLine2: z.string().trim().max(255).optional().nullable(),
    city: z.string().trim().min(2).max(100).optional().nullable(),
    state: z.string().trim().min(2).max(100).optional().nullable(),
    pincode: z
      .string()
      .trim()
      .refine((val) => indianPincodeRegex.test(val), {
        message: 'Pincode must be a valid 6-digit Indian PIN code',
      })
      .optional()
      .nullable(),
    emergencyContacts: z.array(emergencyContactSchema).max(5).optional(),
    allergies: z.array(allergyRecordSchema).max(20).optional(),
    importantMedicalInfo: importantMedicalInfoSchema.optional(),
    preferredLanguage: z.enum(['en', 'hi']).optional(),
  })
  .strict();

export type UpdatePatientProfileInput = z.infer<typeof updatePatientProfileSchema>;
