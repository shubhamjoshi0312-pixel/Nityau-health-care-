import { z } from 'zod';
import { HomeCareServiceType, HomeCareShiftType } from '@prisma/client';
import { isFutureOrTodayIST } from '../../common/utils/shift-time.util.js';

const dateIsoRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createStaffAvailabilitySchema = z
  .object({
    serviceDate: z
      .string()
      .trim()
      .regex(dateIsoRegex, { message: 'Service date must be in YYYY-MM-DD format' })
      .refine(
        (val) => {
          const parts = val.split('-');
          const year = parseInt(parts[0], 10);
          const month = parseInt(parts[1], 10);
          const day = parseInt(parts[2], 10);
          const d = new Date(Date.UTC(year, month - 1, day));
          return (
            d.getUTCFullYear() === year &&
            d.getUTCMonth() === month - 1 &&
            d.getUTCDate() === day
          );
        },
        { message: 'Service date is not a valid calendar date' }
      )
      .refine(
        (val) => isFutureOrTodayIST(val),
        { message: 'Service date cannot be in the past' }
      ),
    shiftType: z.nativeEnum(HomeCareShiftType, {
      errorMap: () => ({ message: 'Invalid shift type. Must be MORNING, EVENING, or NIGHT' }),
    }),
    serviceType: z.nativeEnum(HomeCareServiceType, {
      errorMap: () => ({
        message: 'Invalid service capability. Must be STAFF_NURSE, GDA_CAREGIVER, or CRITICAL_CARE_NURSE',
      }),
    }),
  })
  .strict();

export const cancelStaffAvailabilitySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters')
      .max(300, 'Cancellation reason cannot exceed 300 characters'),
  })
  .strict();

export type CreateStaffAvailabilityInputType = z.infer<typeof createStaffAvailabilitySchema>;
export type CancelStaffAvailabilityInputType = z.infer<typeof cancelStaffAvailabilitySchema>;
