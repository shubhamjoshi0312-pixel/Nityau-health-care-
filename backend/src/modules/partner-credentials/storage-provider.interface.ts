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
  storageObjectKeyEncrypted: string;
}

/**
 * Partner evidence is stored in a dedicated private Drive root and opaque
 * per-partner folders. It must never share the patient medical-record folder.
 */
export interface IPrivatePartnerCredentialStorageProvider {
  uploadPartnerCredential(input: UploadPartnerCredentialInput): Promise<UploadPartnerCredentialResult>;
  downloadPartnerCredential(input: { storageObjectKeyEncrypted: string }): Promise<{ fileBuffer: Buffer; mimeType?: string }>;
  deletePartnerCredential(input: { storageObjectKeyEncrypted: string }): Promise<void>;
}
