import { z } from 'zod';
import {
  HomeCareTaskCategory,
  HomeCareTaskPriority,
  HomeCareTaskStatus,
} from '@prisma/client';

export const staffAssignmentParamsSchema = z.object({
  id: z
    .string()
    .min(1, 'Assignment ID is required')
    .max(100, 'Assignment ID is too long'),
});

export const staffAssignmentTaskParamsSchema = z.object({
  id: z
    .string()
    .min(1, 'Assignment ID is required')
    .max(100, 'Assignment ID is too long'),
  taskId: z
    .string()
    .min(1, 'Task ID is required')
    .max(100, 'Task ID is too long'),
});

export const patientBookingParamsSchema = z.object({
  id: z
    .string()
    .min(1, 'Booking ID is required')
    .max(100, 'Booking ID is too long'),
});

export const createCareTaskSchema = z
  .object({
    title: z
      .string()
      .min(3, 'Task title must be at least 3 characters')
      .max(150, 'Task title cannot exceed 150 characters'),
    description: z
      .string()
      .max(1000, 'Description cannot exceed 1000 characters')
      .optional(),
    category: z
      .nativeEnum(HomeCareTaskCategory, {
        errorMap: () => ({ message: 'Invalid care task category' }),
      })
      .optional(),
    priority: z
      .nativeEnum(HomeCareTaskPriority, {
        errorMap: () => ({ message: 'Invalid care task priority' }),
      })
      .optional(),
    requiresNurse: z.boolean().optional(),
    scheduledTime: z
      .string()
      .max(20, 'Scheduled time string is too long')
      .optional(),
  })
  .strict();

export const updateCareTaskStatusSchema = z
  .object({
    status: z.nativeEnum(HomeCareTaskStatus, {
      errorMap: () => ({ message: 'Invalid care task status' }),
    }),
    completionNotes: z
      .string()
      .max(1000, 'Completion notes cannot exceed 1000 characters')
      .optional(),
    skippedReason: z
      .string()
      .max(300, 'Skipped reason cannot exceed 300 characters')
      .optional(),
  })
  .strict();

export const completeCareTaskSchema = z
  .object({
    completionNotes: z
      .string()
      .max(1000, 'Completion notes cannot exceed 1000 characters')
      .optional(),
  })
  .strict();

export const skipCareTaskSchema = z
  .object({
    skippedReason: z
      .string()
      .min(3, 'Reason for skipping must be at least 3 characters')
      .max(300, 'Reason cannot exceed 300 characters'),
  })
  .strict();
