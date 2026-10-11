import { z } from 'zod';

export const verifyOtpSchema = z
  .object({
    otp: z
      .string({ required_error: 'OTP is required' })
      .trim()
      .regex(/^\d{6}$/, 'OTP must be exactly a 6-digit numeric code'),
  })
  .strict({
    message: 'Unexpected fields rejected. Protected fields cannot be injected.',
  });

export const attendanceAssignmentParamsSchema = z
  .object({
    id: z.string().min(1, 'Assignment ID is required'),
  })
  .strict();

export const patientBookingParamsSchema = z
  .object({
    id: z.string().min(1, 'Booking ID is required'),
  })
  .strict();
