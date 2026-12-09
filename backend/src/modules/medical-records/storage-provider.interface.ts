export type StorageProviderKind = 'GOOGLE_DRIVE';

export type StorageIntegrationState = 'DISCONNECTED' | 'CONNECTED' | 'ERROR' | 'REVOKED';

export interface StorageProviderStatusSummary {
  provider: StorageProviderKind;
  status: StorageIntegrationState;
  isConfiguredInEnv: boolean;
  hasEncryptionKeyConfigured: boolean;
  isReadyForUploads: boolean;
  scope: string;
  rootFolderName: string;
  rootFolderId: string | null;
  connectedAccountEmail: string | null;
  connectedByAdminUserId: string | null;
  connectedAt: string | null;
  revokedByAdminUserId: string | null;
  revokedAt: string | null;
  uploadFailureCount: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  lastErrorAt: string | null;
  lastHealthCheckAt: string | null;
  lastHealthCheckStatus: string | null;
  redirectUriConfigured: string | null;
}
export const StorageProviderStatusSummary = {};

export interface UploadPrivateDocumentInput {
  opaquePatientUuid: string;
  documentId: string;
  safeFileName: string;
  mimeType: string;
  fileBuffer: Buffer;
  checksumSha256: string;
}
export const UploadPrivateDocumentInput = {};

export interface UploadPrivateDocumentResult {
  storageProvider: StorageProviderKind;
  driveFileId: string;
  driveFolderId: string;
}
export const UploadPrivateDocumentResult = {};

export interface DownloadPrivateDocumentResult {
  fileBuffer: Buffer;
  mimeType?: string;
}
export const DownloadPrivateDocumentResult = {};

/**
 * Modular Private Medical Storage Provider Contract.
 * Allows NityaAyu to use Google Drive Private Storage today and swap or add
 * S3 / Google Cloud Storage later without modifying clinical business logic.
 */
export interface IPrivateMedicalStorageProvider {
  readonly providerType: StorageProviderKind;

  getConnectionStatus(): Promise<StorageProviderStatusSummary>;

  createAuthorizationUrl(adminUserId: string): Promise<{
    authorizationUrl: string;
    state: string;
    redirectUri: string;
    scope: string;
  }>;

  handleOAuthCallback(input: {
    code: string;
    state: string;
    adminUserId?: string;
  }): Promise<StorageProviderStatusSummary>;

  checkConnectionHealth(input: {
    adminUserId: string;
  }): Promise<StorageProviderStatusSummary>;

  revokeIntegration(input: {
    adminUserId: string;
    reason: string;
  }): Promise<StorageProviderStatusSummary>;

  uploadPatientDocument(
    input: UploadPrivateDocumentInput
  ): Promise<UploadPrivateDocumentResult>;

  downloadPatientDocument(input: {
    driveFileId: string;
  }): Promise<DownloadPrivateDocumentResult>;

  deletePatientDocument(input: { driveFileId: string }): Promise<void>;
}
export const IPrivateMedicalStorageProvider = {};
