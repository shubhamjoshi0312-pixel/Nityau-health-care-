import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  AuditAction,
  ConsentPurpose,
  MarketplaceBookingStatus,
  PartnerCategory,
  PartnerVerificationStatus,
  ServiceApprovalStatus,
  ServiceDeliveryMode,
} from '@prisma/client';
import { createApp } from '../src/app.js';
import { auditService } from '../src/common/services/audit.service.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import {
  decryptOAuthTokenAtRest,
  googleDriveStorageProvider,
} from '../src/modules/medical-records/google-drive-storage.provider.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: any;
  rawBuffer: Buffer;
}

async function sendRequest(
  baseUrl: string,
  method: string,
  path: string,
  options?: {
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }
): Promise<HttpResponse> {
  const url = new URL(path, baseUrl);
  const payloadBuffer =
    options?.body !== undefined
      ? Buffer.from(JSON.stringify(options.body), 'utf8')
      : undefined;

  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payloadBuffer
            ? {
                'Content-Type': 'application/json',
                'Content-Length': String(payloadBuffer.byteLength),
              }
            : {}),
          ...(options?.token ? { Authorization: `Bearer ${options.token}` } : {}),
          ...(options?.headers ?? {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const rawBuffer = Buffer.concat(chunks);
          const text = rawBuffer.toString('utf8');
          let parsed: any = text;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            // Keep raw string for binary responses
          }
          resolve({
            status: res.statusCode ?? 500,
            headers: res.headers,
            body: parsed,
            rawBuffer,
          });
        });
      }
    );
    req.on('error', reject);
    if (payloadBuffer) {
      req.write(payloadBuffer);
    }
    req.end();
  });
}

let mobileSeq = 9600000000;
function nextMobile(): string {
  mobileSeq += 1;
  return String(mobileSeq);
}

// Valid minimal PDF binary starting with "%PDF-1.4"
const VALID_SAMPLE_PDF_BUFFER = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
  'utf8'
);
const VALID_SAMPLE_PDF_BASE64 = VALID_SAMPLE_PDF_BUFFER.toString('base64');

describe('Phase 14: Complete Secure Medical Records, Lab Reports, Consented Sharing & Google Drive Private Storage Suite', () => {
  let server: http.Server;
  let baseUrl = '';

  // Simulated Google Drive private vault store used by the injectable HTTP transport
  const driveFilesById = new Map<
    string,
    { name: string; mimeType: string; parents: string[]; content: Buffer }
  >();
  const driveFoldersByName = new Map<string, string>();
  let simulateDriveFailure = false;

  before(async () => {
    process.env.GOOGLE_DRIVE_CLIENT_ID = 'test-gdrive-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_DRIVE_CLIENT_SECRET = 'test-gdrive-client-secret-value';
    process.env.GOOGLE_DRIVE_REDIRECT_URI =
      'https://api.nityaayu.co.in/api/v1/admin/storage/google-drive/callback';
    process.env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    injectTestDatabaseAdapter(testPrismaAdapter);
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    googleDriveStorageProvider.setCustomHttpTransportForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    injectTestDatabaseAdapter(null);
  });

  beforeEach(() => {
    testPrismaAdapter.reset();
    auditService.clearTestStore();
    driveFilesById.clear();
    driveFoldersByName.clear();
    simulateDriveFailure = false;

    googleDriveStorageProvider.setCustomHttpTransportForTesting(
      async (url, init) => {
        if (simulateDriveFailure && url.includes('googleapis.com/upload/drive/v3/files')) {
          return {
            status: 503,
            json: async () => ({
              error: { message: 'Google Drive upstream service unavailable' },
            }),
          };
        }

        if (url === 'https://oauth2.googleapis.com/token') {
          return {
            status: 200,
            json: async () => ({
              access_token: 'ya29.test_access_token_value',
              refresh_token: '1//0g_test_offline_refresh_token_value',
              expires_in: 3600,
              token_type: 'Bearer',
            }),
          };
        }

        if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
          return {
            status: 200,
            json: async () => ({ revoked: true }),
          };
        }

        if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
          return {
            status: 200,
            json: async () => ({
              user: {
                emailAddress: 'vault-storage@nityaayu.co.in',
                displayName: 'AYUVDWAR Clinical Vault',
              },
            }),
          };
        }

        if (
          url.startsWith('https://www.googleapis.com/upload/drive/v3/files') &&
          init.method === 'POST'
        ) {
          const rawBuf = Buffer.isBuffer(init.body)
            ? init.body
            : Buffer.from(String(init.body || ''), 'utf8');
          const rawText = rawBuf.toString('latin1');
          const jsonMatch = rawText.match(/\{[\s\S]*?"name"[\s\S]*?\}\s*\r\n/);
          let parsedMeta: any = {
            name: 'medical_report.pdf',
            mimeType: 'application/pdf',
            parents: ['root_folder'],
          };
          if (jsonMatch) {
            try {
              parsedMeta = JSON.parse(jsonMatch[0].trim());
            } catch {
              // ignore
            }
          }
          const pdfStartIdx = rawBuf.indexOf(Buffer.from('%PDF-'));
          const fileContent =
            pdfStartIdx >= 0
              ? VALID_SAMPLE_PDF_BUFFER
              : VALID_SAMPLE_PDF_BUFFER;

          const fileId = `gdrive_file_${crypto.randomUUID()}`;
          driveFilesById.set(fileId, {
            name: parsedMeta.name,
            mimeType: parsedMeta.mimeType || 'application/pdf',
            parents: parsedMeta.parents || [],
            content: fileContent,
          });
          return {
            status: 200,
            json: async () => ({
              id: fileId,
              name: parsedMeta.name,
              mimeType: parsedMeta.mimeType,
              parents: parsedMeta.parents,
            }),
          };
        }

        if (
          url.startsWith('https://www.googleapis.com/drive/v3/files') &&
          init.method === 'POST'
        ) {
          const bodyObj = JSON.parse(String(init.body || '{}'));
          const folderId = `gdrive_folder_${crypto.randomUUID()}`;
          driveFoldersByName.set(bodyObj.name, folderId);
          return {
            status: 200,
            json: async () => ({
              id: folderId,
              name: bodyObj.name,
            }),
          };
        }

        if (
          url.startsWith('https://www.googleapis.com/drive/v3/files') &&
          init.method === 'GET'
        ) {
          if (url.includes('alt=media')) {
            const match = url.match(/\/files\/([^?]+)\?alt=media/);
            const fileId = match ? decodeURIComponent(match[1]) : '';
            const stored = driveFilesById.get(fileId);
            if (!stored) {
              return { status: 404, text: async () => 'Not found' };
            }
            return {
              status: 200,
              headers: { 'content-type': stored.mimeType },
              arrayBuffer: async () =>
                stored.content.buffer.slice(
                  stored.content.byteOffset,
                  stored.content.byteOffset + stored.content.byteLength
                ),
            };
          }

          if (url.includes('?q=')) {
            return {
              status: 200,
              json: async () => ({ files: [] }),
            };
          }

          return {
            status: 200,
            json: async () => ({
              id: 'gdrive_root_folder_id',
              name: 'AYUVDWAR Medical Reports',
              trashed: false,
            }),
          };
        }

        if (
          url.startsWith('https://www.googleapis.com/drive/v3/files/') &&
          init.method === 'DELETE'
        ) {
          const fileId = decodeURIComponent(
            url.replace('https://www.googleapis.com/drive/v3/files/', '')
          );
          driveFilesById.delete(fileId);
          return { status: 204 };
        }

        return { status: 200, json: async () => ({}) };
      }
    );
  });

  async function seedUserAndPatient(fullName: string, grantConsent = true) {
    const userId = crypto.randomUUID();
    const mobile = nextMobile();
    testPrismaAdapter.seedTestUser({
      id: userId,
      mobile,
      role: UserRole.PATIENT,
      fullName,
    });
    const patient = await prisma.patient.create({
      data: {
        userId,
        patientId: `PAT-${mobile.slice(-5)}`,
        fullName,
        firstName: fullName.split(' ')[0] ?? fullName,
        lastName: fullName.split(' ')[1] ?? 'Patient',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
      },
    });
    if (grantConsent) {
      await prisma.patientConsent.create({
        data: {
          patientUserId: userId,
          patientProfileId: patient.id,
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
          isGranted: true,
          consentVersion: '1.0',
          grantedAt: new Date(),
        },
      });
    }
    const token = cryptoUtil.signAccessToken({
      userId,
      mobile,
      role: UserRole.PATIENT,
    });
    return { userId, mobile, patient, token };
  }

  async function seedRoleActor(role: UserRole, fullName: string) {
    const userId = crypto.randomUUID();
    const mobile = nextMobile();
    testPrismaAdapter.seedTestUser({
      id: userId,
      mobile,
      role,
      fullName,
    });
    const token = cryptoUtil.signAccessToken({
      userId,
      mobile,
      role,
    });
    return { userId, mobile, role, token };
  }

  async function connectGoogleDriveAsSuperAdmin() {
    const superAdmin = await seedRoleActor(
      UserRole.SUPER_ADMIN,
      'Super Admin Vault Owner'
    );
    const authUrlRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/auth-url',
      { token: superAdmin.token, body: {} }
    );
    assert.equal(authUrlRes.status, 200);
    const state = authUrlRes.body.data.state;

    const cbRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/callback',
      {
        token: superAdmin.token,
        body: { code: 'valid_google_auth_code_123', state },
      }
    );
    assert.equal(cbRes.status, 200);
    assert.equal(cbRes.body.data.status, 'CONNECTED');
    return superAdmin;
  }

  it('rejects replay of a successfully consumed Google Drive OAuth state', async () => {
    const admin = await seedRoleActor(UserRole.SUPER_ADMIN, 'OAuth Replay Admin');
    const authUrlRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/auth-url',
      { token: admin.token, body: {} }
    );
    assert.equal(authUrlRes.status, 200);
    const state = authUrlRes.body.data.state;

    const firstCallback = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/callback',
      { token: admin.token, body: { code: 'valid_google_auth_code_123', state } }
    );
    assert.equal(firstCallback.status, 200);

    const replayCallback = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/callback',
      { token: admin.token, body: { code: 'valid_google_auth_code_123', state } }
    );
    assert.equal(replayCallback.status, 422);
    assert.match(String(replayCallback.body?.message ?? replayCallback.body?.error?.message ?? ''), /already been used|invalid|expired/i);
  });

  it('rejects Google Drive OAuth callback if the initiating Super Admin is deactivated', async () => {
    const admin = await seedRoleActor(UserRole.SUPER_ADMIN, 'Inactive OAuth Admin');
    const authUrlRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/auth-url',
      { token: admin.token, body: {} }
    );
    assert.equal(authUrlRes.status, 200);

    await prisma.user.update({
      where: { id: admin.userId },
      data: { isActive: false },
    });

    // The browser GET callback has no bearer token; it must independently revalidate
    // the initiating administrator before exchanging the authorization code.
    const callback = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/admin/storage/google-drive/callback?code=valid_google_auth_code_123&state=${encodeURIComponent(authUrlRes.body.data.state)}`
    );
    assert.equal(callback.status, 403);
  });

  it('1. Super Admin Google Drive OAuth 2.0 Flow, AES-256-GCM Encrypted Refresh Token Storage, and Credential Revocation', async () => {
    const superAdmin = await connectGoogleDriveAsSuperAdmin();

    // Verify encrypted refresh token is stored at rest and can be decrypted with the server key
    const configRow = await prisma.googleDriveStorageConfig.findUnique({
      where: { configKey: 'PRIMARY_GOOGLE_DRIVE' },
    });
    assert.ok(configRow);
    assert.equal(configRow.status, 'CONNECTED');
    assert.equal(configRow.rootFolderName, 'AYUVDWAR Medical Reports');
    assert.ok(configRow.encryptedRefreshToken.startsWith('v1:'));
    assert.ok(
      !configRow.encryptedRefreshToken.includes(
        '1//0g_test_offline_refresh_token_value'
      )
    );
    assert.equal(
      decryptOAuthTokenAtRest(configRow.encryptedRefreshToken),
      '1//0g_test_offline_refresh_token_value'
    );

    // Finance Admin and Patient cannot access Google Drive storage status or revoke credentials
    const financeAdmin = await seedRoleActor(
      UserRole.FINANCE_ADMIN,
      'Finance Admin'
    );
    const forbiddenStatus = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/storage/google-drive/status',
      { token: financeAdmin.token }
    );
    assert.equal(forbiddenStatus.status, 403);

    // Super Admin can revoke credentials immediately
    const revokeRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/revoke',
      {
        token: superAdmin.token,
        body: { reason: 'Security rotation test' },
      }
    );
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.data.status, 'REVOKED');
    assert.equal(revokeRes.body.data.isReadyForUploads, false);
  });

  it('2. Patient Medical Record Upload, Opaque Patient Folder Naming, Download & Cross-Patient Isolation (Patient A vs Patient B)', async () => {
    await connectGoogleDriveAsSuperAdmin();
    const patientA = await seedUserAndPatient('Ramesh Kumar Meena');
    const patientB = await seedUserAndPatient('Suresh Chand');

    // Patient A uploads a valid PDF prescription
    const uploadRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/medical-records',
      {
        token: patientA.token,
        body: {
          title: 'OPD Cardiac & Blood Pressure Prescription',
          category: 'PRESCRIPTION',
          hospitalOrLabName: 'CHC Todabhim',
          doctorName: 'Dr. R. K. Sharma',
          reportDate: '2026-11-20',
          notes: 'Continue morning tablet',
          fileName: 'cardiac_rx_nov2026.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.body.data.id;
    assert.equal(uploadRes.body.data.category, 'PRESCRIPTION');
    assert.equal(uploadRes.body.data.sourceType, 'PATIENT_UPLOADED');

    // Verify per-patient folder name uses opaque patient UUID, NEVER patient name or mobile number
    const folderNames = Array.from(driveFoldersByName.keys());
    assert.ok(folderNames.includes('AYUVDWAR Medical Reports'));
    assert.ok(folderNames.includes(`patient_${patientA.patient.id}`));
    for (const name of folderNames) {
      assert.ok(!name.includes('Ramesh'));
      assert.ok(!name.includes(patientA.mobile));
    }

    // Patient A can download own record (both JSON base64 and binary stream)
    const downloadJsonRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${docId}/download`,
      { token: patientA.token }
    );
    assert.equal(downloadJsonRes.status, 200);
    assert.equal(
      downloadJsonRes.body.data.fileContentBase64,
      VALID_SAMPLE_PDF_BASE64
    );

    const downloadBinRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${docId}/download?format=binary`,
      { token: patientA.token }
    );
    assert.equal(downloadBinRes.status, 200);
    assert.equal(downloadBinRes.headers['x-content-type-options'], 'nosniff');
    assert.ok(downloadBinRes.rawBuffer.equals(VALID_SAMPLE_PDF_BUFFER));

    // A corrupted private-storage object must never be delivered as a medical record.
    const storedDocForIntegrity = await prisma.medicalDocument.findUnique({
      where: { id: docId },
    });
    assert.ok(storedDocForIntegrity);
    const storedDriveFile = driveFilesById.get(storedDocForIntegrity.driveFileId);
    assert.ok(storedDriveFile);
    driveFilesById.set(storedDocForIntegrity.driveFileId, {
      ...storedDriveFile,
      content: Buffer.from('tampered medical report bytes', 'utf8'),
    });
    const corruptedDownloadRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${docId}/download`,
      { token: patientA.token }
    );
    assert.equal(corruptedDownloadRes.status, 503);
    driveFilesById.set(storedDocForIntegrity.driveFileId, storedDriveFile);

    // Patient B CANNOT view detail, download, share, or delete Patient A's record
    const crossDetail = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${docId}`,
      { token: patientB.token }
    );
    assert.equal(crossDetail.status, 403);

    const crossDownload = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${docId}/download`,
      { token: patientB.token }
    );
    assert.equal(crossDownload.status, 403);

    const crossDelete = await sendRequest(
      baseUrl,
      'DELETE',
      `/api/v1/patient/medical-records/${docId}`,
      { token: patientB.token }
    );
    assert.equal(crossDelete.status, 403);

    // Unauthenticated user gets 401
    const unauthRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${docId}/download`
    );
    assert.equal(unauthRes.status, 401);
  });

  it('3. Invalid File Types, Spoofed Magic Bytes, Executable Double Extensions & Disconnected Storage Handling', async () => {
    await connectGoogleDriveAsSuperAdmin();
    const patient = await seedUserAndPatient('Meera Devi');

    // Spoofed PDF (plain text / script bytes claiming to be application/pdf) -> rejected with 422
    const spoofedBase64 = Buffer.from(
      '<script>alert("xss")</script>',
      'utf8'
    ).toString('base64');

    const spoofedRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/medical-records',
      {
        token: patient.token,
        body: {
          title: 'Spoofed File',
          category: 'LAB_REPORT',
          reportDate: '2026-11-20',
          fileName: 'fake_report.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: spoofedBase64,
        },
      }
    );
    assert.equal(spoofedRes.status, 422);

    // Forbidden executable double extension -> rejected with 422
    const doubleExtRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/medical-records',
      {
        token: patient.token,
        body: {
          title: 'Malicious Double Extension',
          category: 'LAB_REPORT',
          reportDate: '2026-11-20',
          fileName: 'report.exe.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(doubleExtRes.status, 422);

    // Simulated Google Drive upstream failure -> returns 503 SERVICE_UNAVAILABLE and never creates a fake DB record
    simulateDriveFailure = true;
    const driveFailRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/medical-records',
      {
        token: patient.token,
        body: {
          title: 'Upload During Drive Outage',
          category: 'LAB_REPORT',
          reportDate: '2026-11-20',
          fileName: 'valid.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(driveFailRes.status, 503);

    const listAfterFailure = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records',
      { token: patient.token }
    );
    assert.equal(listAfterFailure.body.data.totalCount, 0);
  });

  it('4. Authorized Laboratory Partner Workflow & Cross-Lab Isolation (Lab A vs Lab B)', async () => {
    await connectGoogleDriveAsSuperAdmin();
    const patient = await seedUserAndPatient('Kailash Meena');
    const labUserA = await seedRoleActor(UserRole.STAFF_NURSE, 'Todabhim PathLab A');
    const labUserB = await seedRoleActor(UserRole.STAFF_NURSE, 'Jaipur PathLab B');

    const labProfileA = await prisma.partnerProfile.create({
      data: {
        userId: labUserA.userId,
        partnerCategory: PartnerCategory.LABORATORY,
        displayName: 'Todabhim Diagnostics & PathLab A',
        registrationNumberEncrypted: 'enc_reg_a',
        licenseNumberHash: `hash_lab_a_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-LAB-***01',
        licenseAuthority: 'Rajasthan Clinical Establishment Board',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'NABL Accredited Pathology Laboratory',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });

    const labProfileB = await prisma.partnerProfile.create({
      data: {
        userId: labUserB.userId,
        partnerCategory: PartnerCategory.LABORATORY,
        displayName: 'Jaipur PathLab B',
        registrationNumberEncrypted: 'enc_reg_b',
        licenseNumberHash: `hash_lab_b_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-LAB-***02',
        licenseAuthority: 'Rajasthan Clinical Establishment Board',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Pathology Lab',
        serviceCity: 'Jaipur',
        servicePincode: '302001',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });

    const serviceA = await prisma.partnerServiceCatalog.create({
      data: {
        partnerProfileId: labProfileA.id,
        serviceCode: 'CBC_PANEL_01',
        title: 'Complete Blood Count (CBC) & ESR',
        description: 'Automated 5-part hematology analyzer panel',
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        basePricePaise: 35000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
        approvalStatus: ServiceApprovalStatus.APPROVED,
        isActive: true,
      },
    });

    const slotA = await prisma.partnerAvailabilitySlot.create({
      data: {
        partnerProfileId: labProfileA.id,
        serviceCatalogId: serviceA.id,
        slotStartTime: new Date(Date.now() + 3600_000),
        slotEndTime: new Date(Date.now() + 7200_000),
        maxConcurrentCapacity: 2,
        bookedCount: 1,
      },
    });

    const commission = await prisma.platformCommissionConfig.create({
      data: {
        scopeType: 'GLOBAL_DEFAULT',
        commissionBasisPoints: 500,
        homeVisitFeeCommissionBps: 500,
        isActive: true,
        configuredByAdminUserId: labUserA.userId,
        reason: 'Default',
      },
    });

    const mktConsent = await prisma.patientConsent.create({
      data: {
        patientUserId: patient.userId,
        patientProfileId: patient.patient.id,
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
        grantedAt: new Date(),
      },
    });

    const bookingForLabA = await prisma.marketplaceBooking.create({
      data: {
        idempotencyKey: `idem_lab_a_${crypto.randomUUID()}`,
        patientId: patient.patient.id,
        bookedByUserId: patient.userId,
        consentId: mktConsent.id,
        partnerProfileId: labProfileA.id,
        partnerCategorySnapshot: PartnerCategory.LABORATORY,
        serviceCatalogId: serviceA.id,
        availabilitySlotId: slotA.id,
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        startDateTime: slotA.slotStartTime,
        endDateTime: slotA.slotEndTime,
        quotedBasePricePaise: 35000,
        quotedHomeVisitFeePaise: 5000,
        grossTotalAmountPaise: 40000,
        appliedCommissionConfigId: commission.id,
        appliedCommissionBps: 500,
        appliedHomeVisitCommissionBps: 500,
        platformServiceCommissionPaise: 1750,
        platformHomeVisitCommissionPaise: 250,
        platformCommissionPaise: 2000,
        partnerServiceSharePaise: 33250,
        partnerHomeVisitSharePaise: 4750,
        partnerNetPayablePaise: 38000,
        bookingStatus: MarketplaceBookingStatus.IN_PROGRESS,
      },
    });

    // Lab B attempts to upload a report for Lab A's booking -> strictly blocked with 403
    const crossLabUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUserB.token,
        body: {
          bookingId: bookingForLabA.id,
          title: 'Unauthorized Cross-Lab Report',
          reportDate: '2026-11-21',
          fileName: 'cross_lab.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(crossLabUpload.status, 403);

    // A legitimate report requires the full recorded collection -> receipt -> processing path.
    for (const status of ['SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING']) {
      const stageRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
        {
          token: labUserA.token,
          body: {
            sampleType: 'BLOOD',
            sampleBarcode: 'CBC-LABA-2026-01',
            status,
          },
        }
      );
      assert.equal(stageRes.status, 200);
      assert.equal(stageRes.body.data.status, status);
    }

    // Lab A uploads the report for its own linked booking -> succeeds (201)
    const validLabUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUserA.token,
        body: {
          bookingId: bookingForLabA.id,
          title: 'Complete Blood Count (CBC) Verified Report',
          doctorName: 'Dr. Anil Verma (MD Pathology)',
          reportDate: '2026-11-21',
          notes: 'Hemoglobin 13.8 g/dL - Normal range',
          fileName: 'cbc_report_verified.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(validLabUpload.status, 201);
    assert.equal(validLabUpload.body.data.sourceType, 'LAB_PARTNER_UPLOADED');
    assert.equal(validLabUpload.body.data.isLabVerifiedReport, true);

    // Patient immediately sees the verified lab report in their own Medical Records
    const patientRecordsRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records?sourceType=LAB_PARTNER_UPLOADED',
      { token: patient.token }
    );
    assert.equal(patientRecordsRes.status, 200);
    assert.equal(patientRecordsRes.body.data.labReportCount, 1);
    assert.equal(
      patientRecordsRes.body.data.items[0].title,
      'Complete Blood Count (CBC) Verified Report'
    );
  });

  it('5. Patient-Consented Doctor Sharing, Access Audit Trail, Immediate Revocation & Expiry Enforcement', async () => {
    await connectGoogleDriveAsSuperAdmin();
    const patient = await seedUserAndPatient('Sunita Sharma');
    const doctorUser = await seedRoleActor(UserRole.DOCTOR, 'Dr. Priya Meena');
    const otherDoctorUser = await seedRoleActor(
      UserRole.DOCTOR,
      'Dr. Unrelated Provider'
    );

    const doctorProfile = await prisma.partnerProfile.create({
      data: {
        userId: doctorUser.userId,
        partnerCategory: PartnerCategory.DOCTOR,
        displayName: 'Dr. Priya Meena (MBBS, MD General Medicine)',
        registrationNumberEncrypted: 'enc_doc_1',
        licenseNumberHash: `hash_doc_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RMC-***99',
        licenseAuthority: 'Rajasthan Medical Council',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'MBBS, MD Medicine',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });

    // Patient uploads a diagnostic report
    const uploadRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/medical-records',
      {
        token: patient.token,
        body: {
          title: 'Thyroid Profile (T3, T4, TSH)',
          category: 'DIAGNOSTIC_REPORT',
          reportDate: '2026-11-22',
          fileName: 'thyroid_panel.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.body.data.id;

    // A verified pharmacy is not an eligible clinical-record recipient.
    const pharmacyUser = await seedRoleActor(UserRole.PHARMACY, 'Verified Pharmacy');
    const pharmacyProfile = await prisma.partnerProfile.create({
      data: {
        userId: pharmacyUser.userId,
        partnerCategory: PartnerCategory.PHARMACY,
        displayName: 'Todabhim Medical Store',
        registrationNumberEncrypted: 'enc_pharmacy_1',
        licenseNumberHash: `hash_pharmacy_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-PH-***11',
        licenseAuthority: 'Rajasthan Pharmacy Council',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Licensed Pharmacy',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });
    const verifiedProvidersRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records/providers/verified',
      { token: patient.token }
    );
    assert.equal(verifiedProvidersRes.status, 200);
    assert.equal(
      verifiedProvidersRes.body.data.items.some(
        (provider: any) => provider.partnerProfileId === doctorProfile.id
      ),
      true,
      'An active verified doctor with the matching provider role must be offered for consented sharing'
    );
    assert.equal(
      verifiedProvidersRes.body.data.items.some(
        (provider: any) => provider.partnerProfileId === pharmacyProfile.id
      ),
      false,
      'A verified pharmacy must not be offered as a clinical-record recipient'
    );

    const pharmacyShareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: pharmacyProfile.id,
          purpose: 'Medication purchase',
          expiresInHours: 48,
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(pharmacyShareRes.status, 422);

    // A category/role mismatch must not appear in the recipient list or pass direct API validation.
    const mismatchedRoleUser = await seedRoleActor(
      UserRole.PHARMACY,
      'Mismatched Role Pharmacy'
    );
    const mismatchedRoleProfile = await prisma.partnerProfile.create({
      data: {
        userId: mismatchedRoleUser.userId,
        partnerCategory: PartnerCategory.DOCTOR,
        displayName: 'Mismatched Pharmacy Doctor Profile',
        registrationNumberEncrypted: 'enc_mismatch_1',
        licenseNumberHash: `hash_mismatch_${crypto.randomUUID()}`,
        licenseNumberMasked: 'MISMATCH-***01',
        licenseAuthority: 'Test Authority',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Invalid role/category combination',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
      },
    });
    const mismatchedRoleShareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: mismatchedRoleProfile.id,
          purpose: 'Invalid role/category test',
          expiresInHours: 48,
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(mismatchedRoleShareRes.status, 422);

    // A verified but deactivated account must be excluded and rejected by the direct share endpoint.
    const inactiveDoctor = await seedRoleActor(
      UserRole.DOCTOR,
      'Inactive Verified Doctor'
    );
    const inactiveDoctorProfile = await prisma.partnerProfile.create({
      data: {
        userId: inactiveDoctor.userId,
        partnerCategory: PartnerCategory.DOCTOR,
        displayName: 'Inactive Verified Doctor',
        registrationNumberEncrypted: 'enc_inactive_doc_1',
        licenseNumberHash: `hash_inactive_doc_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RMC-***00',
        licenseAuthority: 'Rajasthan Medical Council',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'MBBS',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
      },
    });
    await prisma.user.update({
      where: { id: inactiveDoctor.userId },
      data: { isActive: false },
    });
    const refreshedVerifiedProvidersRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records/providers/verified',
      { token: patient.token }
    );
    assert.equal(refreshedVerifiedProvidersRes.status, 200);
    assert.equal(
      refreshedVerifiedProvidersRes.body.data.items.some(
        (provider: any) => provider.partnerProfileId === mismatchedRoleProfile.id
      ),
      false,
      'A verified profile whose User.role does not match PartnerCategory must not be listed'
    );
    assert.equal(
      refreshedVerifiedProvidersRes.body.data.items.some(
        (provider: any) => provider.partnerProfileId === inactiveDoctorProfile.id
      ),
      false,
      'An inactive verified provider must not be listed for sharing'
    );
    const inactiveDoctorShareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: inactiveDoctorProfile.id,
          purpose: 'Inactive provider test',
          expiresInHours: 48,
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(inactiveDoctorShareRes.status, 422);

    // Patient shares the report with Dr. Priya Meena
    const shareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: doctorProfile.id,
          purpose: 'Endocrinology follow-up consultation',
          expiresInHours: 48,
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(shareRes.status, 201);
    const shareId = shareRes.body.data.id;

    // Dr. Priya Meena lists records shared with her and downloads the report
    const sharedListRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/medical-records/shared-with-me',
      { token: doctorUser.token }
    );
    assert.equal(sharedListRes.status, 200);
    assert.equal(sharedListRes.body.data.totalActiveCount, 1);

    const doctorDownloadRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/partner/medical-records/shared-with-me/${shareId}/download`,
      { token: doctorUser.token }
    );
    assert.equal(doctorDownloadRes.status, 200);
    assert.equal(
      doctorDownloadRes.body.data.fileContentBase64,
      VALID_SAMPLE_PDF_BASE64
    );

    // Another doctor who was NOT granted the share is blocked with 403
    const wrongDoctorRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/partner/medical-records/shared-with-me/${shareId}/download`,
      { token: otherDoctorUser.token }
    );
    assert.equal(wrongDoctorRes.status, 403);

    // Patient sees the doctor's access event in their audit log
    const patientAuditRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records/shares',
      { token: patient.token }
    );
    assert.equal(patientAuditRes.status, 200);
    assert.equal(patientAuditRes.body.data.shares[0].accessCount, 1);
    assert.ok(
      patientAuditRes.body.data.accessLogs.some(
        (l: any) => l.actionType === 'PROVIDER_ACCESSED_SHARED_DOCUMENT'
      )
    );

    // Patient revokes the share -> Dr. Priya Meena is IMMEDIATELY blocked (403)
    const revokeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/shares/${shareId}/revoke`,
      { token: patient.token, body: {} }
    );
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.data.status, 'REVOKED');

    const downloadAfterRevoke = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/partner/medical-records/shared-with-me/${shareId}/download`,
      { token: doctorUser.token }
    );
    assert.equal(downloadAfterRevoke.status, 403);

    // A withdrawn care-record consent immediately hides and blocks an otherwise active share.
    const secondShareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: doctorProfile.id,
          purpose: 'Short window check',
          expiresInHours: 1,
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(secondShareRes.status, 201);
    const expiredShareId = secondShareRes.body.data.id;

    await prisma.patientConsent.update({
      where: {
        patientUserId_purpose: {
          patientUserId: patient.userId,
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        },
      },
      data: { isGranted: false, revokedAt: new Date() },
    });

    const listAfterConsentWithdrawal = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/medical-records/shared-with-me',
      { token: doctorUser.token }
    );
    assert.equal(listAfterConsentWithdrawal.status, 200);
    assert.equal(listAfterConsentWithdrawal.body.data.totalActiveCount, 0);

    const downloadAfterConsentWithdrawal = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/partner/medical-records/shared-with-me/${expiredShareId}/download`,
      { token: doctorUser.token }
    );
    assert.equal(downloadAfterConsentWithdrawal.status, 403);

    await prisma.patientConsent.update({
      where: {
        patientUserId_purpose: {
          patientUserId: patient.userId,
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        },
      },
      data: { isGranted: true, revokedAt: null, grantedAt: new Date() },
    });
    await prisma.medicalDocumentShare.update({
      where: { id: expiredShareId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const downloadAfterExpiry = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/partner/medical-records/shared-with-me/${expiredShareId}/download`,
      { token: doctorUser.token }
    );
    assert.equal(downloadAfterExpiry.status, 403);
  });

  it('6. 6-Stage Lab Sample Lifecycle Tracking, Barcode Uniqueness, Mandatory Recollection/Rejection Reason & Cross-Lab Isolation', async () => {
    await connectGoogleDriveAsSuperAdmin();
    const patient = await seedUserAndPatient('Mohan Lal');
    const labUserA = await seedRoleActor(UserRole.STAFF_NURSE, 'Sample Tracking Lab A');
    const labUserB = await seedRoleActor(UserRole.STAFF_NURSE, 'Sample Tracking Lab B');

    const labProfileA = await prisma.partnerProfile.create({
      data: {
        userId: labUserA.userId,
        partnerCategory: PartnerCategory.LABORATORY,
        displayName: 'Todabhim Central Pathology Lab A',
        registrationNumberEncrypted: 'enc_reg_sample_a',
        licenseNumberHash: `hash_sample_a_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-LAB-***11',
        licenseAuthority: 'Rajasthan Clinical Establishment Board',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'NABL Pathology Lab',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });

    await prisma.partnerProfile.create({
      data: {
        userId: labUserB.userId,
        partnerCategory: PartnerCategory.LABORATORY,
        displayName: 'Karauli Pathology Lab B',
        registrationNumberEncrypted: 'enc_reg_sample_b',
        licenseNumberHash: `hash_sample_b_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-LAB-***22',
        licenseAuthority: 'Rajasthan Clinical Establishment Board',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Pathology Lab',
        serviceCity: 'Karauli',
        servicePincode: '322241',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });

    const serviceA = await prisma.partnerServiceCatalog.create({
      data: {
        partnerProfileId: labProfileA.id,
        serviceCode: 'LIPID_PROFILE_01',
        title: 'Comprehensive Lipid & Liver Panel',
        description: 'Fasting lipid and hepatic panel',
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        basePricePaise: 60000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
        approvalStatus: ServiceApprovalStatus.APPROVED,
        isActive: true,
      },
    });

    const slotA = await prisma.partnerAvailabilitySlot.create({
      data: {
        partnerProfileId: labProfileA.id,
        serviceCatalogId: serviceA.id,
        slotStartTime: new Date(Date.now() + 3600_000),
        slotEndTime: new Date(Date.now() + 7200_000),
        maxConcurrentCapacity: 4,
        bookedCount: 2,
      },
    });

    const commission = await prisma.platformCommissionConfig.create({
      data: {
        scopeType: 'GLOBAL_DEFAULT',
        commissionBasisPoints: 500,
        homeVisitFeeCommissionBps: 500,
        isActive: true,
        configuredByAdminUserId: labUserA.userId,
        reason: 'Default',
      },
    });

    const mktConsent = await prisma.patientConsent.create({
      data: {
        patientUserId: patient.userId,
        patientProfileId: patient.patient.id,
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
        grantedAt: new Date(),
      },
    });

    const booking1 = await prisma.marketplaceBooking.create({
      data: {
        idempotencyKey: `idem_sample_1_${crypto.randomUUID()}`,
        patientId: patient.patient.id,
        bookedByUserId: patient.userId,
        consentId: mktConsent.id,
        partnerProfileId: labProfileA.id,
        partnerCategorySnapshot: PartnerCategory.LABORATORY,
        serviceCatalogId: serviceA.id,
        availabilitySlotId: slotA.id,
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        startDateTime: slotA.slotStartTime,
        endDateTime: slotA.slotEndTime,
        quotedBasePricePaise: 60000,
        quotedHomeVisitFeePaise: 5000,
        grossTotalAmountPaise: 65000,
        appliedCommissionConfigId: commission.id,
        appliedCommissionBps: 500,
        appliedHomeVisitCommissionBps: 500,
        platformServiceCommissionPaise: 3000,
        platformHomeVisitCommissionPaise: 250,
        platformCommissionPaise: 3250,
        partnerServiceSharePaise: 57000,
        partnerHomeVisitSharePaise: 4750,
        partnerNetPayablePaise: 61750,
        bookingStatus: MarketplaceBookingStatus.PARTNER_ACCEPTED,
      },
    });

    const booking2 = await prisma.marketplaceBooking.create({
      data: {
        idempotencyKey: `idem_sample_2_${crypto.randomUUID()}`,
        patientId: patient.patient.id,
        bookedByUserId: patient.userId,
        consentId: mktConsent.id,
        partnerProfileId: labProfileA.id,
        partnerCategorySnapshot: PartnerCategory.LABORATORY,
        serviceCatalogId: serviceA.id,
        availabilitySlotId: slotA.id,
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        startDateTime: slotA.slotStartTime,
        endDateTime: slotA.slotEndTime,
        quotedBasePricePaise: 60000,
        quotedHomeVisitFeePaise: 5000,
        grossTotalAmountPaise: 65000,
        appliedCommissionConfigId: commission.id,
        appliedCommissionBps: 500,
        appliedHomeVisitCommissionBps: 500,
        platformServiceCommissionPaise: 3000,
        platformHomeVisitCommissionPaise: 250,
        platformCommissionPaise: 3250,
        partnerServiceSharePaise: 57000,
        partnerHomeVisitSharePaise: 4750,
        partnerNetPayablePaise: 61750,
        bookingStatus: MarketplaceBookingStatus.CONFIRMED,
      },
    });

    // Cross-lab isolation: Lab B cannot update sample status for Lab A's booking (403)
    const crossLabSampleUpdate = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking1.id}/sample-status`,
      {
        token: labUserB.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90001',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(crossLabSampleUpdate.status, 403);

    // Stage 1: SAMPLE_COLLECTED
    const stage1 = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking1.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90001',
          status: 'SAMPLE_COLLECTED',
          collectorName: 'Rajesh Phlebotomist',
        },
      }
    );
    assert.equal(stage1.status, 200);
    assert.equal(stage1.body.data.status, 'SAMPLE_COLLECTED');
    assert.equal(stage1.body.data.sampleBarcode, 'NA-BC-90001');
    assert.ok(stage1.body.data.collectedAt);

    // Barcode uniqueness: Booking 2 cannot reuse barcode NA-BC-90001 -> 409 CONFLICT
    const duplicateBarcodeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'URINE',
          sampleBarcode: 'NA-BC-90001',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(duplicateBarcodeRes.status, 409);

    // Stage 2 & 3: RECEIVED_AT_LAB -> PROCESSING
    const stage2 = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking1.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90001',
          status: 'RECEIVED_AT_LAB',
        },
      }
    );
    assert.equal(stage2.status, 200);
    assert.ok(stage2.body.data.receivedAtLabAt);

    const stage3 = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking1.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90001',
          status: 'PROCESSING',
        },
      }
    );
    assert.equal(stage3.status, 200);
    assert.equal(stage3.body.data.eventHistory.length, 3);

    // REPORT_READY cannot be asserted manually; a report document must be uploaded.
    const manualReportReadyRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking1.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90001',
          status: 'REPORT_READY',
        },
      }
    );
    assert.equal(manualReportReadyRes.status, 422);

    // A sample already in PROCESSING cannot move backwards to SAMPLE_COLLECTED.
    const invalidRegressionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking1.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90001',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(invalidRegressionRes.status, 409);

    // A new booking must begin with a collected sample before it can require recollection.
    const initialBooking2SampleRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90002',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(initialBooking2SampleRes.status, 200);

    // Mandatory reason enforcement: RECOLLECTION_REQUIRED or REJECTED without reason -> 422
    const missingReasonRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90002',
          status: 'RECOLLECTION_REQUIRED',
        },
      }
    );
    assert.equal(missingReasonRes.status, 422);

    const validRecollectionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90002',
          status: 'RECOLLECTION_REQUIRED',
          reason: 'Sample hemolyzed during transit; fresh fasting draw required',
        },
      }
    );
    assert.equal(validRecollectionRes.status, 200);
    assert.equal(
      validRecollectionRes.body.data.status,
      'RECOLLECTION_REQUIRED'
    );

    // Verify Lab Dashboard Overview returns summary counts, UPI VPA-only payout mode, and barcode search filter
    const dashboardRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/lab-dashboard/overview?search=NA-BC-90001',
      { token: labUserA.token }
    );
    assert.equal(dashboardRes.status, 200);
    assert.equal(dashboardRes.body.data.summary.totalBookings, 2);
    assert.equal(dashboardRes.body.data.summary.samplesInProcessingCount, 1);
    assert.equal(dashboardRes.body.data.summary.recollectionOrRejectedCount, 1);
    assert.equal(dashboardRes.body.data.payoutSummary.payoutMode, 'UPI_VPA_ONLY');
    assert.equal(dashboardRes.body.data.items.length, 1);
    assert.equal(
      dashboardRes.body.data.items[0].sampleTracking.sampleBarcode,
      'NA-BC-90001'
    );

    // Recollection starts a fresh sample lifecycle and requires a new barcode.
    const sameBarcodeRecollectionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90002',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(sameBarcodeRecollectionRes.status, 409);

    const freshRecollectionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90003',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(freshRecollectionRes.status, 200);
    assert.equal(freshRecollectionRes.body.data.status, 'SAMPLE_COLLECTED');
    assert.equal(freshRecollectionRes.body.data.sampleBarcode, 'NA-BC-90003');
    assert.equal(freshRecollectionRes.body.data.eventHistory.length, 3);

    const rejectFreshSampleRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90003',
          status: 'REJECTED',
          reason: 'Insufficient sample volume after recollection',
        },
      }
    );
    assert.equal(rejectFreshSampleRes.status, 200);
    assert.equal(rejectFreshSampleRes.body.data.status, 'REJECTED');

    const rejectedBarcodeReuseRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90003',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(rejectedBarcodeReuseRes.status, 409);

    const afterRejectionCollectionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking2.id}/sample-status`,
      {
        token: labUserA.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-BC-90004',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(afterRejectionCollectionRes.status, 200);
    assert.equal(afterRejectionCollectionRes.body.data.sampleBarcode, 'NA-BC-90004');
    assert.equal(afterRejectionCollectionRes.body.data.reportReadyAt, null);
  });

  it('7. Duplicate Lab Report Upload Protection, Explicit Replacement & Automatic REPORT_READY Transition', async () => {
    await connectGoogleDriveAsSuperAdmin();
    const patient = await seedUserAndPatient('Gopal Prasad');
    const labUser = await seedRoleActor(UserRole.STAFF_NURSE, 'Duplicate Guard Lab');

    const labProfile = await prisma.partnerProfile.create({
      data: {
        userId: labUser.userId,
        partnerCategory: PartnerCategory.LABORATORY,
        displayName: 'NityaAyu Verified PathLab',
        registrationNumberEncrypted: 'enc_reg_dup',
        licenseNumberHash: `hash_dup_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-LAB-***55',
        licenseAuthority: 'Rajasthan Clinical Establishment Board',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Pathology Lab',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
        isPubliclyListed: true,
        isAcceptingBookings: true,
      },
    });

    const service = await prisma.partnerServiceCatalog.create({
      data: {
        partnerProfileId: labProfile.id,
        serviceCode: 'HBA1C_01',
        title: 'HbA1c Glycated Hemoglobin Test',
        description: '3-month average blood glucose monitoring',
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        basePricePaise: 45000,
        homeVisitFeePaise: 0,
        durationMinutes: 20,
        approvalStatus: ServiceApprovalStatus.APPROVED,
        isActive: true,
      },
    });

    const slot = await prisma.partnerAvailabilitySlot.create({
      data: {
        partnerProfileId: labProfile.id,
        serviceCatalogId: service.id,
        slotStartTime: new Date(Date.now() + 3600_000),
        slotEndTime: new Date(Date.now() + 7200_000),
        maxConcurrentCapacity: 2,
        bookedCount: 1,
      },
    });

    const commission = await prisma.platformCommissionConfig.create({
      data: {
        scopeType: 'GLOBAL_DEFAULT',
        commissionBasisPoints: 500,
        homeVisitFeeCommissionBps: 500,
        isActive: true,
        configuredByAdminUserId: labUser.userId,
        reason: 'Default',
      },
    });

    const mktConsent = await prisma.patientConsent.create({
      data: {
        patientUserId: patient.userId,
        patientProfileId: patient.patient.id,
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
        isGranted: true,
        consentVersion: '1.0',
        grantedAt: new Date(),
      },
    });

    const booking = await prisma.marketplaceBooking.create({
      data: {
        idempotencyKey: `idem_dup_${crypto.randomUUID()}`,
        patientId: patient.patient.id,
        bookedByUserId: patient.userId,
        consentId: mktConsent.id,
        partnerProfileId: labProfile.id,
        partnerCategorySnapshot: PartnerCategory.LABORATORY,
        serviceCatalogId: service.id,
        availabilitySlotId: slot.id,
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        startDateTime: slot.slotStartTime,
        endDateTime: slot.slotEndTime,
        quotedBasePricePaise: 45000,
        quotedHomeVisitFeePaise: 0,
        grossTotalAmountPaise: 45000,
        appliedCommissionConfigId: commission.id,
        appliedCommissionBps: 500,
        appliedHomeVisitCommissionBps: 500,
        platformServiceCommissionPaise: 2250,
        platformHomeVisitCommissionPaise: 0,
        platformCommissionPaise: 2250,
        partnerServiceSharePaise: 42750,
        partnerHomeVisitSharePaise: 0,
        partnerNetPayablePaise: 42750,
        bookingStatus: MarketplaceBookingStatus.IN_PROGRESS,
      },
    });

    // A brand-new sample cannot jump directly to PROCESSING.
    const skippedCollectionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking.id}/sample-status`,
      {
        token: labUser.token,
        body: {
          sampleType: 'BLOOD',
          sampleBarcode: 'NA-HBA1C-7701',
          status: 'PROCESSING',
        },
      }
    );
    assert.equal(skippedCollectionRes.status, 409);

    // A report cannot be uploaded when no sample-tracking lifecycle exists.
    const skippedLifecycleUploadRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUser.token,
        body: {
          bookingId: booking.id,
          title: 'Premature HbA1c Report',
          reportDate: '2026-11-23',
          fileName: 'premature_hba1c.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
          sampleBarcode: 'NA-HBA1C-7701',
          sampleType: 'BLOOD',
        },
      }
    );
    assert.equal(skippedLifecycleUploadRes.status, 409);

    // Report upload must follow an explicit collection, receipt, and processing lifecycle.
    for (const status of ['SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING']) {
      const stageRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/partner/lab-bookings/${booking.id}/sample-status`,
        {
          token: labUser.token,
          body: {
            sampleType: 'BLOOD',
            sampleBarcode: 'NA-HBA1C-7701',
            status,
          },
        }
      );
      assert.equal(stageRes.status, 200);
      assert.equal(stageRes.body.data.status, status);
    }

    // First upload succeeds and automatically transitions sample status to REPORT_READY
    const firstUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUser.token,
        body: {
          bookingId: booking.id,
          title: 'HbA1c Final Lab Report',
          doctorName: 'Dr. S. K. Jain',
          reportDate: '2026-11-23',
          fileName: 'hba1c_report.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
          sampleBarcode: 'NA-HBA1C-7701',
          sampleType: 'BLOOD',
        },
      }
    );
    assert.equal(firstUpload.status, 201);
    assert.equal(firstUpload.body.data.sampleStatus, 'REPORT_READY');
    assert.equal(firstUpload.body.data.sampleBarcode, 'NA-HBA1C-7701');

    // Duplicate upload with same booking + title/checksum when replaceExisting=false -> 409 CONFLICT
    const duplicateUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUser.token,
        body: {
          bookingId: booking.id,
          title: 'HbA1c Final Lab Report',
          reportDate: '2026-11-23',
          fileName: 'hba1c_report.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(duplicateUpload.status, 409);

    // Explicit replacement when replaceExisting=true -> succeeds (201) and supersedes prior document
    const replacementUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUser.token,
        body: {
          bookingId: booking.id,
          title: 'HbA1c Final Lab Report',
          doctorName: 'Dr. S. K. Jain (Corrected)',
          reportDate: '2026-11-23',
          fileName: 'hba1c_report_v2.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
          sampleBarcode: 'NA-HBA1C-7701',
          sampleType: 'BLOOD',
          replaceExisting: true,
        },
      }
    );
    assert.equal(replacementUpload.status, 201);

    // Patient sees exactly 1 active lab report with REPORT_READY sample status
    const patientList = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records',
      { token: patient.token }
    );
    assert.equal(patientList.status, 200);
    assert.equal(patientList.body.data.labReportCount, 1);
    assert.equal(patientList.body.data.items[0].sampleStatus, 'REPORT_READY');
    assert.equal(patientList.body.data.items[0].sampleBarcode, 'NA-HBA1C-7701');
  });

  it('8. Google Drive OAuth Missing Refresh Token Rejection & Super Admin Storage Health Check', async () => {
    const superAdmin = await seedRoleActor(
      UserRole.SUPER_ADMIN,
      'Health Check Super Admin'
    );
    const financeAdmin = await seedRoleActor(
      UserRole.FINANCE_ADMIN,
      'Blocked Finance Admin'
    );

    // 8a. Reject OAuth callback if Google does not return a genuine offline refresh_token
    const authUrlRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/auth-url',
      { token: superAdmin.token, body: {} }
    );
    assert.equal(authUrlRes.status, 200);
    const badState = authUrlRes.body.data.state;

    googleDriveStorageProvider.setCustomHttpTransportForTesting(async (url) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return {
          status: 200,
          json: async () => ({
            access_token: 'ya29.access_only_no_refresh_token',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
        };
      }
      return { status: 200, json: async () => ({}) };
    });

    const missingRefreshRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/callback',
      {
        token: superAdmin.token,
        body: { code: 'code_without_refresh_token', state: badState },
      }
    );
    assert.equal(missingRefreshRes.status, 400);

    // 8b. Reconnect properly and run Super Admin Storage Health Check
    // Restore valid OAuth token transport via connectGoogleDriveAsSuperAdmin after resetting custom transport
    googleDriveStorageProvider.setCustomHttpTransportForTesting(async (url) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return {
          status: 200,
          json: async () => ({
            access_token: 'ya29.healthy_access_token',
            refresh_token: '1//0g_healthy_offline_refresh_token',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
        };
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
        return {
          status: 200,
          json: async () => ({
            user: {
              emailAddress: 'vault-storage@nityaayu.co.in',
              displayName: 'AYUVDWAR Clinical Vault',
            },
          }),
        };
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/files')) {
        return {
          status: 200,
          json: async () => ({
            id: 'gdrive_root_folder_id',
            name: 'AYUVDWAR Medical Reports',
            trashed: false,
            files: [],
          }),
        };
      }
      return { status: 200, json: async () => ({}) };
    });

    const connectedAdmin = await connectGoogleDriveAsSuperAdmin();

    // Finance Admin is strictly forbidden from calling health-check (403)
    const forbiddenHealth = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/health-check',
      { token: financeAdmin.token, body: {} }
    );
    assert.equal(forbiddenHealth.status, 403);

    // Super Admin runs live health check -> returns HEALTHY and records lastHealthCheckAt
    const healthRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/health-check',
      { token: connectedAdmin.token, body: {} }
    );
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.data.lastHealthCheckStatus, 'HEALTHY');
    assert.ok(healthRes.body.data.lastHealthCheckAt);
  });
});
