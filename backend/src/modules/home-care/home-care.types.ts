import { HomeCareBookingStatus, HomeCareServiceType, HomeCareShiftType } from '@prisma/client';

export interface CreateHomeCareBookingInput {
  serviceType: HomeCareServiceType;
  shiftType: HomeCareShiftType;
  serviceDate: string; // YYYY-MM-DD
  address: string;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
  patientNotes?: string | null;
  careRequirements?: string | null;
}
export const CreateHomeCareBookingInput = {};

export interface CancelHomeCareBookingInput {
  reason: string;
}
export const CancelHomeCareBookingInput = {};

export interface HomeCareBookingResponse {
  id: string;
  bookingReference: string;
  patientId: string;
  serviceType: HomeCareServiceType;
  serviceTypeLabel: string;
  shiftType: HomeCareShiftType;
  shiftTypeLabel: string;
  serviceDate: string; // YYYY-MM-DD
  startDateTime: string; // ISO 8601 UTC
  endDateTime: string; // ISO 8601 UTC
  shiftDisplay: {
    startTime: string;
    endTime: string;
    durationHours: number;
  };
  address: {
    line: string;
    landmark?: string | null;
    city: string;
    state: string;
    pincode: string;
  };
  patientNotes?: string | null;
  careRequirements?: string | null;
  status: HomeCareBookingStatus;
  statusLabel: string;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  isCancellable: boolean;
  createdAt: string;
  updatedAt: string;
}
export const HomeCareBookingResponse = {};
