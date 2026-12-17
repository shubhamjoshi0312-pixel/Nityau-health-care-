import { apiRequest } from './client';

export interface MedicalMemorySampleTracking {
  id: string;
  bookingId: string;
  sampleBarcode: string;
  sampleType: 'BLOOD' | 'URINE' | 'SWAB' | 'STOOL' | 'SPUTUM' | 'BIOPSY' | 'OTHER';
  collectionMode: 'HOME_COLLECTION' | 'LAB_WALK_IN';
  status: 'SAMPLE_COLLECTED' | 'RECEIVED_AT_LAB' | 'PROCESSING' | 'REPORT_READY' | 'RECOLLECTION_REQUIRED' | 'REJECTED';
  collectedAt: string | null;
  receivedAtLabAt: string | null;
  processingStartedAt: string | null;
  reportReadyAt: string | null;
  updatedAt: string | null;
  statusReason: string | null;
  eventHistory: Array<{ id: string; status: string; sampleBarcode: string; timestamp: string; actorName: string; reason: string | null }>;
}

export interface MedicalMemoryDocument {
  id: string;
  title: string;
  category: 'PRESCRIPTION' | 'DISCHARGE_SUMMARY' | 'DIAGNOSTIC_REPORT' | 'LAB_REPORT' | 'IMAGING_SCAN' | 'VACCINATION_RECORD' | 'OTHER';
  doctorName: string | null;
  hospitalOrLabName: string | null;
  reportDate: string;
  notes: string | null;
  originalFileName: string;
  sourceType: 'PATIENT_UPLOADED' | 'LAB_PARTNER_UPLOADED';
  partnerDisplayName: string | null;
  isLabVerifiedReport: boolean;
  sampleStatus?: MedicalMemorySampleTracking['status'] | null;
  sampleBarcode?: string | null;
  sampleTracking?: MedicalMemorySampleTracking | null;
}

export interface MedicalMemoryResponse {
  patientId: string;
  storageReady: boolean;
  storageStatus: 'DISCONNECTED' | 'CONNECTED' | 'ERROR' | 'REVOKED';
  totalCount: number;
  patientUploadedCount: number;
  labReportCount: number;
  sampleTrackings: MedicalMemorySampleTracking[];
  items: MedicalMemoryDocument[];
}

interface DownloadedMedicalFilePayload {
  fileName: string;
  mimeType: string;
  fileContentBase64: string;
}

function downloadBase64File(base64Content: string, fileName: string, mimeType: string): void {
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

export interface UploadMedicalMemoryInput {
  title: string;
  category: MedicalMemoryDocument['category'];
  hospitalOrLabName?: string;
  doctorName?: string;
  reportDate: string;
  notes?: string;
  fileName: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  fileContentBase64: string;
  grantCareRecordConsent: true;
}

export const medicalMemoryApi = {
  list: () => apiRequest<MedicalMemoryResponse>('/patient/medical-records'),
  upload: (input: UploadMedicalMemoryInput) =>
    apiRequest<MedicalMemoryDocument>('/patient/medical-records', {
      method: 'POST',
      body: input,
    }),
  download: async (documentId: string): Promise<void> => {
    const file = await apiRequest<DownloadedMedicalFilePayload>(
      `/patient/medical-records/${encodeURIComponent(documentId)}/download`,
    );
    downloadBase64File(file.fileContentBase64, file.fileName, file.mimeType);
  },
};
