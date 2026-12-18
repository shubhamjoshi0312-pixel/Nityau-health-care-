import type {
  IPrivatePartnerCredentialStorageProvider,
  UploadPartnerCredentialInput,
  UploadPartnerCredentialResult,
} from './storage-provider.interface.js';
import { googleDriveStorageProvider } from '../medical-records/google-drive-storage.provider.js';

/**
 * Dedicated partner-evidence adapter. OAuth credentials are managed by the
 * Super Admin's existing Google Drive connection, while partner files use a
 * separate root and opaque partner folders, never the patient reports vault.
 */
class GoogleDrivePartnerCredentialStorageProvider
  implements IPrivatePartnerCredentialStorageProvider
{
  async uploadPartnerCredential(
    input: UploadPartnerCredentialInput
  ): Promise<UploadPartnerCredentialResult> {
    return googleDriveStorageProvider.uploadPartnerCredential(input);
  }

  async downloadPartnerCredential(input: { storageObjectKeyEncrypted: string }) {
    return googleDriveStorageProvider.downloadPartnerCredential(input);
  }

  async deletePartnerCredential(input: { storageObjectKeyEncrypted: string }): Promise<void> {
    return googleDriveStorageProvider.deletePartnerCredential(input);
  }
}

export const googleDrivePartnerCredentialStorageProvider =
  new GoogleDrivePartnerCredentialStorageProvider();
