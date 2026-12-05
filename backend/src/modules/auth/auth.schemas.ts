import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { UserRole } from '../../common/types/roles.enum.js';

const INDIAN_MOBILE_REGEX = /^[6-9][0-9]{9}$/;

export const registerZodSchema = z
  .object({
    mobile: z
      .string()
      .trim()
      .regex(INDIAN_MOBILE_REGEX, 'Mobile number must be a valid 10-digit Indian mobile number'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long')
      .max(128, 'Password must not exceed 128 characters')
      .refine(
        (val) => /[A-Za-z]/.test(val) && /[0-9]/.test(val),
        'Password must contain at least one letter and one number'
      ),
    fullName: z
      .string()
      .trim()
      .min(2, 'fullName must be at least 2 characters')
      .max(120, 'fullName must not exceed 120 characters'),
    role: z.nativeEnum(UserRole).optional(),
    postalCode: z.string().trim().regex(/^\\d{6}$/, 'Postal code must be exactly 6 digits').optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if ((input.role ?? UserRole.PATIENT) === UserRole.PATIENT && input.postalCode !== '321611') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postalCode'], message: 'NityaAyu is currently available only in Todabhim (PIN 321611).' });
    }
  });

export const loginZodSchema = z
  .object({
    mobile: z
      .string()
      .trim()
      .regex(INDIAN_MOBILE_REGEX, 'Mobile number must be a valid 10-digit Indian mobile number'),
    password: z
      .string()
      .min(1, 'Password is required')
      .max(128, 'Password must not exceed 128 characters'),
  })
  .strict();

export interface RegisterInput {
  mobile: string;
  password: string;
  fullName: string;
  role?: UserRole;
  postalCode?: string;
}
export const RegisterInput = {};

export interface LoginInput {
  mobile: string;
  password: string;
}
export const LoginInput = {};

export function validateRegisterInput(raw: unknown): RegisterInput {
  const parsed = registerZodSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join('; ');
    throw AppError.validation(message || 'Invalid registration payload', parsed.error.issues);
  }
  return parsed.data;
}

export function validateLoginInput(raw: unknown): LoginInput {
  const parsed = loginZodSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join('; ');
    throw AppError.validation(message || 'Invalid login payload', parsed.error.issues);
  }
  return parsed.data;
}

export const changePasswordZodSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Current password is required')
      .max(128, 'Current password must not exceed 128 characters'),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters long')
      .max(128, 'New password must not exceed 128 characters')
      .refine(
        (val) => /[A-Za-z]/.test(val) && /[0-9]/.test(val),
        'New password must contain at least one letter and one number'
      ),
  })
  .strict();

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}
export const ChangePasswordInput = {};

export function validateChangePasswordInput(raw: unknown): ChangePasswordInput {
  const parsed = changePasswordZodSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join('; ');
    throw AppError.validation(message || 'Invalid password change payload', parsed.error.issues);
  }
  return parsed.data;
}

