export interface UploadPartnerCredentialInput {
  opaquePartnerUuid: string;
  credentialDocumentId: string;
  safeFileName: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  fileBuffer: Buffer;
  checksumSha256: string;
}

export interface UploadPartnerCredentialResult {
  storageProvider: 'GOOGLE_DRIVE';
  driveFileId: string;
  driveFolderId: string;
}

/**
 * Partner evidence is stored in a dedicated private Drive root and opaque
 * per-partner folders. It must never share the patient medical-record folder.
 */
export interface IPrivatePartnerCredentialStorageProvider {
  uploadPartnerCredential(input: UploadPartnerCredentialInput): Promise<UploadPartnerCredentialResult>;
  downloadPartnerCredential(input: { driveFileId: string }): Promise<{ fileBuffer: Buffer; mimeType?: string }>;
  deletePartnerCredential(input: { driveFileId: string }): Promise<void>;
}
