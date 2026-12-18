import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  AuditAction,
  ConsentPurpose,
  MarketplaceBookingStatus,
  MarketplaceSettlementStatus,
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
    const labUserA = await seedRoleActor(UserRole.LAB, 'Todabhim PathLab A');
    const labUserB = await seedRoleActor(UserRole.LAB, 'Jaipur PathLab B');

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

    await prisma.partnerSettlementLedger.create({
      data: {
        bookingId: bookingForLabA.id,
        partnerProfileId: labProfileA.id,
        grossBookingAmountPaise: 40000,
        platformCommissionPaise: 2000,
        initialPartnerPayablePaise: 38000,
        finalPartnerPayablePaise: 38000,
        settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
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

    const reportBeforeProcessing = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUserA.token,
        body: {
          bookingId: bookingForLabA.id,
          title: 'Premature CBC Report',
          reportDate: '2026-11-21',
          fileName: 'premature_cbc.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(reportBeforeProcessing.status, 422);

    const crossLabSampleUpdate = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserB.token, body: { status: 'SAMPLE_COLLECTED', collectionMode: 'LAB_WALK_IN' } }
    );
    assert.equal(crossLabSampleUpdate.status, 403);

    const prematureCompletion = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingForLabA.id}/complete`,
      { token: labUserA.token }
    );
    assert.equal(prematureCompletion.status, 422);

    const skippedSampleStep = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'PROCESSING' } }
    );
    assert.equal(skippedSampleStep.status, 409);

    const homeCollectionMissingDetails = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'SAMPLE_COLLECTED', collectionMode: 'HOME_COLLECTION' } }
    );
    assert.equal(homeCollectionMissingDetails.status, 422);

    const homeCollectionMissingModeDetails = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'SAMPLE_COLLECTED' } }
    );
    assert.equal(homeCollectionMissingModeDetails.status, 422);

    const walkInMissingSampleType = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'SAMPLE_COLLECTED', collectionMode: 'LAB_WALK_IN' } }
    );
    assert.equal(walkInMissingSampleType.status, 422);

    const homeCollectionInvalidMobile = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'SAMPLE_COLLECTED', collectionMode: 'HOME_COLLECTION', collectorName: 'Test Collector', collectorMobile: '12345', collectionAddress: 'Test address' } }
    );
    assert.equal(homeCollectionInvalidMobile.status, 422);

    const collectedSample = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'SAMPLE_COLLECTED', sampleType: 'URINE', collectionMode: 'LAB_WALK_IN', collectorName: 'Test Collector', collectorMobile: '9876543210', collectionAddress: 'Test address', notes: 'Collected at patient centre' } }
    );
    assert.equal(collectedSample.status, 200, JSON.stringify(collectedSample.body));
    assert.match(collectedSample.body.data.sampleBarcode, /^AYU-[A-F0-9]{8}$/);
    assert.equal(collectedSample.body.data.status, 'SAMPLE_COLLECTED');
    assert.equal(collectedSample.body.data.sampleType, 'URINE');
    assert.equal(collectedSample.body.data.collectionMode, 'LAB_WALK_IN');

    const changedSampleType = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'RECEIVED_AT_LAB', sampleType: 'BLOOD' } }
    );
    assert.equal(changedSampleType.status, 409);

    const changedSampleBarcode = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'RECEIVED_AT_LAB', sampleBarcode: 'AYU-CHANGED-123' } }
    );
    assert.equal(changedSampleBarcode.status, 409);

    const receivedSample = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'RECEIVED_AT_LAB' } }
    );
    assert.equal(receivedSample.status, 200);
    assert.equal(receivedSample.body.data.status, 'RECEIVED_AT_LAB');
    assert.equal(receivedSample.body.data.sampleType, 'URINE');
    assert.equal(receivedSample.body.data.collectionMode, 'LAB_WALK_IN');

    const processingSample = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'PROCESSING' } }
    );
    assert.equal(processingSample.status, 200);
    assert.equal(processingSample.body.data.status, 'PROCESSING');

    // A processing sample may require recollection. Preserve the old barcode in
    // event history, issue a new barcode, and reset per-cycle timestamps.
    const firstCycleSample = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: bookingForLabA.id },
    });
    assert.ok(firstCycleSample?.collectedAt);
    assert.ok(firstCycleSample?.receivedAtLabAt);
    assert.ok(firstCycleSample?.processingStartedAt);
    const firstCycleBarcode = firstCycleSample?.sampleBarcode;

    const recollectionRequired = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'RECOLLECTION_REQUIRED', reason: 'Original sample quantity insufficient' } }
    );
    assert.equal(recollectionRequired.status, 200);
    assert.equal(recollectionRequired.body.data.status, 'RECOLLECTION_REQUIRED');
    assert.equal(recollectionRequired.body.data.sampleBarcode, firstCycleBarcode);

    const recollectedSample = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'SAMPLE_COLLECTED', collectionMode: 'LAB_WALK_IN', collectorName: 'Test Collector', collectorMobile: '9876543210', collectionAddress: 'Test address', notes: 'Second sample collected' } }
    );
    assert.equal(recollectedSample.status, 200);
    assert.notEqual(recollectedSample.body.data.sampleBarcode, firstCycleBarcode);
    assert.match(recollectedSample.body.data.sampleBarcode, /^AYU-[A-F0-9]{8}-R\d+$/);
    assert.equal(recollectedSample.body.data.sampleType, 'URINE');
    assert.equal(recollectedSample.body.data.collectionMode, 'LAB_WALK_IN');

    const recollectedRow = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: bookingForLabA.id },
    });
    assert.ok(recollectedRow?.collectedAt);
    assert.equal(recollectedRow?.receivedAtLabAt, null);
    assert.equal(recollectedRow?.processingStartedAt, null);
    assert.equal(recollectedRow?.reportReadyAt, null);
    const recollectionEvents = JSON.parse(recollectedRow?.eventHistoryJson ?? '[]');
    assert.ok(recollectionEvents.some((event: any) => event.status === 'RECOLLECTION_REQUIRED' && event.sampleBarcode === firstCycleBarcode));
    assert.ok(recollectionEvents.some((event: any) => event.status === 'SAMPLE_COLLECTED' && event.sampleBarcode === recollectedSample.body.data.sampleBarcode));

    const recollectedReceived = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'RECEIVED_AT_LAB' } }
    );
    assert.equal(recollectedReceived.status, 200);
    const recollectedProcessing = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${bookingForLabA.id}/sample-status`,
      { token: labUserA.token, body: { status: 'PROCESSING' } }
    );
    assert.equal(recollectedProcessing.status, 200);
    assert.equal(recollectedProcessing.body.data.sampleBarcode, recollectedSample.body.data.sampleBarcode);

    const labBookings = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/medical-records/eligible-bookings',
      { token: labUserA.token }
    );
    assert.equal(labBookings.status, 200, JSON.stringify(labBookings.body));
    const trackedBooking = labBookings.body.data.items.find((item: any) => item.bookingId === bookingForLabA.id);
    assert.equal(trackedBooking.sampleStatus, 'PROCESSING');
    assert.equal(trackedBooking.sampleBarcode, recollectedSample.body.data.sampleBarcode);
    assert.equal(trackedBooking.patientMobile, patient.mobile);
    assert.equal(trackedBooking.patientCity, 'Todabhim');
    assert.equal(trackedBooking.patientPincode, '321611');

    const labBBookings = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/medical-records/eligible-bookings',
      { token: labUserB.token }
    );
    assert.equal(labBBookings.status, 200);
    assert.equal(labBBookings.body.data.items.some((item: any) => item.bookingId === bookingForLabA.id), false);

    // Lab A uploads the report for its own linked booking -> succeeds (201)
    const validLabUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUserA.token,
        body: {
          bookingId: bookingForLabA.id,
          sampleBarcode: recollectedSample.body.data.sampleBarcode,
          sampleType: 'URINE',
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

    const duplicateLabUpload = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labUserA.token,
        body: {
          bookingId: bookingForLabA.id,
          title: 'Duplicate CBC Report',
          reportDate: '2026-11-21',
          fileName: 'duplicate_cbc.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BASE64,
        },
      }
    );
    assert.equal(duplicateLabUpload.status, 409);

    const savedSample = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: bookingForLabA.id },
    });
    assert.equal(savedSample?.status, 'REPORT_READY');
    assert.ok(savedSample?.reportReadyAt);
    assert.equal(savedSample?.collectorName, null);
    assert.equal(savedSample?.collectorMobile, null);
    assert.match(savedSample?.collectorNameEncrypted ?? '', /^v2:/);
    assert.match(savedSample?.collectorMobileEncrypted ?? '', /^v2:/);
    assert.equal(savedSample?.collectionAddress, null);
    assert.equal(savedSample?.collectionNotes, null);
    assert.match(savedSample?.collectionAddressEncrypted ?? '', /^v2:/);
    assert.match(savedSample?.collectionNotesEncrypted ?? '', /^v2:/);

    const custodyEvents = await prisma.labSampleCustodyEvent.findMany({
      where: { labSampleTrackingId: savedSample!.id },
      orderBy: { occurredAt: 'asc' },
    });
    assert.ok(custodyEvents.length >= 7, 'each accepted sample status transition must create a custody event');
    assert.equal(custodyEvents[0].eventType, 'SAMPLE_REGISTERED');
    assert.equal(custodyEvents[0].fromStatus, null);
    assert.equal(custodyEvents[0].toStatus, 'SAMPLE_COLLECTED');
    assert.ok(custodyEvents.every((event: any) => event.actorUserId === labUserA.userId));
    assert.ok(custodyEvents.every((event: any) => event.actorRole));
    assert.equal(custodyEvents.at(-1)?.toStatus, 'REPORT_READY');
    assert.equal(custodyEvents.at(-1)?.barcode, savedSample?.sampleBarcode);

    const completionAfterReport = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingForLabA.id}/complete`,
      { token: labUserA.token }
    );
    assert.equal(completionAfterReport.status, 200);
    assert.equal(completionAfterReport.body.data.bookingStatus, 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION');
    assert.equal('patientCompletionOtp' in completionAfterReport.body.data, false);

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
    assert.equal(patientRecordsRes.body.data.items[0].sampleStatus, 'REPORT_READY');
    assert.equal(patientRecordsRes.body.data.items[0].sampleBarcode, savedSample?.sampleBarcode);
    assert.equal(patientRecordsRes.body.data.sampleTrackings[0].status, 'REPORT_READY');
    assert.equal(patientRecordsRes.body.data.sampleTrackings[0].collectorName, 'Test Collector');
    assert.equal(patientRecordsRes.body.data.sampleTrackings[0].collectorMobile, '9876543210');
    assert.equal(patientRecordsRes.body.data.sampleTrackings[0].collectionAddress, 'Test address');
    assert.equal(patientRecordsRes.body.data.sampleTrackings[0].collectionNotes, 'Second sample collected');
    // The patient receives the one-time completion code; the lab partner can
    // confirm only by submitting that code after the report is ready.
    const patientBookingView = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/marketplace/bookings/${bookingForLabA.id}`,
      { token: patient.token }
    );
    assert.equal(patientBookingView.status, 200);
    const patientCompletionOtp = patientBookingView.body.data.completionOtpForPatient as string;
    assert.match(patientCompletionOtp, /^[0-9]{6}$/);

    const partnerOtpConfirmation = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${bookingForLabA.id}/confirm-otp`,
      {
        token: labUserA.token,
        body: {
          confirmationChannel: 'OTP_VERIFIED',
          otp: patientCompletionOtp,
        },
      }
    );
    assert.equal(partnerOtpConfirmation.status, 200);
    assert.equal(partnerOtpConfirmation.body.data.bookingStatus, MarketplaceBookingStatus.COMPLETED);
    assert.equal(
      partnerOtpConfirmation.body.data.settlementStatus,
      MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW
    );

    const completedLabBooking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingForLabA.id },
    });
    assert.equal(completedLabBooking?.bookingStatus, MarketplaceBookingStatus.COMPLETED);
    assert.equal(completedLabBooking?.completionConfirmationChannel, 'OTP_VERIFIED');
    assert.equal(completedLabBooking?.completionOtpCiphertext, null);
    assert.equal(completedLabBooking?.completionOtpHmac, null);
    assert.ok(completedLabBooking?.patientConfirmedCompletedAt);
    assert.ok(completedLabBooking?.disputeWindowEndsAt);

    const labSettlement = await prisma.partnerSettlementLedger.findUnique({
      where: { bookingId: bookingForLabA.id },
    });
    assert.ok(labSettlement, 'Patient OTP confirmation must retain a settlement ledger');
    assert.equal(labSettlement?.settlementStatus, MarketplaceSettlementStatus.HELD_DISPUTE_WINDOW);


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

    const pharmacyUser = await seedRoleActor(UserRole.DOCTOR, 'Verified Pharmacy Partner');
    const pharmacyProfile = await prisma.partnerProfile.create({
      data: {
        userId: pharmacyUser.userId,
        partnerCategory: PartnerCategory.PHARMACY,
        displayName: 'Verified Pharmacy Partner',
        registrationNumberEncrypted: 'enc_pharmacy_1',
        licenseNumberHash: `hash_pharmacy_${crypto.randomUUID()}`,
        licenseNumberMasked: 'PH-***12',
        licenseAuthority: 'State Pharmacy Council',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Licensed Pharmacy',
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

    // A verified pharmacy is not an eligible clinical recipient for medical records.
    const pharmacyShareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: pharmacyProfile.id,
          purpose: 'Unauthorized pharmacy access attempt',
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(pharmacyShareRes.status, 422);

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

    // Create a second share and expire its timestamp -> immediately blocked with 403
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

    // A patient withdrawing care-record consent must revoke every existing provider share.
    const consentBoundShareRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/medical-records/${docId}/shares`,
      {
        token: patient.token,
        body: {
          recipientPartnerProfileId: doctorProfile.id,
          purpose: 'Consent withdrawal enforcement check',
          expiresInHours: 48,
          explicitConsentConfirmed: true,
        },
      }
    );
    assert.equal(consentBoundShareRes.status, 201);
    const consentBoundShareId = consentBoundShareRes.body.data.id;

    const consentRevokeRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/privacy/consents',
      {
        token: patient.token,
        body: {
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
          isGranted: false,
          consentVersion: '1.0',
        },
      }
    );
    assert.equal(consentRevokeRes.status, 200);

    const revokedByConsent = await prisma.medicalDocumentShare.findUnique({
      where: { id: consentBoundShareId },
    });
    assert.ok(revokedByConsent?.revokedAt);

    const downloadAfterConsentWithdrawal = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/partner/medical-records/shared-with-me/${consentBoundShareId}/download`,
      { token: doctorUser.token }
    );
    assert.equal(downloadAfterConsentWithdrawal.status, 403);
  });
  it('restricts collector assignment to active lab membership and withholds patient details before collection proof', async () => {
    const patient = await seedUserAndPatient('Collector Workflow Patient');
    const labOwner = await seedRoleActor(UserRole.LAB, 'Todabhim Collection Lab');
    const collector = await seedRoleActor(UserRole.PHLEBOTOMIST, 'Verified Phlebotomist');
    const otherCollector = await seedRoleActor(UserRole.PHLEBOTOMIST, 'Unassigned Phlebotomist');

    const labProfile = await prisma.partnerProfile.create({
      data: {
        userId: labOwner.userId,
        partnerCategory: PartnerCategory.LABORATORY,
        displayName: 'Todabhim Collection Lab',
        registrationNumberEncrypted: 'enc_collector_lab',
        licenseNumberHash: `hash_collector_lab_${crypto.randomUUID()}`,
        licenseNumberMasked: 'RJ-LAB-***71',
        licenseAuthority: 'Rajasthan Clinical Establishment Board',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
        qualificationSummary: 'Registered pathology laboratory',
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
        serviceCode: 'COLLECTOR_TEST_01',
        title: 'CBC Home Sample Collection',
        description: 'CBC diagnostic test',
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        basePricePaise: 25000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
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
        configuredByAdminUserId: labOwner.userId,
        reason: 'Test default commission',
      },
    });
    const marketplaceConsent = await prisma.patientConsent.create({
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
        idempotencyKey: `collector_booking_${crypto.randomUUID()}`,
        patientId: patient.patient.id,
        bookedByUserId: patient.userId,
        consentId: marketplaceConsent.id,
        partnerProfileId: labProfile.id,
        partnerCategorySnapshot: PartnerCategory.LABORATORY,
        serviceCatalogId: service.id,
        availabilitySlotId: slot.id,
        deliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
        startDateTime: slot.slotStartTime,
        endDateTime: slot.slotEndTime,
        quotedBasePricePaise: 25000,
        quotedHomeVisitFeePaise: 5000,
        grossTotalAmountPaise: 30000,
        appliedCommissionConfigId: commission.id,
        appliedCommissionBps: 500,
        appliedHomeVisitCommissionBps: 500,
        platformServiceCommissionPaise: 1250,
        platformHomeVisitCommissionPaise: 250,
        platformCommissionPaise: 1500,
        partnerServiceSharePaise: 23750,
        partnerHomeVisitSharePaise: 4750,
        partnerNetPayablePaise: 28500,
        bookingStatus: MarketplaceBookingStatus.IN_PROGRESS,
      },
    });
    await prisma.labCollectorMembership.create({
      data: {
        labPartnerProfileId: labProfile.id,
        collectorUserId: collector.userId,
        status: 'ACTIVE',
        qualificationSummary: 'DMLT',
        licenseExpiryDate: new Date('2029-12-31T00:00:00Z'),
      },
    });

    const assignmentResponse = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking.id}/collector-assignment`,
      { token: labOwner.token, body: { collectorUserId: collector.userId } }
    );
    assert.equal(assignmentResponse.status, 200);
    const assignmentId = assignmentResponse.body.data.id;
    assert.ok(assignmentId);

    const collectorList = await sendRequest(baseUrl, 'GET', '/api/v1/collector/assignments', { token: collector.token });
    assert.equal(collectorList.status, 200);
    assert.equal(collectorList.body.data.items.length, 1);
    assert.equal(collectorList.body.data.items[0].bookingId, booking.id);
    assert.equal('patientFullName' in collectorList.body.data.items[0], false);
    assert.equal('patientMobile' in collectorList.body.data.items[0], false);
    assert.equal('serviceAddressLine' in collectorList.body.data.items[0], false);

    const otherCollectorList = await sendRequest(baseUrl, 'GET', '/api/v1/collector/assignments', { token: otherCollector.token });
    assert.equal(otherCollectorList.status, 200);
    assert.equal(otherCollectorList.body.data.items.length, 0);

    const stolenDecision = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/collector/assignments/${assignmentId}/decision`,
      { token: otherCollector.token, body: { decision: 'ACCEPT' } }
    );
    assert.equal(stolenDecision.status, 403);

    const accepted = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/collector/assignments/${assignmentId}/decision`,
      { token: collector.token, body: { decision: 'ACCEPT' } }
    );
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.status, 'ACCEPTED');
    assert.ok(accepted.body.data.acceptedAt);

    const rejectWithoutReason = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/collector/assignments/${assignmentId}/decision`,
      { token: collector.token, body: { decision: 'REJECT' } }
    );
    assert.equal(rejectWithoutReason.status, 422);

    const duplicateLiveAssignment = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${booking.id}/collector-assignment`,
      { token: labOwner.token, body: { collectorUserId: collector.userId } }
    );
    assert.equal(duplicateLiveAssignment.status, 409);
  });

});
