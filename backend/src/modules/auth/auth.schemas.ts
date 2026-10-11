import { z } from 'zod';
import { UserRole } from '../../common/types/roles.enum.js';

// Clean and normalize 10-digit mobile number format
const indianMobileRegex = /^(\+91[\-\s]?)?[6-9]\d{9}$/;

export const requestOtpSchema = z.object({
  mobile: z
    .string({ required_error: 'Mobile number is required' })
    .trim()
    .refine((val) => indianMobileRegex.test(val), {
      message: 'Please enter a valid 10-digit Indian mobile number (e.g., 9876543210 or +919876543210)',
    })
    .transform((val) => {
      // Normalize to 10 digits without prefix
      const digits = val.replace(/\D/g, '');
      return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    }),
  role: z.nativeEnum(UserRole).optional().default(UserRole.PATIENT),
});

export const verifyOtpSchema = z.object({
  mobile: z
    .string({ required_error: 'Mobile number is required' })
    .trim()
    .transform((val) => {
      const digits = val.replace(/\D/g, '');
      return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    })
    .refine((val) => /^[6-9]\d{9}$/.test(val), {
      message: 'Invalid mobile number format',
    }),
  otp: z
    .string({ required_error: 'OTP is required' })
    .trim()
    .length(6, { message: 'OTP must be exactly 6 numeric digits' })
    .regex(/^\d{6}$/, { message: 'OTP must contain only digits' }),
});

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
