import { apiRequest } from './client';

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
}

export interface MedicalMemoryResponse {
  patientId: string;
  totalCount: number;
  items: MedicalMemoryDocument[];
}

export const medicalMemoryApi = {
  list: () => apiRequest<MedicalMemoryResponse>('/patient/medical-records'),
};
