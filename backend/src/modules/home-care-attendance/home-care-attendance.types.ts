import {
  HomeCareAttendanceStatus,
  HomeCareOtpPurpose,
} from '@prisma/client';

export interface VerifyOtpInput {
  otp: string;
}

export interface ShiftOtpRequestResponse {
  assignmentId: string;
  bookingId: string;
  purpose: HomeCareOtpPurpose;
  expiresAt: string;
  maxAttempts: number;
  message: string;
  testOtp?: string; // Included only in non-production environments for automated testing
}

export interface HomeCareAttendanceResponse {
  id: string;
  bookingId: string;
  bookingReference?: string;
  assignmentId: string;
  staffUserId: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  actualStartAt?: string | null;
  actualEndAt?: string | null;
  status: HomeCareAttendanceStatus;
  statusLabel: string;
  durationMinutes?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatientShiftOtpResponse {
  bookingId: string;
  bookingReference: string;
  purpose: HomeCareOtpPurpose;
  otp: string;
  expiresAt: string;
  message: string;
}
