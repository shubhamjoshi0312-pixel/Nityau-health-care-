import { z } from 'zod';

export const createAssignmentSchema = z
  .object({
    bookingId: z
      .string({ required_error: 'bookingId is required' })
      .min(1, 'bookingId cannot be empty'),
    staffUserId: z
      .string({ required_error: 'staffUserId is required' })
      .min(1, 'staffUserId cannot be empty'),
    availabilityId: z.string().optional(),
  })
  .strict({
    message: 'Unexpected fields rejected. Protected fields cannot be injected.',
  });

export const rejectAssignmentSchema = z
  .object({
    rejectionReason: z
      .string({ required_error: 'rejectionReason is required' })
      .trim()
      .min(3, 'Rejection reason must be at least 3 characters')
      .max(300, 'Rejection reason cannot exceed 300 characters'),
  })
  .strict({
    message: 'Unexpected fields rejected.',
  });

export const matchingParamsSchema = z
  .object({
    bookingId: z.string().min(1, 'bookingId is required'),
  })
  .strict();

export const assignmentIdParamsSchema = z
  .object({
    id: z.string().min(1, 'assignment ID is required'),
  })
  .strict();
