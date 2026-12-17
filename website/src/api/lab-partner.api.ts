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

export type LabSampleStatus =
  | 'SAMPLE_COLLECTED'
  | 'RECEIVED_AT_LAB'
  | 'PROCESSING'
  | 'REPORT_READY'
  | 'RECOLLECTION_REQUIRED'
  | 'REJECTED';

export type LabSampleType = 'BLOOD' | 'URINE' | 'SWAB' | 'STOOL' | 'SPUTUM' | 'BIOPSY' | 'OTHER';

export interface LabSampleTracking {
  id: string;
  bookingId: string;
  sampleBarcode: string;
  sampleType: LabSampleType;
  collectionMode: 'HOME_COLLECTION' | 'LAB_WALK_IN';
  status: LabSampleStatus;
  collectorName: string | null;
  collectorMobile: string | null;
  collectionAddress: string | null;
  collectionNotes: string | null;
  statusReason: string | null;
  collectedAt: string | null;
  receivedAtLabAt: string | null;
  processingStartedAt: string | null;
  reportReadyAt: string | null;
  recollectionRequiredAt: string | null;
  rejectedAt: string | null;
  updatedAt: string | null;
  eventHistory: Array<{ id: string; status: LabSampleStatus; sampleBarcode: string; timestamp: string; actorName: string }>;
}

export interface LabEligibleBooking {
  bookingId: string;
  bookingStatus: string;
  deliveryMode: string;
  startDateTime: string;
  patientInternalId: string;
  patientCode: string;
  patientFullName: string;
  patientMobile?: string | null;
  patientCity?: string | null;
  patientPincode?: string | null;
  serviceAddressLine?: string | null;
  serviceTitle: string;
  serviceCode: string;
  sampleTracking: LabSampleTracking | null;
  sampleStatus: LabSampleStatus | 'PENDING_COLLECTION';
  sampleBarcode: string | null;
  sampleType: LabSampleType | null;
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
  updateSampleStatus: (bookingId: string, input: {
    status: LabSampleStatus;
    sampleBarcode?: string | null;
    sampleType?: LabSampleType;
    reason?: string | null;
    collectionMode?: 'HOME_COLLECTION' | 'LAB_WALK_IN';
    collectorName?: string | null;
    collectorMobile?: string | null;
    collectionAddress?: string | null;
    notes?: string | null;
  }) =>
    apiRequest<LabSampleTracking>(`/partner/lab-bookings/${bookingId}/sample-status`, {
      method: 'POST',
      body: input,
    }),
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
