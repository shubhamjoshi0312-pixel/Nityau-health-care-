import { z } from 'zod';

export enum HomeCareShiftSummaryStatus {
  SUBMITTED = 'SUBMITTED',
  FINALIZED = 'FINALIZED',
}

export const staffAssignmentParamsSchema = z.object({
  id: z
    .string()
    .min(1, 'Assignment ID is required')
    .max(100, 'Assignment ID is too long'),
});

export const patientBookingParamsSchema = z.object({
  id: z
    .string()
    .min(1, 'Booking ID is required')
    .max(100, 'Booking ID is too long'),
});

export const createHomeCareShiftSummarySchema = z
  .object({
    summary: z
      .string()
      .min(5, 'Summary must be at least 5 characters')
      .max(2000, 'Summary cannot exceed 2000 characters'),
    handoverNotes: z
      .string()
      .max(2000, 'Handover notes cannot exceed 2000 characters')
      .optional(),
    serviceHighlights: z
      .string()
      .max(1000, 'Service highlights cannot exceed 1000 characters')
      .optional(),
    pendingItems: z
      .string()
      .max(1000, 'Pending items cannot exceed 1000 characters')
      .optional(),
  })
  .strict();

export const finalizeHomeCareShiftSummarySchema = z
  .object({})
  .strict();
