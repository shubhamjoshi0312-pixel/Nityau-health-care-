import {
  HomeCareServiceType,
  HomeCareShiftType,
  StaffAvailabilityStatus,
} from '@prisma/client';

export interface CreateStaffAvailabilityInput {
  serviceDate: string; // YYYY-MM-DD
  shiftType: HomeCareShiftType;
  serviceType: HomeCareServiceType;
}
export const CreateStaffAvailabilityInput = {};

export interface CancelStaffAvailabilityInput {
  reason: string;
}
export const CancelStaffAvailabilityInput = {};

export interface StaffAvailabilityResponse {
  id: string;
  userId: string;
  professionalId: string | null;
  serviceType: HomeCareServiceType;
  serviceTypeLabel: string;
  shiftType: HomeCareShiftType;
  shiftTypeLabel: string;
  serviceDate: string;
  startDateTime: string;
  endDateTime: string;
  shiftDisplay: {
    startTime: string;
    endTime: string;
    durationHours: number;
  };
  status: StaffAvailabilityStatus;
  statusLabel: string;
  cancellationReason: string | null;
  cancelledAt: string | null;
  isCancellable: boolean;
  createdAt: string;
  updatedAt: string;
}
export const StaffAvailabilityResponse = {};
