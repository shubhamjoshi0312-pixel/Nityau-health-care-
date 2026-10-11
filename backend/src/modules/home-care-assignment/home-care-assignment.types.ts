import {
  HomeCareAssignmentStatus,
  HomeCareServiceType,
  HomeCareShiftType,
} from '@prisma/client';

export interface CreateAssignmentInput {
  bookingId: string;
  staffUserId: string;
  availabilityId?: string;
}

export interface RejectAssignmentInput {
  rejectionReason: string;
}

export interface MatchingCandidate {
  staffUserId: string;
  role: string;
  availabilityId: string;
  serviceType: HomeCareServiceType;
  shiftType: HomeCareShiftType;
  serviceDate: string;
  startDateTime: string;
  endDateTime: string;
  isEligible: boolean;
}

export interface MatchingResultResponse {
  booking: {
    bookingId: string;
    bookingReference: string;
    serviceType: HomeCareServiceType;
    shiftType: HomeCareShiftType;
    serviceDate: string;
    startDateTime: string;
    endDateTime: string;
    city: string;
    status: string;
  };
  totalEligible: number;
  candidates: MatchingCandidate[];
}

export interface HomeCareAssignmentResponse {
  id: string;
  bookingId: string;
  bookingReference?: string;
  staffUserId: string;
  availabilityId?: string | null;
  status: HomeCareAssignmentStatus;
  statusLabel: string;
  assignedAt: string;
  acceptedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  bookingSummary?: {
    bookingReference: string;
    serviceType: HomeCareServiceType;
    shiftType: HomeCareShiftType;
    serviceDate: string;
    startDateTime: string;
    endDateTime: string;
    city: string;
    state: string;
    pincode: string;
  };
  createdAt: string;
  updatedAt: string;
}
