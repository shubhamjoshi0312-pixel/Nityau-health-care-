import { apiRequest } from './client';

export type MedicalDocumentCategory =
  | 'PRESCRIPTION'
  | 'DISCHARGE_SUMMARY'
  | 'DIAGNOSTIC_REPORT'
  | 'LAB_REPORT'
  | 'IMAGING_SCAN'
  | 'VACCINATION_RECORD'
  | 'OTHER';

export interface MedicalDocumentRecord {
  id: string;
  title: string;
  category: MedicalDocumentCategory;
  doctorName: string | null;
  hospitalOrLabName: string | null;
  reportDate: string;
  notes: string | null;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sourceType: 'PATIENT_UPLOADED' | 'LAB_PARTNER_UPLOADED';
  partnerDisplayName: string | null;
}

export interface PatientMedicalRecordsResponse {
  totalCount: number;
  patientUploadedCount: number;
  labReportCount: number;
  items: MedicalDocumentRecord[];
}

interface MedicalDocumentDownloadResponse {
  fileName: string;
  mimeType: string;
  fileContentBase64: string;
}

export const medicalRecordsApi = {
  listPatientRecords(): Promise<PatientMedicalRecordsResponse> {
    return apiRequest<PatientMedicalRecordsResponse>('/patient/medical-records', {
      method: 'GET',
    });
  },

  async downloadPatientRecord(documentId: string): Promise<void> {
    const result = await apiRequest<MedicalDocumentDownloadResponse>(
      `/patient/medical-records/${encodeURIComponent(documentId)}/download`,
      { method: 'GET' }
    );
    const binary = atob(result.fileContentBase64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    const blob = new Blob([bytes], { type: result.mimeType });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = result.fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    }
  },
};
