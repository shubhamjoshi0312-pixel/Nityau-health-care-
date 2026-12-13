import { medicalRecordsApi, triggerBase64FileDownload, type DownloadedMedicalFilePayload, type MedicalDocumentRecord, type PatientMedicalRecordsListResponse } from './medicalRecords.api';

export type MedicalMemoryDocument = MedicalDocumentRecord;
export type MedicalMemoryResponse = PatientMedicalRecordsListResponse;

export const medicalMemoryApi = {
  list: (): Promise<MedicalMemoryResponse> => medicalRecordsApi.listMyRecords(),
  download: async (documentId: string): Promise<void> => {
    const file: DownloadedMedicalFilePayload = await medicalRecordsApi.downloadMyRecord(documentId);
    triggerBase64FileDownload(file.fileContentBase64, file.fileName, file.mimeType);
  },
};
