import { apiRequest } from './client';

export interface PatientLabSampleEvent {
  id: string;
  status: string;
  timestamp: string;
  reason?: string | null;
  notes?: string | null;
}

export interface PatientLabSampleTracking {
  id: string;
  bookingId: string;
  sampleType: string;
  sampleBarcode: string;
  collectionMode: string;
  collectorName?: string | null;
  collectorMobile?: string | null;
  status: string;
  collectedAt?: string | null;
  receivedAtLabAt?: string | null;
  processingStartedAt?: string | null;
  reportReadyAt?: string | null;
  recollectionRequiredAt?: string | null;
  rejectedAt?: string | null;
  eventHistory: PatientLabSampleEvent[];
  updatedAt?: string | null;
}

interface PatientMedicalRecordsListResponse {
  sampleTrackings?: PatientLabSampleTracking[];
}

export const patientMedicalRecordsApi = {
  async listSampleTrackings(): Promise<PatientLabSampleTracking[]> {
    const response = await apiRequest<PatientMedicalRecordsListResponse>(
      '/patient/medical-records',
      { method: 'GET' }
    );
    return response.sampleTrackings ?? [];
  },
};
