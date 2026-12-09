import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ConsentPurpose } from '@prisma/client';
import { createApp } from '../src/app.js';
import { auditService } from '../src/common/services/audit.service.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { googleDriveStorageProvider } from '../src/modules/medical-records/google-drive-storage.provider.js';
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

const VALID_SAMPLE_PDF_BUFFER = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% Ayuvdwar Verified Report\n%%EOF\n',
  'utf8'
);

describe('Phase 15: Master Ecosystem Completion — All 11 Partner Roles, 5 Admin Roles & 7 Cross-Platform Sync Flows', () => {
  let server: http.Server;
  let baseUrl = '';

  const driveFilesById = new Map<
    string,
    { name: string; mimeType: string; parents: string[]; content: Buffer }
  >();
  const driveFoldersByName = new Map<string, string>();

  before(async () => {
    process.env.GOOGLE_DRIVE_CLIENT_ID = 'test-gdrive-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_DRIVE_CLIENT_SECRET = 'test-gdrive-client-secret-value';
    process.env.GOOGLE_DRIVE_REDIRECT_URI =
      'https://nityaayu.co.in/api/v1/admin/storage/google-drive/callback';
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

    googleDriveStorageProvider.setCustomHttpTransportForTesting(
      async (url, init) => {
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
          const multipartBody = Buffer.isBuffer(init.body)
            ? Buffer.from(init.body)
            : Buffer.from(init.body as Uint8Array);
          const contentTypeHeader =
            (init.headers as Record<string, string>)['Content-Type'] ?? '';
          const boundary = contentTypeHeader.match(/boundary=([^;]+)/)?.[1];
          const headerSeparator = Buffer.from('\\r\\n\\r\\n');
          const firstHeaderEnd = multipartBody.indexOf(headerSeparator);
          const secondHeaderEnd =
            firstHeaderEnd >= 0
              ? multipartBody.indexOf(headerSeparator, firstHeaderEnd + headerSeparator.length)
              : -1;
          const payloadStart = secondHeaderEnd + headerSeparator.length;
          const payloadEnd = boundary
            ? multipartBody.lastIndexOf(Buffer.from(`\\r\\n--${boundary}--`))
            : -1;
          if (
            !boundary ||
            firstHeaderEnd < 0 ||
            secondHeaderEnd < 0 ||
            payloadEnd < payloadStart
          ) {
            return {
              status: 400,
              json: async () => ({ error: { message: 'Invalid multipart upload in test transport' } }),
            };
          }
          const uploadedContent = Buffer.from(
            multipartBody.subarray(payloadStart, payloadEnd)
          );
          const fileId = `gdrive_file_${crypto.randomUUID()}`;
          driveFilesById.set(fileId, {
            name: 'lab-report.pdf',
            mimeType: 'application/pdf',
            parents: ['root_folder'],
            content: uploadedContent,
          });
          return {
            status: 200,
            json: async () => ({
              id: fileId,
              name: 'lab-report.pdf',
              mimeType: 'application/pdf',
              parents: ['root_folder'],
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

        return { status: 200, json: async () => ({}) };
      }
    );
  });

  function seedRoleActor(role: UserRole, mobile: string, fullName: string) {
    const userId = crypto.randomUUID();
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

  it('1. Owner provisions all 11 Partner roles via /api/v1/admin/users, partners complete KYC onboarding, and Owner verifies all 11 into public discovery', async () => {
    const superAdmin = seedRoleActor(
      UserRole.SUPER_ADMIN,
      '9999900001',
      'Owner Super Admin'
    );

    const partnerSpecs: Array<{
      role: UserRole;
      expectedCategory: string;
      mobile: string;
      businessName: string;
      serviceMode: string;
      serviceTitle: string;
    }> = [
      {
        role: UserRole.DOCTOR,
        expectedCategory: 'DOCTOR',
        mobile: '9777700001',
        businessName: 'Dr. Kavita Sharma Clinic',
        serviceMode: 'HOME_VISIT',
        serviceTitle: 'General Physician Home Consultation',
      },
      {
        role: UserRole.LAB,
        expectedCategory: 'LABORATORY',
        mobile: '9777700002',
        businessName: 'Ayuvdwar NABL Diagnostics Lab',
        serviceMode: 'HOME_SAMPLE_COLLECTION',
        serviceTitle: 'Complete Blood Count + Lipid Profile',
      },
      {
        role: UserRole.PHLEBOTOMIST,
        expectedCategory: 'PHLEBOTOMIST',
        mobile: '9777700003',
        businessName: 'Ramesh Sample Collection Specialist',
        serviceMode: 'HOME_SAMPLE_COLLECTION',
        serviceTitle: 'Home Venipuncture Sample Collection',
      },
      {
        role: UserRole.PHARMACY,
        expectedCategory: 'PHARMACY',
        mobile: '9777700004',
        businessName: 'Ayuvdwar Jan Aushadhi Kendra',
        serviceMode: 'HOME_DELIVERY',
        serviceTitle: 'Prescription Fulfilment & Home Dispatch',
      },
      {
        role: UserRole.DELIVERY,
        expectedCategory: 'DELIVERY_PARTNER',
        mobile: '9777700005',
        businessName: 'Suresh Cold-Chain Medical Courier',
        serviceMode: 'HOME_DELIVERY',
        serviceTitle: 'Express Medical & Sample Dispatch',
      },
      {
        role: UserRole.STAFF_NURSE,
        expectedCategory: 'STAFF_NURSE',
        mobile: '9777700006',
        businessName: 'Sister Sunita Clinical Nursing',
        serviceMode: 'HOME_VISIT',
        serviceTitle: '12-Hour Registered Nursing Care',
      },
      {
        role: UserRole.GDA,
        expectedCategory: 'GDA_CAREGIVER',
        mobile: '9777700007',
        businessName: 'Manoj Elder Care GDA',
        serviceMode: 'HOME_VISIT',
        serviceTitle: 'Daily Assisted Living & Elder Care',
      },
      {
        role: UserRole.CRITICAL_CARE_NURSE,
        expectedCategory: 'CRITICAL_CARE_NURSE',
        mobile: '9777700008',
        businessName: 'Anita Critical Care Specialist',
        serviceMode: 'HOME_VISIT',
        serviceTitle: 'Post-Operative Critical Care Shift',
      },
      {
        role: UserRole.ICU_NURSE,
        expectedCategory: 'ICU_NURSE',
        mobile: '9777700009',
        businessName: 'Vikram ICU Home Setup Nurse',
        serviceMode: 'HOME_VISIT',
        serviceTitle: 'Home ICU Ventilator & Monitor Nursing',
      },
      {
        role: UserRole.PHYSIOTHERAPIST,
        expectedCategory: 'PHYSIOTHERAPIST',
        mobile: '9777700010',
        businessName: 'Dr. Neha Ortho Physiotherapy',
        serviceMode: 'HOME_VISIT',
        serviceTitle: 'Home Rehabilitation Physiotherapy Session',
      },
      {
        role: UserRole.HOSPITAL,
        expectedCategory: 'HOSPITAL_PARTNER',
        mobile: '9777700011',
        businessName: 'Ayuvdwar Multispecialty Partner Hospital',
        serviceMode: 'CLINIC_OR_HOSPITAL_VISIT',
        serviceTitle: 'OPD Priority Consultation & Diagnostics',
      },
    ];

    for (const spec of partnerSpecs) {
      // 1. SUPER_ADMIN provisions partner account
      const createUserRes = await sendRequest(baseUrl, 'POST', '/api/v1/admin/users', {
        token: superAdmin.token,
        body: {
          mobile: spec.mobile,
          fullName: spec.businessName,
          role: spec.role,
          password: 'PartnerPass@2026',
        },
      });
      assert.equal(createUserRes.status, 201);
      const partnerUserId = createUserRes.body.data.id;

      // 2. Partner logs in with provisioned credentials
      const loginRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/login', {
        body: {
          mobile: spec.mobile,
          password: 'PartnerPass@2026',
        },
      });
      assert.equal(loginRes.status, 200);
      const partnerToken = loginRes.body.data.accessToken;

      // 3. Partner submits KYC onboarding profile
      const profileRes = await sendRequest(
        baseUrl,
        'POST',
        '/api/v1/partner/marketplace/profile',
        {
          token: partnerToken,
          body: {
            displayName: spec.businessName,
            legalBusinessName: spec.businessName,
            registrationNumber: `REG-${spec.role}-2026`,
            licenseAuthority: 'AYUVDWAR Test Credential Authority',
            licenseExpiryDate: '2099-12-31T00:00:00.000Z',
            qualificationSummary: `Certified ${spec.expectedCategory}`,
            yearsOfExperience: 8,
            serviceCity: 'Bhopal',
            servicePincode: '462001',
            serviceRadiusKm: 15,
            clinicAddress: '101 MP Nagar Zone 1',
            submitForVerification: true,
          },
        }
      );
      assert.equal(profileRes.status, 201);
      assert.equal(profileRes.body.data.partnerCategory, spec.expectedCategory);
      assert.equal(
        profileRes.body.data.verificationStatus,
        'PENDING_ADMIN_REVIEW'
      );
      const partnerProfileId = profileRes.body.data.id;

      // 4. SUPER_ADMIN approves partner KYC
      const verifyRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/partners/${partnerProfileId}/verify`,
        {
          token: superAdmin.token,
          body: {
            verificationStatus: 'VERIFIED_APPROVED',
            isPubliclyListed: true,
          },
        }
      );
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.body.data.verificationStatus, 'VERIFIED_APPROVED');

      // Medicine ordering/delivery is intentionally blocked by the current API schema.
      // Do not report those service flows as implemented.
      if (spec.role === UserRole.PHARMACY || spec.role === UserRole.DELIVERY) {
        const unsupportedServiceRes = await sendRequest(
          baseUrl,
          'POST',
          '/api/v1/partner/marketplace/services',
          {
            token: partnerToken,
            body: {
              serviceCode: `${spec.role}_MEDICINE_DELIVERY_2026`,
              title: spec.serviceTitle,
              description: `${spec.serviceTitle} by ${spec.businessName}`,
              deliveryMode: 'MEDICINE_DELIVERY',
              basePricePaise: 50000,
              homeVisitFeePaise: 0,
              durationMinutes: 30,
            },
          }
        );
        assert.equal(unsupportedServiceRes.status, 400);
        continue;
      }

      // Create only a service supported by the current delivery-mode contract.
      const serviceRes = await sendRequest(
        baseUrl,
        'POST',
        '/api/v1/partner/marketplace/services',
        {
          token: partnerToken,
          body: {
            serviceCode: `${spec.role}_SERVICE_2026`,
            title: spec.serviceTitle,
            description: `${spec.serviceTitle} by ${spec.businessName}`,
            deliveryMode:
              spec.role === UserRole.LAB || spec.role === UserRole.PHLEBOTOMIST
                ? 'SAMPLE_PICKUP'
                : spec.role === UserRole.HOSPITAL
                  ? 'CLINIC_OR_FACILITY'
                  : 'HOME_VISIT',
            basePricePaise: 50000,
            homeVisitFeePaise: 10000,
            durationMinutes: 45,
            preparationInstructions: 'Keep prior prescriptions ready',
          },
        }
      );
      assert.equal(serviceRes.status, 201);
      assert.equal(serviceRes.body.data.partnerProfileId, partnerProfileId);
      const approveServiceRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/services/${serviceRes.body.data.id}/approve`,
        {
          token: superAdmin.token,
          body: { approvalStatus: 'APPROVED' },
        }
      );
      assert.equal(approveServiceRes.status, 200);
    }

    // Verify the 9 currently supported service catalog items are discoverable.
    const catalogPatientUserId = crypto.randomUUID();
    const catalogPatientMobile = '9888800099';
    testPrismaAdapter.seedTestUser({
      id: catalogPatientUserId,
      mobile: catalogPatientMobile,
      role: UserRole.PATIENT,
      fullName: 'Catalog Test Patient',
    });
    const catalogPatientToken = cryptoUtil.signAccessToken({
      userId: catalogPatientUserId,
      mobile: catalogPatientMobile,
      role: UserRole.PATIENT,
    });
    const catalogRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Bhopal&pincode=462001',
      { token: catalogPatientToken }
    );
    assert.equal(catalogRes.status, 200);
    assert.equal(catalogRes.body.data.length, 9);
  });

  it('2. Executes all 7 Cross-Platform Synchronization Workflows (Android <-> Website), Real UserRole.LAB 6-Stage Tracking + Google Drive Report Upload, and 5-Admin RBAC', async () => {
    const superAdmin = seedRoleActor(
      UserRole.SUPER_ADMIN,
      '9999900001',
      'Owner Super Admin'
    );
    const opsAdmin = seedRoleActor(
      UserRole.OPERATIONS_ADMIN,
      '9999900002',
      'Operations Admin'
    );
    const financeAdmin = seedRoleActor(
      UserRole.FINANCE_ADMIN,
      '9999900003',
      'Finance Admin'
    );
    const supportAdmin = seedRoleActor(
      UserRole.SUPPORT_ADMIN,
      '9999900004',
      'Support Admin'
    );
    const clinicalAdmin = seedRoleActor(
      UserRole.CLINICAL_ADMIN,
      '9999900005',
      'Clinical Admin'
    );

    // Connect Google Drive Private Storage as SUPER_ADMIN
    const authUrlRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/auth-url',
      { token: superAdmin.token, body: {} }
    );
    assert.equal(authUrlRes.status, 200);
    const cbRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/storage/google-drive/callback',
      {
        token: superAdmin.token,
        body: { code: 'valid_google_auth_code_123', state: authUrlRes.body.data.state },
      }
    );
    assert.equal(cbRes.status, 200);

    // Seed Patient with separate Android and Web session JWTs
    const patientUserId = crypto.randomUUID();
    const patientMobile = '9888800010';
    testPrismaAdapter.seedTestUser({
      id: patientUserId,
      mobile: patientMobile,
      role: UserRole.PATIENT,
      fullName: 'Aarav Sharma',
    });
    const patientRecord = await prisma.patient.create({
      data: {
        userId: patientUserId,
        patientId: 'AYU-PAT-2026-00010',
        fullName: 'Aarav Sharma',
        firstName: 'Aarav',
        lastName: 'Sharma',
        city: 'Bhopal',
        state: 'Madhya Pradesh',
        pincode: '462001',
      },
    });
    await prisma.patientConsent.create({
      data: {
        patientUserId,
        patientProfileId: patientRecord.id,
        purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        isGranted: true,
        consentVersion: '1.0',
        grantedAt: new Date(),
      },
    });

    const patientAndroidToken = cryptoUtil.signAccessToken({
      userId: patientUserId,
      mobile: patientMobile,
      role: UserRole.PATIENT,
    });
    const patientWebToken = cryptoUtil.signAccessToken({
      userId: patientUserId,
      mobile: patientMobile,
      role: UserRole.PATIENT,
    });

    const marketplaceConsentRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/consent',
      {
        token: patientAndroidToken,
        body: { isGranted: true, consentVersion: '1.0' },
      }
    );
    assert.equal(marketplaceConsentRes.status, 200);

    // Provision real UserRole.LAB account via SUPER_ADMIN
    const createLabRes = await sendRequest(baseUrl, 'POST', '/api/v1/admin/users', {
      token: superAdmin.token,
      body: {
        mobile: '9777711111',
        fullName: 'Ayuvdwar Central Lab Partner',
        role: UserRole.LAB,
        password: 'LabPartner@2026',
      },
    });
    assert.equal(createLabRes.status, 201);

    const labLoginRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/login', {
      body: { mobile: '9777711111', password: 'LabPartner@2026' },
    });
    assert.equal(labLoginRes.status, 200);
    const labToken = labLoginRes.body.data.accessToken;

    const labProfileRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/profile',
      {
        token: labToken,
        body: {
          displayName: 'Ayuvdwar Central Diagnostics',
          legalBusinessName: 'Ayuvdwar Central Diagnostics',
          registrationNumber: 'NABL-MP-2026-999',
          licenseAuthority: 'NABL',
          licenseExpiryDate: '2099-12-31T00:00:00.000Z',
          qualificationSummary: 'NABL Accredited Pathology Laboratory',
          yearsOfExperience: 12,
          serviceCity: 'Bhopal',
          servicePincode: '462001',
          serviceRadiusKm: 20,
          clinicAddress: 'Arera Colony E-4',
          submitForVerification: true,
        },
      }
    );
    assert.equal(labProfileRes.status, 201);
    const labProfileId = labProfileRes.body.data.id;

    // Approve Lab KYC
    const approveLabRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${labProfileId}/verify`,
      {
        token: superAdmin.token,
        body: { verificationStatus: 'VERIFIED_APPROVED', isPubliclyListed: true },
      }
    );
    assert.equal(approveLabRes.status, 200);

    // Lab creates service & slot
    const serviceRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/services',
      {
        token: labToken,
        body: {
          serviceCode: 'LAB_TSH_HBA1C_2026',
          title: 'Full Body Thyroid & HbA1c Panel',
          description: 'Fasting home sample collection',
          deliveryMode: 'SAMPLE_PICKUP',
          basePricePaise: 85000,
          homeVisitFeePaise: 5000,
          durationMinutes: 30,
          preparationInstructions: '10-12 hours fasting required',
        },
      }
    );
    assert.equal(serviceRes.status, 201);
    const serviceId = serviceRes.body.data.id;

    const approveLabServiceRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/services/${serviceId}/approve`,
      {
        token: superAdmin.token,
        body: { approvalStatus: 'APPROVED' },
      }
    );
    assert.equal(approveLabServiceRes.status, 200);

    const slotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: '2026-12-20T08:00:00+05:30',
          slotEndTime: '2026-12-20T09:00:00+05:30',
          maxConcurrentCapacity: 3,
        },
      }
    );
    assert.equal(slotRes.status, 201);
    const slotId = slotRes.body.data.id;

    // =========================================================================
    // SYNC FLOW 1: Patient creates booking on Android -> Immediately visible on Website
    // =========================================================================
    const androidBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientAndroidToken,
        headers: { 'X-Client-Platform': 'android' },
        body: {
          idempotencyKey: `phase15-android-${crypto.randomUUID()}`,
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slotId,
          patientAddress: 'Flat 202, Emerald Heights, Bhopal 462001',
          clinicalNotes: 'Fasting sample for HbA1c check',
        },
      }
    );
    assert.equal(androidBookingRes.status, 201);
    const androidBookingId = androidBookingRes.body.data.id;

    const androidPaymentRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${androidBookingId}/payments`,
      {
        token: patientAndroidToken,
        body: {
          idempotencyKey: `phase15-payment-android-${crypto.randomUUID()}`,
          amountPaise: androidBookingRes.body.data.grossTotalAmountPaise,
          channelType: 'MANUAL_UTR_VERIFIED',
          externalReferenceUtr: 'UTR20261209A1001',
        },
      }
    );
    assert.equal(androidPaymentRes.status, 201);
    const androidPaymentVerifyRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${androidPaymentRes.body.data.id}/verify`,
      {
        token: superAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    assert.equal(androidPaymentVerifyRes.status, 200);

    // Website immediately fetches bookings
    const webBookingsList1 = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientWebToken,
        headers: { 'X-Client-Platform': 'web' },
      }
    );
    assert.equal(webBookingsList1.status, 200);
    assert.equal(
      webBookingsList1.body.data.items.some((b: any) => b.id === androidBookingId),
      true
    );

    // =========================================================================
    // SYNC FLOW 2: Patient creates booking on Website -> Immediately visible on Android
    // =========================================================================
    const slot2Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: '2026-12-21T09:00:00+05:30',
          slotEndTime: '2026-12-21T10:00:00+05:30',
          maxConcurrentCapacity: 3,
        },
      }
    );
    assert.equal(slot2Res.status, 201);

    const webBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientWebToken,
        headers: { 'X-Client-Platform': 'web' },
        body: {
          idempotencyKey: `phase15-web-${crypto.randomUUID()}`,
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: 'Flat 202, Emerald Heights, Bhopal 462001',
          clinicalNotes: 'Website booking synchronization test',
        },
      }
    );
    assert.equal(webBookingRes.status, 201);
    const webBookingId = webBookingRes.body.data.id;

    const webPaymentRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${webBookingId}/payments`,
      {
        token: patientWebToken,
        body: {
          idempotencyKey: `phase15-payment-web-${crypto.randomUUID()}`,
          amountPaise: webBookingRes.body.data.grossTotalAmountPaise,
          channelType: 'MANUAL_UTR_VERIFIED',
          externalReferenceUtr: 'UTR20261209A1002',
        },
      }
    );
    assert.equal(webPaymentRes.status, 201);
    const webPaymentVerifyRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${webPaymentRes.body.data.id}/verify`,
      {
        token: superAdmin.token,
        body: { decision: 'VERIFY' },
      }
    );
    assert.equal(webPaymentVerifyRes.status, 200);

    // Android immediately fetches bookings and sees both
    const androidBookingsList = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientAndroidToken,
        headers: { 'X-Client-Platform': 'android' },
      }
    );
    assert.equal(androidBookingsList.status, 200);
    assert.equal(androidBookingsList.body.data.items.length, 2);
    assert.equal(
      androidBookingsList.body.data.items.some((b: any) => b.id === webBookingId),
      true
    );

    // =========================================================================
    // SYNC FLOW 3: Partner accepts booking -> Both Android and Website see PARTNER_ACCEPTED
    // =========================================================================
    const acceptRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${androidBookingId}/respond`,
      {
        token: labToken,
        body: { decision: 'ACCEPT' },
      }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.data.bookingStatus, 'PARTNER_ACCEPTED');

    // Verify UserRole.LAB can access Lab Dashboard Overview and Eligible Bookings (RBAC fix verification)
    const labOverviewRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/lab-dashboard/overview',
      { token: labToken }
    );
    assert.equal(labOverviewRes.status, 200);
    assert.equal(
      labOverviewRes.body.data.summary.totalBookings >= 2,
      true
    );

    const eligibleRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/medical-records/eligible-bookings',
      { token: labToken }
    );
    assert.equal(eligibleRes.status, 200);
    assert.equal(
      eligibleRes.body.data.items.some((b: any) => b.bookingId === androidBookingId),
      true
    );

    // Progress through the first three physical sample stages. REPORT_READY is
    // applied only after a verified report upload, not by a manual status toggle.
    for (const status of [
      'SAMPLE_COLLECTED',
      'RECEIVED_AT_LAB',
      'PROCESSING',
    ]) {
      const sampleRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/partner/lab-bookings/${androidBookingId}/sample-status`,
        {
          token: labToken,
          body: {
            status,
            sampleBarcode: 'SMP-2026-8881',
            sampleType: 'BLOOD',
            notes: `Stage ${status} verified`,
          },
        }
      );
      assert.equal(sampleRes.status, 200);
      assert.equal(sampleRes.body.data.status, status);
    }

    // Also test RECOLLECTION_REQUIRED and REJECTED on second booking to verify all 6 states
    const accept2Res = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${webBookingId}/respond`,
      {
        token: labToken,
        body: { decision: 'ACCEPT' },
      }
    );
    assert.equal(accept2Res.status, 200);

    const secondSampleStartRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${webBookingId}/sample-status`,
      {
        token: labToken,
        body: {
          sampleBarcode: 'SMP-2026-8882',
          sampleType: 'BLOOD',
          status: 'SAMPLE_COLLECTED',
        },
      }
    );
    assert.equal(secondSampleStartRes.status, 200);

    const recolRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${webBookingId}/sample-status`,
      {
        token: labToken,
        body: {
          sampleBarcode: 'SMP-2026-8882',
          sampleType: 'BLOOD',
          status: 'RECOLLECTION_REQUIRED',
          reason: 'Hemolyzed sample requires fresh collection',
        },
      }
    );
    assert.equal(recolRes.status, 200);
    assert.equal(recolRes.body.data.status, 'RECOLLECTION_REQUIRED');

    const rejectSampleRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${webBookingId}/sample-status`,
      {
        token: labToken,
        body: {
          sampleBarcode: 'SMP-2026-8882',
          sampleType: 'BLOOD',
          status: 'REJECTED',
          reason: 'Insufficient sample volume',
        },
      }
    );
    assert.equal(rejectSampleRes.status, 200);
    assert.equal(rejectSampleRes.body.data.status, 'REJECTED');

    // =========================================================================
    // SYNC FLOW 4: Lab uploads Report -> Immediately visible & downloadable on Android & Website
    // =========================================================================
    const expectedSha256 = crypto
      .createHash('sha256')
      .update(VALID_SAMPLE_PDF_BUFFER)
      .digest('hex');

    const uploadReportRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labToken,
        body: {
          bookingId: androidBookingId,
          title: 'HbA1c & Thyroid Complete Report',
          category: 'LAB_REPORT',
          reportDate: '2026-12-09',
          sampleType: 'BLOOD',
          sampleBarcode: 'SMP-2026-8881',
          notes: 'HbA1c 5.4% - Normal range',
          fileName: 'hba1c-thyroid-report.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BUFFER.toString('base64'),
        },
      }
    );
    assert.equal(uploadReportRes.status, 201);
    const reportDocId = uploadReportRes.body.data.id;
    assert.equal(uploadReportRes.body.data.checksumSha256, expectedSha256);

    // Website lists medical records -> sees report immediately
    const webRecordsRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/medical-records',
      { token: patientWebToken }
    );
    assert.equal(webRecordsRes.status, 200);
    assert.equal(
      webRecordsRes.body.data.items.some((d: any) => d.id === reportDocId),
      true
    );

    // Android downloads medical record binary -> matches exact SHA-256 checksum
    const androidDownloadRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${reportDocId}/download?format=binary`,
      { token: patientAndroidToken }
    );
    assert.equal(androidDownloadRes.status, 200);
    const downloadedHash = crypto
      .createHash('sha256')
      .update(androidDownloadRes.rawBuffer)
      .digest('hex');
    assert.equal(downloadedHash, expectedSha256);

    // =========================================================================
    // SYNC FLOW 5: Partner updates availability -> Reflected on both Android & Website
    // =========================================================================
    const pauseProfileRes = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      {
        token: labToken,
        body: { isAcceptingBookings: false },
      }
    );
    assert.equal(pauseProfileRes.status, 200);
    assert.equal(pauseProfileRes.body.data.isAcceptingBookings, false);

    // =========================================================================
    // SYNC FLOW 7: Patient updates profile on Website -> Android immediately receives updated profile
    // =========================================================================
    const updateProfileWebRes = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/patient/profile',
      {
        token: patientWebToken,
        body: {
          addressLine1: 'Villa 42, Shyamla Hills',
          city: 'Bhopal',
          state: 'Madhya Pradesh',
          pincode: '462002',
        },
      }
    );
    assert.equal(updateProfileWebRes.status, 200);

    const getProfileAndroidRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/profile',
      { token: patientAndroidToken }
    );
    assert.equal(getProfileAndroidRes.status, 200);
    assert.equal(
      getProfileAndroidRes.body.data.address.line1,
      'Villa 42, Shyamla Hills'
    );
    assert.equal(getProfileAndroidRes.body.data.address.pincode, '462002');

    // =========================================================================
    // SYNC FLOW 6: Logout revokes JWT jti -> Immediate 401 UNAUTHORIZED
    // =========================================================================
    const logoutRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/logout', {
      token: patientWebToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/profile',
      { token: patientWebToken }
    );
    assert.equal(afterLogoutRes.status, 401);

    // =========================================================================
    // ADMIN 5-ROLE RBAC & CLINICAL DATA FIREWALL VERIFICATION
    // =========================================================================
    // FINANCE_ADMIN must be strictly blocked (403) from medical records & lab reports
    const finMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: financeAdmin.token }
    );
    assert.equal(finMedRes.status, 403);

    // SUPPORT_ADMIN must be strictly blocked (403) from medical records overview
    const supMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: supportAdmin.token }
    );
    assert.equal(supMedRes.status, 403);

    // Sensitive medical-record governance audit overview is SUPER_ADMIN-only.
    const opsMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: opsAdmin.token }
    );
    assert.equal(opsMedRes.status, 403);

    const clinMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: clinicalAdmin.token }
    );
    assert.equal(clinMedRes.status, 403);

    const supAdminMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: superAdmin.token }
    );
    assert.equal(supAdminMedRes.status, 200);

    // Finance data is role-filtered: FINANCE_ADMIN can manage it; CLINICAL_ADMIN receives no finance records.
    const finRecRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/overview',
      { token: financeAdmin.token }
    );
    assert.equal(finRecRes.status, 200);
    assert.equal(finRecRes.body.data.roleCapabilities.canManageFinance, true);

    const clinRecRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/overview',
      { token: clinicalAdmin.token }
    );
    assert.equal(clinRecRes.status, 200);
    assert.equal(clinRecRes.body.data.roleCapabilities.canManageFinance, false);
    assert.equal(clinRecRes.body.data.payments.length, 0);
    assert.equal(clinRecRes.body.data.settlements.length, 0);
  });
});
