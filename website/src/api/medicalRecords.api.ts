import { apiRequest } from './client';

export type MedicalDocumentCategory =
  | 'PRESCRIPTION'
  | 'DISCHARGE_SUMMARY'
  | 'DIAGNOSTIC_REPORT'
  | 'LAB_REPORT'
  | 'IMAGING_SCAN'
  | 'VACCINATION_RECORD'
  | 'OTHER';

export type MedicalDocumentSourceType =
  | 'PATIENT_UPLOADED'
  | 'LAB_PARTNER_UPLOADED';

export type LabSampleStatusType =
  | 'SAMPLE_COLLECTED'
  | 'RECEIVED_AT_LAB'
  | 'PROCESSING'
  | 'REPORT_READY'
  | 'RECOLLECTION_REQUIRED'
  | 'REJECTED';

export type LabSampleTypeValue =
  | 'BLOOD'
  | 'URINE'
  | 'SWAB'
  | 'STOOL'
  | 'SPUTUM'
  | 'BIOPSY'
  | 'OTHER';

export interface LabSampleEventRecord {
  id: string;
  status: LabSampleStatusType;
  sampleBarcode: string;
  sampleType: LabSampleTypeValue;
  reason: string | null;
  notes: string | null;
  collectorName?: string | null;
  actorUserId: string;
  actorName: string;
  timestamp: string;
}

export interface LabSampleTrackingRecord {
  id: string;
  marketplaceBookingId: string;
  partnerProfileId: string;
  patientId: string;
  patientUserId: string;
  sampleType: LabSampleTypeValue;
  sampleBarcode: string;
  collectionMode: 'HOME_COLLECTION' | 'LAB_WALK_IN' | string;
  collectorName: string | null;
  collectorMobile?: string | null;
  collectionAddress: string | null;
  collectionNotes: string | null;
  status: LabSampleStatusType;
  statusReason: string | null;
  collectedAt: string | null;
  receivedAtLabAt: string | null;
  processingStartedAt: string | null;
  reportReadyAt: string | null;
  recollectionRequiredAt: string | null;
  rejectedAt: string | null;
  eventHistory: LabSampleEventRecord[];
  updatedAt: string | null;
}

export interface MedicalDocumentShareRecord {
  id: string;
  documentId: string;
  documentTitle?: string;
  documentCategory?: MedicalDocumentCategory;
  recipientUserId?: string;
  recipientPartnerProfileId: string;
  recipientDisplayName: string;
  recipientCategory: string;
  purpose: string;
  consentVersion?: string;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  revokedAt: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
  createdAt: string;
}

export interface MedicalDocumentAccessLogRecord {
  id: string;
  documentId: string;
  documentTitle?: string;
  shareId: string | null;
  accessorUserId: string;
  accessorRole: string;
  accessorName: string | null;
  actionType: string;
  createdAt: string;
}

export interface MedicalDocumentRecord {
  id: string;
  patientId: string;
  patientUserId: string;
  sourceType: MedicalDocumentSourceType;
  marketplaceBookingId: string | null;
  partnerProfileId: string | null;
  partnerDisplayName: string | null;
  title: string;
  category: MedicalDocumentCategory;
  hospitalOrLabName: string | null;
  doctorName: string | null;
  reportDate: string;
  notes: string | null;
  originalFileName: string;
  safeFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
  storageProvider: 'GOOGLE_DRIVE';
  status: 'ACTIVE' | 'DELETED';
  isLabVerifiedReport: boolean;
  sampleStatus?: LabSampleStatusType | null;
  sampleBarcode?: string | null;
  sampleType?: LabSampleTypeValue | null;
  sampleTracking?: LabSampleTrackingRecord | null;
  canPatientDelete: boolean;
  activeShareCount: number;
  shares: MedicalDocumentShareRecord[];
  accessLogs?: MedicalDocumentAccessLogRecord[];
  createdAt: string;
  updatedAt: string;
  patientCode?: string;
  patientFullName?: string;
}

export interface PatientMedicalRecordsListResponse {
  patientId: string;
  storageReady: boolean;
  storageStatus: 'DISCONNECTED' | 'CONNECTED' | 'ERROR' | 'REVOKED';
  totalCount: number;
  patientUploadedCount: number;
  labReportCount: number;
  sampleTrackings?: LabSampleTrackingRecord[];
  items: MedicalDocumentRecord[];
}

export interface VerifiedProviderForSharing {
  partnerProfileId: string;
  userId: string;
  displayName: string;
  partnerCategory: string;
  qualificationSummary: string;
  serviceCity: string;
  licenseAuthority: string;
  licenseNumberMasked: string;
}

export interface LabPartnerEligibleBooking {
  bookingId: string;
  bookingReference?: string;
  bookingStatus: string;
  deliveryMode: string;
  startDateTime: string;
  endDateTime?: string | null;
  patientInternalId: string;
  patientCode: string;
  patientFullName: string;
  patientMobile?: string | null;
  patientCity?: string;
  patientPincode?: string;
  serviceAddressLine?: string | null;
  serviceTitle: string;
  serviceCode: string;
  grossTotalAmountPaise?: number;
  partnerNetPayablePaise?: number;
  sampleTracking?: LabSampleTrackingRecord | null;
  sampleStatus?: string;
  sampleBarcode?: string | null;
  sampleType?: LabSampleTypeValue | null;
  uploadedReportCount: number;
  uploadedReports: Array<{
    id: string;
    title: string;
    category?: string;
    doctorName?: string | null;
    safeFileName: string;
    mimeType?: string;
    fileSizeBytes?: number;
    checksumSha256?: string;
    reportDate: string;
    createdAt: string;
  }>;
}

export interface LabPartnerDashboardOverviewResponse {
  labPartnerProfileId: string;
  labDisplayName: string;
  serviceCity?: string;
  verificationStatus?: string;
  summary?: {
    totalBookings: number;
    newConfirmedCount: number;
    acceptedCount: number;
    inProgressCount: number;
    completedCount: number;
    samplesInProcessingCount: number;
    reportsReadyCount: number;
    recollectionOrRejectedCount: number;
    totalReportsUploaded: number;
  };
  payoutSummary?: {
    payoutModePolicy: 'UPI_VPA_ONLY';
    totalBookingNetPayablePaise: number;
    settledPaidPaise: number;
    eligibleForPayoutPaise: number;
    upiPayoutAccounts: Array<{
      id: string;
      beneficiaryName: string;
      payoutMethod: string;
      upiVpaMasked: string;
      verificationStatus: string;
      isPrimary: boolean;
    }>;
    recentPayoutRequests: Array<{
      id: string;
      requestedAmountPaise: number;
      payoutStatus: string;
      bankReferenceUtr: string | null;
      createdAt: string;
    }>;
  };
  items: LabPartnerEligibleBooking[];
}

export interface SharedWithProviderRecord {
  shareId: string;
  documentId: string;
  patientCode: string;
  patientFullName: string;
  title: string;
  category: MedicalDocumentCategory;
  sourceType: MedicalDocumentSourceType;
  hospitalOrLabName: string | null;
  doctorName: string | null;
  reportDate: string;
  safeFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  purpose: string;
  expiresAt: string;
  accessCount: number;
  sharedAt: string;
}

export interface DownloadedMedicalFilePayload {
  document: MedicalDocumentRecord;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
  fileContentBase64: string;
}

export const medicalRecordsApi = {
  listMyRecords(filters?: {
    category?: string;
    sourceType?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
  }): Promise<PatientMedicalRecordsListResponse> {
    return apiRequest<PatientMedicalRecordsListResponse>(
      '/patient/medical-records',
      {
        method: 'GET',
        query: filters,
      }
    );
  },

  uploadMyRecord(payload: {
    title: string;
    category: MedicalDocumentCategory;
    hospitalOrLabName?: string;
    doctorName?: string;
    reportDate: string;
    notes?: string;
    fileName: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
    fileContentBase64: string;
    grantCareRecordConsent?: boolean;
  }): Promise<MedicalDocumentRecord> {
    return apiRequest<MedicalDocumentRecord>('/patient/medical-records', {
      method: 'POST',
      body: payload,
    });
  },

  getRecordDetail(documentId: string): Promise<MedicalDocumentRecord> {
    return apiRequest<MedicalDocumentRecord>(
      `/patient/medical-records/${encodeURIComponent(documentId)}`,
      { method: 'GET' }
    );
  },

  downloadMyRecord(documentId: string): Promise<DownloadedMedicalFilePayload> {
    return apiRequest<DownloadedMedicalFilePayload>(
      `/patient/medical-records/${encodeURIComponent(documentId)}/download`,
      { method: 'GET' }
    );
  },

  deleteMyRecord(
    documentId: string
  ): Promise<{ id: string; status: string; deletedAt: string }> {
    return apiRequest<{ id: string; status: string; deletedAt: string }>(
      `/patient/medical-records/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' }
    );
  },

  listVerifiedProviders(): Promise<{ items: VerifiedProviderForSharing[] }> {
    return apiRequest<{ items: VerifiedProviderForSharing[] }>(
      '/patient/medical-records/providers/verified',
      { method: 'GET' }
    );
  },

  shareRecord(
    documentId: string,
    payload: {
      recipientPartnerProfileId: string;
      purpose: string;
      expiresInHours: number;
      explicitConsentConfirmed: true;
    }
  ): Promise<MedicalDocumentShareRecord> {
    return apiRequest<MedicalDocumentShareRecord>(
      `/patient/medical-records/${encodeURIComponent(documentId)}/shares`,
      {
        method: 'POST',
        body: payload,
      }
    );
  },

  listMySharesAndAccessHistory(): Promise<{
    shares: MedicalDocumentShareRecord[];
    accessLogs: MedicalDocumentAccessLogRecord[];
  }> {
    return apiRequest<{
      shares: MedicalDocumentShareRecord[];
      accessLogs: MedicalDocumentAccessLogRecord[];
    }>('/patient/medical-records/shares', { method: 'GET' });
  },

  revokeShare(
    shareId: string
  ): Promise<{ id: string; status: string; revokedAt: string }> {
    return apiRequest<{ id: string; status: string; revokedAt: string }>(
      `/patient/medical-records/shares/${encodeURIComponent(shareId)}/revoke`,
      { method: 'POST', body: {} }
    );
  },


  grantPatientCollectorLocationConsent(
    bookingId: string,
    granted: boolean
  ): Promise<{ bookingId: string; locationSharing: 'CONSENTED' | 'REVOKED' }> {
    return apiRequest(
      `/patient/lab-bookings/${encodeURIComponent(bookingId)}/collector-location-consent`,
      { method: 'POST', body: { granted } }
    );
  },

  updatePatientPickupLocation(
    bookingId: string,
    location: { latitude: number; longitude: number; accuracyM?: number; consentConfirmed: true }
  ): Promise<{ bookingId: string; recordedAt: string; status: string }> {
    return apiRequest(
      `/patient/lab-bookings/${encodeURIComponent(bookingId)}/collector-pickup-location`,
      { method: 'POST', body: location }
    );
  },

  getPatientCollectorTracking(bookingId: string): Promise<{
    assignmentId: string;
    status: string;
    locationSharing: 'LIVE' | 'STALE' | 'NOT_AVAILABLE';
    collectorName: string;
    location: { latitude: number; longitude: number; accuracyM: number | null; recordedAt: string } | null;
    etaMinutes: number | null;
    patientLocationConsent: boolean;
  }> {
    return apiRequest(
      `/patient/lab-bookings/${encodeURIComponent(bookingId)}/collector-tracking`,
      { method: 'GET' }
    );
  },



  listMyCollectorAssignments(): Promise<Array<{
    id: string; bookingId: string; status: string; createdAt: string; trackingStoppedAt: string | null;
  }>> {
    return apiRequest('/collector/lab-assignments', { method: 'GET' });
  },

  respondToCollectorAssignment(assignmentId: string, accept: boolean): Promise<{ assignmentId: string; status: string }> {
    return apiRequest(
      `/collector/lab-assignments/${encodeURIComponent(assignmentId)}/respond`,
      { method: 'POST', body: { accept } }
    );
  },

  updateCollectorAssignmentStatus(assignmentId: string, status: 'EN_ROUTE' | 'ARRIVED' | 'SAMPLE_COLLECTED'): Promise<{ assignmentId: string; status: string; trackingStopped: boolean }> {
    return apiRequest(
      `/collector/lab-assignments/${encodeURIComponent(assignmentId)}/status`,
      { method: 'POST', body: { status } }
    );
  },

  setCollectorLocationConsent(assignmentId: string, granted: boolean): Promise<{ assignmentId: string; locationSharing: 'CONSENTED' | 'REVOKED' }> {
    return apiRequest(
      `/collector/lab-assignments/${encodeURIComponent(assignmentId)}/location-consent`,
      { method: 'POST', body: { granted } }
    );
  },

  updateCollectorLocation(assignmentId: string, location: { latitude: number; longitude: number; accuracyM?: number; consentConfirmed: true }): Promise<{ assignmentId: string; recordedAt: string; status: string }> {
    return apiRequest(
      `/collector/lab-assignments/${encodeURIComponent(assignmentId)}/location`,
      { method: 'POST', body: location }
    );
  },

  getCollectorPatientPickupLocation(assignmentId: string): Promise<{
    assignmentId: string;
    locationSharing: 'LIVE' | 'STALE' | 'NOT_AVAILABLE';
    location: { latitude: number; longitude: number; accuracyM: number | null; recordedAt: string } | null;
  }> {
    return apiRequest(
      `/collector/lab-assignments/${encodeURIComponent(assignmentId)}/patient-pickup-location`,
      { method: 'GET' }
    );
  },

  listLabCollectorRoster(): Promise<Array<{
    id: string; userId: string; fullName: string; isActive: boolean; approvedAt: string | null;
  }>> {
    return apiRequest('/partner/lab-staff', { method: 'GET' });
  },

  listLabCollectorAssignments(): Promise<Array<{
    id: string; bookingId: string; staffMembershipId: string; collectorName: string;
    status: string; createdAt: string; trackingStoppedAt: string | null;
  }>> {
    return apiRequest('/partner/lab-collector-assignments', { method: 'GET' });
  },

  assignLabCollector(bookingId: string, staffMembershipId: string): Promise<{
    id: string; bookingId: string; status: string; createdAt: string;
    staffMembership?: { user?: { fullName?: string } };
  }> {
    return apiRequest(
      `/partner/lab-bookings/${encodeURIComponent(bookingId)}/collector-assignment`,
      { method: 'POST', body: { staffMembershipId } }
    );
  },

  listLabEligibleBookings(filters?: {
    bookingStatus?: string;
    sampleStatus?: string;
    search?: string;
  }): Promise<LabPartnerDashboardOverviewResponse> {
    return apiRequest<LabPartnerDashboardOverviewResponse>(
      '/partner/lab-dashboard/overview',
      {
        method: 'GET',
        query: filters,
      }
    );
  },

  updateLabSampleStatus(
    bookingId: string,
    payload: {
      sampleType: LabSampleTypeValue;
      sampleBarcode: string;
      status: LabSampleStatusType;
      reason?: string;
      collectionMode?: 'HOME_COLLECTION' | 'LAB_WALK_IN';
      collectorName?: string;
      collectorMobile?: string;
      collectionAddress?: string;
      notes?: string;
    }
  ): Promise<LabSampleTrackingRecord> {
    return apiRequest<LabSampleTrackingRecord>(
      `/partner/lab-bookings/${encodeURIComponent(bookingId)}/sample-status`,
      {
        method: 'POST',
        body: payload,
      }
    );
  },

  listLabUploadedReports(): Promise<{
    labPartnerProfileId: string;
    labDisplayName: string;
    totalCount: number;
    items: MedicalDocumentRecord[];
  }> {
    return apiRequest('/partner/medical-records/lab-reports', {
      method: 'GET',
    });
  },

  uploadLabReport(payload: {
    bookingId: string;
    patientId?: string;
    title: string;
    category?: MedicalDocumentCategory;
    doctorName?: string;
    reportDate: string;
    notes?: string;
    fileName: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
    fileContentBase64: string;
    sampleBarcode?: string;
    sampleType?: LabSampleTypeValue;
    replaceExisting?: boolean;
  }): Promise<MedicalDocumentRecord> {
    return apiRequest<MedicalDocumentRecord>(
      '/partner/medical-records/lab-reports',
      {
        method: 'POST',
        body: payload,
      }
    );
  },

  listSharedWithMeAsProvider(): Promise<{
    totalActiveCount: number;
    items: SharedWithProviderRecord[];
  }> {
    return apiRequest('/partner/medical-records/shared-with-me', {
      method: 'GET',
    });
  },

  downloadSharedWithMeAsProvider(
    shareId: string
  ): Promise<DownloadedMedicalFilePayload> {
    return apiRequest<DownloadedMedicalFilePayload>(
      `/partner/medical-records/shared-with-me/${encodeURIComponent(shareId)}/download`,
      { method: 'GET' }
    );
  },
};

export function triggerBase64FileDownload(
  base64Content: string,
  fileName: string,
  mimeType: string
): void {
  const binaryStr = window.atob(base64Content);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
