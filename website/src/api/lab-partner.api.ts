import { apiRequest } from './client';

export interface LabMasterTest {
  serviceCode: string;
  category: string;
  title: string;
  titleHindi: string;
  specimen: string;
  fastingRequired: boolean;
}

export interface LabTestSelection extends LabMasterTest {
  id: string;
  partnerProfileId: string;
  status: 'DRAFT' | 'READY_FOR_REVIEW' | 'APPROVED' | 'REJECTED';
  basePricePaise: number | null;
  preparationNotes: string | null;
  durationMinutes: number | null;
  rejectionReason?: string | null;
  submittedAt?: string | null;
}

export interface LabEligibleBooking {
  bookingId: string;
  bookingStatus: string;
  deliveryMode: string;
  paymentMethod?: 'MANUAL_UPI_UTR' | 'CASH_AT_LAB';
  paymentStatus?: string;
  grossTotalAmountPaise?: number;
  cashReceipt?: {
    id: string;
    receiptNumber: string;
    amountPaise: number;
    receivedAt: string;
  } | null;
  startDateTime: string;
  patientInternalId: string;
  patientCode: string;
  patientFullName: string;
  serviceTitle: string;
  serviceCode: string;
  uploadedReportCount: number;
  uploadedReports: Array<{ id: string; title: string; safeFileName: string; reportDate: string; createdAt: string }>;
}

export interface LabEligibleBookingsResponse {
  labPartnerProfileId: string;
  labDisplayName: string;
  items: LabEligibleBooking[];
}

export interface LabUploadedReportsResponse {
  labPartnerProfileId: string;
  labDisplayName: string;
  totalCount: number;
  items: Array<Record<string, unknown> & { id: string; title: string; patientFullName: string; patientCode: string; reportDate: string; safeFileName: string }>;
}

export const labPartnerApi = {
  getMasterCatalog: () =>
    apiRequest<{ version: string; tests: LabMasterTest[] }>('/partner/marketplace/lab-test-master'),
  getTestSelections: () =>
    apiRequest<LabTestSelection[]>('/partner/marketplace/lab-test-selections'),
  addTestSelection: (serviceCode: string) =>
    apiRequest<LabTestSelection>('/partner/marketplace/lab-test-selections', {
      method: 'POST',
      body: { serviceCode },
    }),
  updateTestSelection: (selectionId: string, input: {
    basePricePaise?: number;
    preparationNotes?: string | null;
    durationMinutes?: number;
  }) =>
    apiRequest<LabTestSelection>(`/partner/marketplace/lab-test-selections/${selectionId}`, {
      method: 'PATCH',
      body: input,
    }),
  submitTestSelection: (selectionId: string) =>
    apiRequest<LabTestSelection>(`/partner/marketplace/lab-test-selections/${selectionId}/submit`, {
      method: 'POST',
    }),
  getEligibleBookings: () =>
    apiRequest<LabEligibleBookingsResponse>('/partner/medical-records/eligible-bookings'),
  getUploadedReports: () =>
    apiRequest<LabUploadedReportsResponse>('/partner/medical-records/lab-reports'),
  uploadReport: (input: {
    bookingId: string;
    title: string;
    reportDate: string;
    notes?: string;
    fileName: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
    fileContentBase64: string;
  }) =>
    apiRequest<Record<string, unknown>>('/partner/medical-records/lab-reports', {
      method: 'POST',
      body: input,
    }),
};
