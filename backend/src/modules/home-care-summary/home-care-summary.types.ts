import { HomeCareShiftSummaryStatus } from './home-care-summary.schemas.js';

export { HomeCareShiftSummaryStatus };

export interface CreateHomeCareShiftSummaryInput {
  summary: string;
  handoverNotes?: string;
  serviceHighlights?: string;
  pendingItems?: string;
}

export interface HomeCareShiftSummaryResponse {
  id: string;
  bookingId: string;
  bookingReference: string;
  assignmentId: string;
  attendanceId: string;
  submittedByUserId: string;
  summary: string;
  handoverNotes?: string | null;
  serviceHighlights?: string | null;
  pendingItems?: string | null;
  status: HomeCareShiftSummaryStatus;
  statusLabel: string;
  submittedAt: string;
  finalizedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
