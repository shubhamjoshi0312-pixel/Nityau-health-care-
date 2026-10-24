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
  })
  .strict();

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
