import { z } from 'zod';
import { HomeCareServiceType, HomeCareShiftType } from '@prisma/client';
import { isFutureOrTodayIST } from '../../common/utils/shift-time.util.js';

const indianPincodeRegex = /^[1-9][0-9]{5}$/;
const dateIsoRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createHomeCareBookingSchema = z
  .object({
    serviceType: z.nativeEnum(HomeCareServiceType, {
      errorMap: () => ({ message: 'Invalid service type. Must be STAFF_NURSE, GDA_CAREGIVER, or CRITICAL_CARE_NURSE' }),
    }),
    shiftType: z.nativeEnum(HomeCareShiftType, {
      errorMap: () => ({ message: 'Invalid shift type. Must be MORNING, EVENING, or NIGHT' }),
    }),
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
          return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
        },
        { message: 'Service date is not a valid calendar date' }
      )
      .refine(
        (val) => isFutureOrTodayIST(val),
        { message: 'Service date cannot be in the past' }
      ),
    address: z.string().trim().min(5, 'Address must be at least 5 characters').max(255),
    landmark: z.string().trim().max(150).optional().nullable(),
    city: z.string().trim().min(2, 'City must be at least 2 characters').max(100),
    state: z.string().trim().min(2, 'State must be at least 2 characters').max(100),
    pincode: z
      .string()
      .trim()
      .regex(indianPincodeRegex, { message: 'Pincode must be a valid 6-digit Indian PIN code' }),
    patientNotes: z.string().trim().max(500, 'Patient notes cannot exceed 500 characters').optional().nullable(),
    careRequirements: z.string().trim().max(500, 'Care requirements cannot exceed 500 characters').optional().nullable(),
  })
  .strict();

export const cancelHomeCareBookingSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters')
      .max(300, 'Cancellation reason cannot exceed 300 characters'),
  })
  .strict();

export type CreateHomeCareBookingInputType = z.infer<typeof createHomeCareBookingSchema>;
export type CancelHomeCareBookingInputType = z.infer<typeof cancelHomeCareBookingSchema>;
