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
  bookingStatus: string;
  deliveryMode: string;
  startDateTime: string;
  patientInternalId: string;
  patientCode: string;
  patientFullName: string;
  serviceTitle: string;
  serviceCode: string;
  uploadedReportCount: number;
  uploadedReports: Array<{
    id: string;
    title: string;
    safeFileName: string;
    reportDate: string;
    createdAt: string;
  }>;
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

  listLabEligibleBookings(): Promise<{
    labPartnerProfileId: string;
    labDisplayName: string;
    items: LabPartnerEligibleBooking[];
  }> {
    return apiRequest('/partner/medical-records/eligible-bookings', {
      method: 'GET',
    });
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
