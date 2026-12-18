import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UserRole } from '../src/common/types/roles.enum.js';
import { PartnerCredentialsService } from '../src/modules/partner-credentials/partner-credentials.service.js';

test('patient accounts cannot upload partner credential evidence', async () => {
  const service = new PartnerCredentialsService();
  await assert.rejects(
    () => service.uploadOwnCredential('patient-user', UserRole.PATIENT, {}),
    (error: any) => error?.statusCode === 403
  );
});

test('Finance Admin cannot list the partner credential review queue', async () => {
  const service = new PartnerCredentialsService();
  await assert.rejects(
    () => service.listAdminQueue('finance-admin', UserRole.FINANCE_ADMIN),
    (error: any) => error?.statusCode === 403
  );
});

test('Operations Admin cannot download partner credential evidence', async () => {
  const service = new PartnerCredentialsService();
  await assert.rejects(
    () => service.downloadCredentialAsAdmin('ops-admin', UserRole.OPERATIONS_ADMIN, 'credential-id'),
    (error: any) => error?.statusCode === 403
  );
});

test('non-Super Admin cannot approve or reject partner credential evidence', async () => {
  const service = new PartnerCredentialsService();
  await assert.rejects(
    () => service.reviewCredential('clinical-admin', UserRole.CLINICAL_ADMIN, 'credential-id', {
      decision: 'APPROVED',
    }),
    (error: any) => error?.statusCode === 403
  );
});
