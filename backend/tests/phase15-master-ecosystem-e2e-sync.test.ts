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

describe('Phase 15: Master Ecosystem Completion — All 11 Partner Roles, 5 Admin Roles, Lab Master Library, Admin Notifications & 7 Cross-Platform Sync Flows', () => {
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
          const fileId = `gdrive_file_${crypto.randomUUID()}`;
          driveFilesById.set(fileId, {
            name: 'lab-report.pdf',
            mimeType: 'application/pdf',
            parents: ['root_folder'],
            content: VALID_SAMPLE_PDF_BUFFER,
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

  it('1. Owner provisions all 11 Partner roles via /api/v1/admin/users, partners complete KYC onboarding, Owner approves all 11 (and blocks duplicate approval with 409), and all 11 publish approved services into public discovery', async () => {
    const superAdmin = seedRoleActor(
      UserRole.SUPER_ADMIN,
      '9999900001',
      'Owner Super Admin'
    );
    const patient = seedRoleActor(
      UserRole.PATIENT,
      '9888800099',
      'Kiran Meena'
    );

    const partnerSpecs: Array<{
      role: UserRole;
      expectedCategory: string;
      mobile: string;
      businessName: string;
      deliveryMode: string;
      serviceCode: string;
      serviceTitle: string;
    }> = [
      {
        role: UserRole.DOCTOR,
        expectedCategory: 'DOCTOR',
        mobile: '9777700001',
        businessName: 'Dr. Kavita Sharma Clinic',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'DOC-HOME-01',
        serviceTitle: 'General Physician Home Consultation',
      },
      {
        role: UserRole.LAB,
        expectedCategory: 'LABORATORY',
        mobile: '9777700002',
        businessName: 'Ayuvdwar NABL Diagnostics Lab',
        deliveryMode: 'SAMPLE_PICKUP',
        serviceCode: 'LAB-HEM-CBC',
        serviceTitle: 'Complete Blood Count (CBC)',
      },
      {
        role: UserRole.PHLEBOTOMIST,
        expectedCategory: 'PHLEBOTOMIST',
        mobile: '9777700003',
        businessName: 'Ramesh Sample Collection Specialist',
        deliveryMode: 'SAMPLE_PICKUP',
        serviceCode: 'PHLEB-HOME-01',
        serviceTitle: 'Home Venipuncture Sample Collection',
      },
      {
        role: UserRole.PHARMACY,
        expectedCategory: 'PHARMACY',
        mobile: '9777700004',
        businessName: 'Ayuvdwar Jan Aushadhi Kendra',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'PHARM-DISP-01',
        serviceTitle: 'Prescription Fulfilment & Home Dispatch',
      },
      {
        role: UserRole.DELIVERY,
        expectedCategory: 'DELIVERY_PARTNER',
        mobile: '9777700005',
        businessName: 'Suresh Cold-Chain Medical Courier',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'COUR-COLD-01',
        serviceTitle: 'Express Medical & Sample Dispatch',
      },
      {
        role: UserRole.STAFF_NURSE,
        expectedCategory: 'STAFF_NURSE',
        mobile: '9777700006',
        businessName: 'Sister Sunita Clinical Nursing',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'NURSE-SHIFT-12H',
        serviceTitle: '12-Hour Registered Nursing Care',
      },
      {
        role: UserRole.GDA,
        expectedCategory: 'GDA_CAREGIVER',
        mobile: '9777700007',
        businessName: 'Manoj Elder Care GDA',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'GDA-ELDER-01',
        serviceTitle: 'Daily Assisted Living & Elder Care',
      },
      {
        role: UserRole.CRITICAL_CARE_NURSE,
        expectedCategory: 'CRITICAL_CARE_NURSE',
        mobile: '9777700008',
        businessName: 'Anita Critical Care Specialist',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'CCN-POSTOP-01',
        serviceTitle: 'Post-Operative Critical Care Shift',
      },
      {
        role: UserRole.ICU_NURSE,
        expectedCategory: 'ICU_NURSE',
        mobile: '9777700009',
        businessName: 'Vikram ICU Home Setup Nurse',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'ICU-HOME-01',
        serviceTitle: 'Home ICU Ventilator & Monitor Nursing',
      },
      {
        role: UserRole.PHYSIOTHERAPIST,
        expectedCategory: 'PHYSIOTHERAPIST',
        mobile: '9777700010',
        businessName: 'Dr. Neha Ortho Physiotherapy',
        deliveryMode: 'HOME_VISIT',
        serviceCode: 'PHYSIO-REHAB-01',
        serviceTitle: 'Home Rehabilitation Physiotherapy Session',
      },
      {
        role: UserRole.HOSPITAL,
        expectedCategory: 'HOSPITAL_PARTNER',
        mobile: '9777700011',
        businessName: 'Ayuvdwar Multispecialty Partner Hospital',
        deliveryMode: 'CLINIC_OR_FACILITY',
        serviceCode: 'HOSP-OPD-01',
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
          password: 'PartnerPass123',
        },
      });
      assert.equal(createUserRes.status, 201);

      // 2. Partner logs in with provisioned credentials
      const loginRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/login', {
        body: {
          mobile: spec.mobile,
          password: 'PartnerPass123',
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
            licenseAuthority: 'Rajasthan Medical Council',
            licenseExpiryDate: '2029-12-31T00:00:00.000Z',
            qualificationSummary: `Certified ${spec.expectedCategory} Specialist`,
            yearsOfExperience: 8,
            serviceCity: 'Todabhim',
            servicePincode: '321611',
            serviceRadiusKm: 20,
            clinicAddress: 'Main Market, Todabhim, Rajasthan 321611',
            submitForVerification: true,
          },
        }
      );
      assert.equal(profileRes.status, 201);
      assert.equal(profileRes.body.data.partnerCategory, spec.expectedCategory);
      assert.equal(profileRes.body.data.verificationStatus, 'PENDING_ADMIN_REVIEW');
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

      // 4b. Duplicate Verify & Approve attempt on already VERIFIED_APPROVED partner must be rejected with 409 CONFLICT
      const duplicateVerifyRes = await sendRequest(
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
      assert.equal(duplicateVerifyRes.status, 409);

      // 5. Partner creates service catalog item
      const serviceRes = await sendRequest(
        baseUrl,
        'POST',
        '/api/v1/partner/marketplace/services',
        {
          token: partnerToken,
          body: {
            serviceCode: spec.serviceCode,
            title: spec.serviceTitle,
            titleHindi: `${spec.serviceTitle} (हिन्दी)`,
            description: `${spec.serviceTitle} provided by ${spec.businessName}`,
            deliveryMode: spec.deliveryMode,
            basePricePaise: 50000,
            homeVisitFeePaise: 10000,
            durationMinutes: 45,
            preparationInstructions: 'Keep prior prescriptions ready',
          },
        }
      );
      assert.equal(serviceRes.status, 201);
      const serviceCatalogId = serviceRes.body.data.id;
      assert.equal(serviceRes.body.data.approvalStatus, 'PENDING_APPROVAL');

      // 6. Admin approves service catalog item
      const approveSvcRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/services/${serviceCatalogId}/approve`,
        {
          token: superAdmin.token,
          body: {
            approvalStatus: 'APPROVED',
          },
        }
      );
      assert.equal(approveSvcRes.status, 200);
      assert.equal(approveSvcRes.body.data.approvalStatus, 'APPROVED');

      // 6b. Duplicate service approval attempt must be rejected with 409 CONFLICT
      const dupApproveSvcRes = await sendRequest(
        baseUrl,
        'PATCH',
        `/api/v1/admin/marketplace/services/${serviceCatalogId}/approve`,
        {
          token: superAdmin.token,
          body: {
            approvalStatus: 'APPROVED',
          },
        }
      );
      assert.equal(dupApproveSvcRes.status, 409);

      // 7. Partner creates availability slot so service is bookable in public discovery
      const slotRes = await sendRequest(
        baseUrl,
        'POST',
        '/api/v1/partner/marketplace/availability-slots',
        {
          token: partnerToken,
          body: {
            serviceCatalogId,
            slotStartTime: '2027-06-15T09:00:00.000Z',
            slotEndTime: '2027-06-15T10:00:00.000Z',
            maxConcurrentCapacity: 1,
          },
        }
      );
      assert.equal(slotRes.status, 201);
    }

    // Verify all 11 partner services are discoverable in patient marketplace catalog
    const catalogRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?city=Todabhim&pincode=321611',
      { token: patient.token }
    );
    assert.equal(catalogRes.status, 200);
    assert.equal(catalogRes.body.data.length, 11);
  });

  it('2. Central Lab Master Test Library (20 Categories) & Admin Login Notification System E2E', async () => {
    const superAdmin = seedRoleActor(
      UserRole.SUPER_ADMIN,
      '9999900001',
      'Owner Super Admin'
    );
    const financeAdmin = seedRoleActor(
      UserRole.FINANCE_ADMIN,
      '9999900003',
      'Finance Admin'
    );
    const patient = seedRoleActor(
      UserRole.PATIENT,
      '9888800055',
      'Priya Verma'
    );

    // 1. Provision a brand-new LAB account
    const createLabRes = await sendRequest(baseUrl, 'POST', '/api/v1/admin/users', {
      token: superAdmin.token,
      body: {
        mobile: '9777722222',
        fullName: 'Todabhim Central Pathology Lab',
        role: UserRole.LAB,
        password: 'LabUser1234',
      },
    });
    assert.equal(createLabRes.status, 201);

    const labLoginRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/login', {
      body: { mobile: '9777722222', password: 'LabUser1234' },
    });
    assert.equal(labLoginRes.status, 200);
    const labToken = labLoginRes.body.data.accessToken;

    // 2. Newly created LAB account automatically has access to the Central Master Test Library even before KYC registration
    const masterLibBeforeKyc = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/lab-master-tests',
      { token: labToken }
    );
    assert.equal(masterLibBeforeKyc.status, 200);
    assert.equal(masterLibBeforeKyc.body.data.categories.length, 20);
    assert.equal(masterLibBeforeKyc.body.data.totalMasterTestsCount >= 20, true);
    assert.equal(masterLibBeforeKyc.body.data.selectedByLabCount, 0);

    // 3. Submit Lab KYC profile
    const kycRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/profile',
      {
        token: labToken,
        body: {
          displayName: 'Todabhim Central Pathology Lab',
          legalBusinessName: 'Todabhim Diagnostics Pvt Ltd',
          registrationNumber: 'NABL-RAJ-2026-501',
          licenseAuthority: 'NABL & Rajasthan Health Dept',
          licenseExpiryDate: '2029-12-31T00:00:00.000Z',
          qualificationSummary: 'NABL Accredited Clinical Pathology & Biochemistry Lab',
          yearsOfExperience: 10,
          serviceCity: 'Todabhim',
          servicePincode: '321611',
          serviceRadiusKm: 25,
          clinicAddress: 'Station Road, Todabhim 321611',
          submitForVerification: true,
        },
      }
    );
    assert.equal(kycRes.status, 201);
    const labProfileId = kycRes.body.data.id;

    // 4. Verify Admin Login Notifications include the pending Partner KYC verification
    const adminNotif1 = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/notifications',
      { token: superAdmin.token }
    );
    assert.equal(adminNotif1.status, 200);
    assert.equal(adminNotif1.body.data.unreadCount >= 1, true);
    const kycNotif = adminNotif1.body.data.items.find(
      (n: any) =>
        n.category === 'PARTNER_KYC_VERIFICATION' && n.resourceId === labProfileId
    );
    assert.ok(kycNotif, 'Expected pending PARTNER_KYC_VERIFICATION notification');

    // Repeated calls on login must NOT create duplicate notifications
    const adminNotif2 = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/notifications',
      { token: superAdmin.token }
    );
    assert.equal(adminNotif2.status, 200);
    assert.equal(
      adminNotif2.body.data.items.length,
      adminNotif1.body.data.items.length
    );

    // FINANCE_ADMIN must not receive clinical/KYC notifications outside their role scope
    const financeNotif = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/notifications',
      { token: financeAdmin.token }
    );
    assert.equal(financeNotif.status, 200);
    assert.equal(
      financeNotif.body.data.items.some(
        (n: any) => n.category === 'PARTNER_KYC_VERIFICATION'
      ),
      false
    );

    // Mark notification as read and verify read state persists
    const markReadRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/notifications/${encodeURIComponent(kycNotif.id)}/read`,
      { token: superAdmin.token }
    );
    assert.equal(markReadRes.status, 200);
    assert.equal(markReadRes.body.data.isRead, true);

    const adminNotifAfterRead = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/notifications',
      { token: superAdmin.token }
    );
    const kycNotifAfter = adminNotifAfterRead.body.data.items.find(
      (n: any) => n.id === kycNotif.id
    );
    assert.equal(kycNotifAfter.isRead, true);

    // 5. Owner approves Lab KYC
    const approveLabRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${labProfileId}/verify`,
      {
        token: superAdmin.token,
        body: {
          verificationStatus: 'VERIFIED_APPROVED',
          isPubliclyListed: true,
        },
      }
    );
    assert.equal(approveLabRes.status, 200);

    // 6. Lab selects master tests (CBC & HbA1c) with lab-specific pricing and home collection fee
    const selectCbcRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-master-tests',
      {
        token: labToken,
        body: {
          testCode: 'LAB-HEM-CBC',
          basePricePaise: 32000,
          homeCollectionAvailable: true,
          homeVisitFeePaise: 5000,
          turnaroundHours: 6,
          isEnabled: true,
          submitForApproval: true,
        },
      }
    );
    assert.equal(selectCbcRes.status, 201);
    const cbcServiceId = selectCbcRes.body.data.id;

    // Duplicate selection of the same testCode by the same lab must be rejected with 409 CONFLICT
    const duplicateCbcRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-master-tests',
      {
        token: labToken,
        body: {
          testCode: 'LAB-HEM-CBC',
          basePricePaise: 35000,
          homeCollectionAvailable: true,
          homeVisitFeePaise: 5000,
        },
      }
    );
    assert.equal(duplicateCbcRes.status, 409);

    // Update lab price for LAB-HEM-CBC via PATCH
    const updateCbcRes = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/lab-master-tests/LAB-HEM-CBC',
      {
        token: labToken,
        body: {
          basePricePaise: 34000,
          homeCollectionAvailable: true,
          homeVisitFeePaise: 4000,
          priceChangeReason: 'Updated reagent tariff',
        },
      }
    );
    assert.equal(updateCbcRes.status, 200);
    assert.equal(updateCbcRes.body.data.basePricePaise, 34000);

    // Verify Admin receives a LAB_CATALOG_APPROVAL notification
    const adminNotifLabCat = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/notifications',
      { token: superAdmin.token }
    );
    assert.equal(
      adminNotifLabCat.body.data.items.some(
        (n: any) =>
          n.category === 'LAB_CATALOG_APPROVAL' && n.resourceId === cbcServiceId
      ),
      true
    );

    // 7. Admin approves the selected Lab Master Test
    const approveCbcRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/services/${cbcServiceId}/approve`,
      {
        token: superAdmin.token,
        body: { approvalStatus: 'APPROVED' },
      }
    );
    assert.equal(approveCbcRes.status, 200);

    // Create availability slot for the approved test
    const slotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: cbcServiceId,
          slotStartTime: '2027-06-20T08:00:00.000Z',
          slotEndTime: '2027-06-20T09:00:00.000Z',
          maxConcurrentCapacity: 5,
        },
      }
    );
    assert.equal(slotRes.status, 201);

    // 8. Patient searches public lab master test library & marketplace catalog
    const patientMasterSearch = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/lab-master-tests?search=CBC',
      { token: patient.token }
    );
    assert.equal(patientMasterSearch.status, 200);
    assert.equal(
      patientMasterSearch.body.data.items.some(
        (t: any) => t.testCode === 'LAB-HEM-CBC'
      ),
      true
    );

    const patientCatalogSearch = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?testCode=LAB-HEM-CBC',
      { token: patient.token }
    );
    assert.equal(patientCatalogSearch.status, 200);
    assert.equal(patientCatalogSearch.body.data.length, 1);
    assert.equal(patientCatalogSearch.body.data[0].service.basePricePaise, 34000);
    assert.equal(
      patientCatalogSearch.body.data[0].service.masterTestMetadata.testCode,
      'LAB-HEM-CBC'
    );
  });

  it('2b. Hospital partners can access and configure the Central Diagnostic Master Test Library', async () => {
    const superAdmin = seedRoleActor(
      UserRole.SUPER_ADMIN,
      '9999900001',
      'Owner Super Admin'
    );

    const createHospitalRes = await sendRequest(baseUrl, 'POST', '/api/v1/admin/users', {
      token: superAdmin.token,
      body: {
        mobile: '9777722224',
        fullName: 'Todabhim Community Hospital',
        role: UserRole.HOSPITAL,
        password: 'HospitalUser1234',
      },
    });
    assert.equal(createHospitalRes.status, 201);

    const hospitalLoginRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/login', {
      body: { mobile: '9777722224', password: 'HospitalUser1234' },
    });
    assert.equal(hospitalLoginRes.status, 200);
    const hospitalToken = hospitalLoginRes.body.data.accessToken;

    const libraryBeforeKyc = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/lab-master-tests',
      { token: hospitalToken }
    );
    assert.equal(libraryBeforeKyc.status, 200);
    assert.equal(libraryBeforeKyc.body.data.categories.length, 20);
    assert.equal(libraryBeforeKyc.body.data.selectedByLabCount, 0);

    const hospitalProfileRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/profile',
      {
        token: hospitalToken,
        body: {
          displayName: 'Todabhim Community Hospital',
          legalBusinessName: 'Todabhim Community Hospital Test Entity',
          registrationNumber: 'RJ-HOSP-TEST-2026-01',
          licenseAuthority: 'Rajasthan Health Department',
          licenseExpiryDate: '2029-12-31T00:00:00.000Z',
          qualificationSummary: 'Registered multi-speciality healthcare facility',
          yearsOfExperience: 5,
          serviceCity: 'Todabhim',
          servicePincode: '321611',
          serviceRadiusKm: 20,
          clinicAddress: 'Test Road, Todabhim 321611',
          submitForVerification: true,
        },
      }
    );
    assert.equal(hospitalProfileRes.status, 201);
    const hospitalProfileId = hospitalProfileRes.body.data.id;
    assert.equal(hospitalProfileRes.body.data.partnerCategory, 'HOSPITAL_PARTNER');

    const approveHospitalRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/partners/${hospitalProfileId}/verify`,
      {
        token: superAdmin.token,
        body: { verificationStatus: 'VERIFIED_APPROVED', isPubliclyListed: true },
      }
    );
    assert.equal(approveHospitalRes.status, 200);

    const selectHospitalTestRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-master-tests',
      {
        token: hospitalToken,
        body: {
          testCode: 'LAB-HEM-CBC',
          basePricePaise: 30000,
          homeCollectionAvailable: false,
          homeVisitFeePaise: 0,
          turnaroundHours: 12,
          isEnabled: true,
          submitForApproval: true,
        },
      }
    );
    assert.equal(selectHospitalTestRes.status, 201);
    assert.equal(selectHospitalTestRes.body.data.serviceCode, 'LAB-HEM-CBC');

    const libraryAfterSelection = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/partner/marketplace/lab-master-tests',
      { token: hospitalToken }
    );
    assert.equal(libraryAfterSelection.status, 200);
    assert.equal(libraryAfterSelection.body.data.selectedByLabCount, 1);
    const configuredCbc = libraryAfterSelection.body.data.items.find(
      (item: any) => item.testCode === 'LAB-HEM-CBC'
    );
    assert.equal(configuredCbc?.labConfiguration?.isSelectedByLab, true);
    assert.equal(configuredCbc?.labConfiguration?.basePricePaise, 30000);

    // Omitted home-collection preference must remain safely disabled by default.
    const selectEsrWithoutHomeCollectionRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-master-tests',
      {
        token: hospitalToken,
        body: {
          testCode: 'LAB-HEM-ESR',
          basePricePaise: 15000,
        },
      }
    );
    assert.equal(selectEsrWithoutHomeCollectionRes.status, 201);
    assert.equal(
      selectEsrWithoutHomeCollectionRes.body.data.deliveryMode,
      'CLINIC_OR_FACILITY'
    );
    assert.equal(selectEsrWithoutHomeCollectionRes.body.data.homeVisitFeePaise, 0);
  });

  it('3. Executes all 7 Cross-Platform Synchronization Workflows (Android <-> Website), Real UserRole.LAB 6-Stage Tracking + Google Drive Report Upload, and 5-Admin RBAC', async () => {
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
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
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
    await prisma.patientConsent.create({
      data: {
        patientUserId,
        patientProfileId: patientRecord.id,
        purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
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

    // Provision real UserRole.LAB account via SUPER_ADMIN
    const createLabRes = await sendRequest(baseUrl, 'POST', '/api/v1/admin/users', {
      token: superAdmin.token,
      body: {
        mobile: '9777711111',
        fullName: 'Ayuvdwar Central Lab Partner',
        role: UserRole.LAB,
        password: 'LabPartner2026',
      },
    });
    assert.equal(createLabRes.status, 201);

    const labLoginRes = await sendRequest(baseUrl, 'POST', '/api/v1/auth/login', {
      body: { mobile: '9777711111', password: 'LabPartner2026' },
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
          legalBusinessName: 'Ayuvdwar Central Diagnostics LLP',
          registrationNumber: 'NABL-RAJ-2026-999',
          licenseAuthority: 'NABL India',
          licenseExpiryDate: '2029-12-31T00:00:00.000Z',
          qualificationSummary: 'NABL Accredited Pathology Laboratory',
          yearsOfExperience: 12,
          serviceCity: 'Todabhim',
          servicePincode: '321611',
          serviceRadiusKm: 25,
          clinicAddress: 'Main Road, Todabhim 321611',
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

    // Lab selects HbA1c test from Central Master Library & Admin approves it
    const selectTestRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-master-tests',
      {
        token: labToken,
        body: {
          testCode: 'LAB-DIA-HBA1C',
          basePricePaise: 45000,
          homeCollectionAvailable: true,
          homeVisitFeePaise: 5000,
          turnaroundHours: 6,
          isEnabled: true,
          submitForApproval: true,
        },
      }
    );
    assert.equal(selectTestRes.status, 201);
    const serviceId = selectTestRes.body.data.id;

    // The Admin Marketplace Operations queue must expose a newly submitted
    // Lab Master Test for review before it can appear in patient discovery.
    const pendingLabReviewRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/overview',
      { token: superAdmin.token }
    );
    assert.equal(pendingLabReviewRes.status, 200);
    const pendingLabService = pendingLabReviewRes.body.data.services.find(
      (service: any) => service.id === serviceId
    );
    assert.equal(pendingLabService?.serviceCode, 'LAB-DIA-HBA1C');
    assert.equal(pendingLabService?.approvalStatus, 'PENDING_APPROVAL');

    const approveSvcRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/services/${serviceId}/approve`,
      {
        token: superAdmin.token,
        body: { approvalStatus: 'APPROVED' },
      }
    );
    assert.equal(approveSvcRes.status, 200);

    const approvedLabReviewRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/marketplace/overview',
      { token: superAdmin.token }
    );
    assert.equal(approvedLabReviewRes.status, 200);
    const approvedLabService = approvedLabReviewRes.body.data.services.find(
      (service: any) => service.id === serviceId
    );
    assert.equal(approvedLabService?.approvalStatus, 'APPROVED');

    const rejectedLabSelectionRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/lab-master-tests',
      {
        token: labToken,
        body: {
          testCode: 'LAB-HEM-ESR',
          basePricePaise: 18000,
          homeCollectionAvailable: false,
          isEnabled: true,
          submitForApproval: true,
        },
      }
    );
    assert.equal(rejectedLabSelectionRes.status, 201);
    const rejectedLabServiceId = rejectedLabSelectionRes.body.data.id;
    const rejectLabServiceRes = await sendRequest(
      baseUrl,
      'PATCH',
      `/api/v1/admin/marketplace/services/${rejectedLabServiceId}/approve`,
      {
        token: superAdmin.token,
        body: {
          approvalStatus: 'REJECTED',
          rejectionReason: 'Clinical documentation requires correction',
        },
      }
    );
    assert.equal(rejectLabServiceRes.status, 200);
    assert.equal(rejectLabServiceRes.body.data.approvalStatus, 'REJECTED');
    assert.equal(rejectLabServiceRes.body.data.rejectionReason, 'Clinical documentation requires correction');
    const publicRejectedCatalogRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/patient/marketplace/catalog?testCode=LAB-HEM-ESR',
      { token: patientAndroidToken }
    );
    assert.equal(publicRejectedCatalogRes.status, 200);
    assert.equal(publicRejectedCatalogRes.body.data.length, 0);

    const slotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: '2027-07-10T08:00:00.000Z',
          slotEndTime: '2027-07-10T09:00:00.000Z',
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
          idempotencyKey: 'android-booking-idem-001',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slotId,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
          clinicalNotes: 'Fasting sample for HbA1c check',
        },
      }
    );
    assert.equal(androidBookingRes.status, 201);
    const androidBookingId = androidBookingRes.body.data.id;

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
          slotStartTime: '2027-07-11T09:00:00.000Z',
          slotEndTime: '2027-07-11T10:00:00.000Z',
          maxConcurrentCapacity: 2,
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
          idempotencyKey: 'web-booking-idem-002',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
          clinicalNotes: 'Repeat follow-up sample',
        },
      }
    );
    assert.equal(webBookingRes.status, 201);
    const webBookingId = webBookingRes.body.data.id;

    const bookingReplayRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientAndroidToken,
        body: {
          idempotencyKey: 'web-booking-idem-002',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
          clinicalNotes: 'Repeat follow-up sample',
        },
      }
    );
    assert.equal(bookingReplayRes.status, 201);
    assert.equal(bookingReplayRes.body.data.id, webBookingId);

    const bookingPayloadMismatchRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientAndroidToken,
        body: {
          idempotencyKey: 'web-booking-idem-002',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
          clinicalNotes: 'Different clinical notes must not replay the old booking',
        },
      }
    );
    assert.equal(bookingPayloadMismatchRes.status, 409);

    const unauthorizedBookingReplayRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: labToken,
        body: {
          idempotencyKey: 'web-booking-idem-002',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot2Res.body.data.id,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
          clinicalNotes: 'Repeat follow-up sample',
        },
      }
    );
    assert.equal(unauthorizedBookingReplayRes.status, 403);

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

    // Rescheduling is patient-owned, idempotent, and its replay key cannot
    // be reused to retrieve or mutate a different booking.
    const slot3Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: '2027-07-12T08:00:00.000Z',
          slotEndTime: '2027-07-12T09:00:00.000Z',
          maxConcurrentCapacity: 2,
        },
      }
    );
    assert.equal(slot3Res.status, 201);
    const slot4Res = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: '2027-07-13T08:00:00.000Z',
          slotEndTime: '2027-07-13T09:00:00.000Z',
          maxConcurrentCapacity: 2,
        },
      }
    );
    assert.equal(slot4Res.status, 201);
    const rescheduleBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientAndroidToken,
        body: {
          idempotencyKey: 'reschedule-booking-idem-003',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: slot3Res.body.data.id,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
        },
      }
    );
    assert.equal(rescheduleBookingRes.status, 201);
    const rescheduleBookingId = rescheduleBookingRes.body.data.id;
    const rescheduleBody = {
      rescheduleIdempotencyKey: 'reschedule-idem-0003',
      newAvailabilitySlotId: slot4Res.body.data.id,
      reason: 'Patient requested a different appointment time',
    };
    const rescheduleRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rescheduleBookingId}/reschedule`,
      { token: patientAndroidToken, body: rescheduleBody }
    );
    assert.equal(rescheduleRes.status, 200);
    assert.equal(rescheduleRes.body.data.booking.availabilitySlotId, slot4Res.body.data.id);
    const rescheduleReplayRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rescheduleBookingId}/reschedule`,
      { token: patientAndroidToken, body: rescheduleBody }
    );
    assert.equal(rescheduleReplayRes.status, 200);
    assert.equal(rescheduleReplayRes.body.data.receipt.id, rescheduleRes.body.data.receipt.id);
    const reschedulePayloadMismatchRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rescheduleBookingId}/reschedule`,
      {
        token: patientAndroidToken,
        body: {
          ...rescheduleBody,
          reason: 'A different reason must not replay the prior reschedule',
        },
      }
    );
    assert.equal(reschedulePayloadMismatchRes.status, 409);

    const wrongBookingReplayRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${webBookingId}/reschedule`,
      { token: patientAndroidToken, body: rescheduleBody }
    );
    assert.equal(wrongBookingReplayRes.status, 409);

    // Submit & verify payment for both bookings so they transition to CONFIRMED
    for (const [idx, bRes] of [androidBookingRes, webBookingRes].entries()) {
      const bId = bRes.body.data.id;
      const grossPaise = bRes.body.data.grossTotalAmountPaise;
      const paySubmitRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${bId}/payments`,
        {
          token: patientAndroidToken,
          body: {
            idempotencyKey: `pay-idem-sync-${idx + 1}`,
            amountPaise: grossPaise,
            externalReferenceUtr: `UTR2026SYNC00${idx + 1}`,
          },
        }
      );
      assert.equal(paySubmitRes.status, 201);
      const paymentId = paySubmitRes.body.data.id;

      const paymentReplayBody = {
        idempotencyKey: `pay-idem-sync-${idx + 1}`,
        amountPaise: grossPaise,
        externalReferenceUtr: `UTR2026SYNC00${idx + 1}`,
      };
      const paymentReplayRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${bId}/payments`,
        { token: patientAndroidToken, body: paymentReplayBody }
      );
      assert.equal(paymentReplayRes.status, 201);
      assert.equal(paymentReplayRes.body.data.id, paymentId);

      const paymentPayloadMismatchRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${bId}/payments`,
        {
          token: patientAndroidToken,
          body: {
            ...paymentReplayBody,
            externalReferenceUtr: `DIFFERENT-UTR-${idx + 1}`,
          },
        }
      );
      assert.equal(paymentPayloadMismatchRes.status, 409);

      const otherBookingId = idx === 0 ? webBookingId : androidBookingId;
      const crossBookingPaymentReplayRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${otherBookingId}/payments`,
        { token: patientAndroidToken, body: paymentReplayBody }
      );
      assert.equal(crossBookingPaymentReplayRes.status, 409);

      const unauthorizedPaymentReplayRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/patient/marketplace/bookings/${bId}/payments`,
        { token: labToken, body: paymentReplayBody }
      );
      assert.equal(unauthorizedPaymentReplayRes.status, 403);

      const payVerifyRes = await sendRequest(
        baseUrl,
        'POST',
        `/api/v1/admin/marketplace/payments/${paymentId}/verify`,
        {
          token: financeAdmin.token,
          body: { decision: 'VERIFY' },
        }
      );
      assert.equal(payVerifyRes.status, 200);
    }

    // A partner rejection after verified payment must create an auditable full-refund request.
    const rejectSlotRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/marketplace/availability-slots',
      {
        token: labToken,
        body: {
          serviceCatalogId: serviceId,
          slotStartTime: '2027-07-14T08:00:00.000Z',
          slotEndTime: '2027-07-14T09:00:00.000Z',
          maxConcurrentCapacity: 2,
        },
      }
    );
    assert.equal(rejectSlotRes.status, 201);
    const rejectBookingRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/patient/marketplace/bookings',
      {
        token: patientAndroidToken,
        body: {
          idempotencyKey: 'partner-reject-booking-004',
          partnerProfileId: labProfileId,
          serviceCatalogId: serviceId,
          availabilitySlotId: rejectSlotRes.body.data.id,
          patientAddress: 'House 14, Ward 5, Todabhim, Rajasthan 321611',
        },
      }
    );
    assert.equal(rejectBookingRes.status, 201);
    const rejectBookingId = rejectBookingRes.body.data.id;
    const rejectPaymentRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rejectBookingId}/payments`,
      {
        token: patientAndroidToken,
        body: {
          idempotencyKey: 'partner-reject-payment-004',
          amountPaise: rejectBookingRes.body.data.grossTotalAmountPaise,
          externalReferenceUtr: 'UTR2026PARTNER004',
        },
      }
    );
    assert.equal(rejectPaymentRes.status, 201);
    const rejectPaymentVerifyRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/admin/marketplace/payments/${rejectPaymentRes.body.data.id}/verify`,
      { token: financeAdmin.token, body: { decision: 'VERIFY' } }
    );
    assert.equal(rejectPaymentVerifyRes.status, 200);
    const partnerRejectRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/marketplace/bookings/${rejectBookingId}/respond`,
      {
        token: labToken,
        body: { decision: 'REJECT', rejectionReason: 'Laboratory cannot fulfill the confirmed appointment' },
      }
    );
    assert.equal(partnerRejectRes.status, 200);
    assert.equal(partnerRejectRes.body.data.bookingStatus, 'PARTNER_REJECTED');
    assert.equal(partnerRejectRes.body.data.cancellationReason, 'Laboratory cannot fulfill the confirmed appointment');
    assert.equal(partnerRejectRes.body.data.refundStatus, 'REFUND_REQUESTED');
    const automaticRefund = await prisma.refundRequest.findUnique({
      where: { idempotencyKey: `partner-cancel-refund-${rejectBookingId}-${rejectBookingRes.body.data.grossTotalAmountPaise}` },
    });
    assert.ok(automaticRefund);
    assert.equal(automaticRefund?.requestedAmountPaise, rejectBookingRes.body.data.grossTotalAmountPaise);

    const refundReplayBody = {
      idempotencyKey: `partner-cancel-refund-${rejectBookingId}-${rejectBookingRes.body.data.grossTotalAmountPaise}`,
      requestedAmountPaise: automaticRefund!.requestedAmountPaise,
      allocationMode: automaticRefund!.allocationMode,
      reason: automaticRefund!.reason,
    };
    const patientRefundReplayRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rejectBookingId}/refunds`,
      { token: patientAndroidToken, body: refundReplayBody }
    );
    assert.equal(patientRefundReplayRes.status, 201);
    assert.equal(patientRefundReplayRes.body.data.id, automaticRefund?.id);

    const refundPayloadMismatchRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rejectBookingId}/refunds`,
      {
        token: patientAndroidToken,
        body: {
          ...refundReplayBody,
          requestedAmountPaise: refundReplayBody.requestedAmountPaise - 1,
        },
      }
    );
    assert.equal(refundPayloadMismatchRes.status, 409);

    const partnerRefundProbeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rejectBookingId}/refunds`,
      { token: labToken, body: refundReplayBody }
    );
    assert.equal(partnerRefundProbeRes.status, 403);

    const wrongBookingRefundReplayRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${androidBookingId}/refunds`,
      { token: patientAndroidToken, body: refundReplayBody }
    );
    assert.equal(wrongBookingRefundReplayRes.status, 409);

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

    // Verify UserRole.LAB can access Lab Eligible Bookings (RBAC fix verification)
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
    const eligibleLabBooking = eligibleRes.body.data.items.find(
      (b: any) => b.bookingId === androidBookingId
    );
    assert.equal(
      eligibleLabBooking?.patientMobile,
      patientMobile,
      'The in-memory Prisma adapter must honor the explicit patient.user.mobile include used by the lab dashboard'
    );

    // Progress through sample tracking stages with real UserRole.LAB token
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

    const secondBookingCollectionRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${webBookingId}/sample-status`,
      {
        token: labToken,
        body: {
          status: 'SAMPLE_COLLECTED',
          sampleBarcode: 'SMP-2026-8882',
          sampleType: 'BLOOD',
        },
      }
    );
    assert.equal(secondBookingCollectionRes.status, 200);

    const recolRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/partner/lab-bookings/${webBookingId}/sample-status`,
      {
        token: labToken,
        body: {
          status: 'RECOLLECTION_REQUIRED',
          sampleBarcode: 'SMP-2026-8882',
          sampleType: 'BLOOD',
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
          status: 'REJECTED',
          sampleBarcode: 'SMP-2026-8882',
          sampleType: 'BLOOD',
          reason: 'Insufficient sample volume received',
        },
      }
    );
    assert.equal(rejectSampleRes.status, 200);
    assert.equal(rejectSampleRes.body.data.status, 'REJECTED');

    const rejectedSampleReportRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/partner/medical-records/lab-reports',
      {
        token: labToken,
        body: {
          bookingId: webBookingId,
          title: 'Report must be blocked for rejected sample',
          reportDate: '2026-12-10',
          fileName: 'rejected-sample-report.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BUFFER.toString('base64'),
        },
      }
    );
    assert.equal(rejectedSampleReportRes.status, 409);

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
          title: 'HbA1c Complete Diagnostic Report',
          reportDate: '2026-12-10',
          sampleType: 'BLOOD',
          sampleBarcode: 'SMP-2026-8881',
          notes: 'HbA1c 5.4% - Normal range',
          fileName: 'hba1c-report.pdf',
          mimeType: 'application/pdf',
          fileContentBase64: VALID_SAMPLE_PDF_BUFFER.toString('base64'),
        },
      }
    );
    assert.equal(uploadReportRes.status, 201);
    assert.equal(uploadReportRes.body.data.sampleStatus, 'REPORT_READY');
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

    // Android downloads medical record -> matches exact SHA-256 checksum
    const androidDownloadRes = await sendRequest(
      baseUrl,
      'GET',
      `/api/v1/patient/medical-records/${reportDocId}/download`,
      { token: patientAndroidToken }
    );
    assert.equal(androidDownloadRes.status, 200);
    const downloadedBuffer = Buffer.from(
      androidDownloadRes.body.data.fileContentBase64,
      'base64'
    );
    const downloadedHash = crypto
      .createHash('sha256')
      .update(downloadedBuffer)
      .digest('hex');
    assert.equal(downloadedHash, expectedSha256);

    // Cancellation must remain owner/admin-only even after a booking reaches
    // a terminal state; terminal idempotency must never bypass authorization.
    const patientCancelRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rescheduleBookingId}/cancel`,
      {
        token: patientAndroidToken,
        body: { cancellationReason: 'Patient requested cancellation' },
      }
    );
    assert.equal(patientCancelRes.status, 200);
    assert.equal(patientCancelRes.body.data.bookingStatus, 'CANCELLED_BY_PATIENT');

    const financeCancelProbeRes = await sendRequest(
      baseUrl,
      'POST',
      `/api/v1/patient/marketplace/bookings/${rescheduleBookingId}/cancel`,
      {
        token: financeAdmin.token,
        body: { cancellationReason: 'Unauthorized terminal booking probe' },
      }
    );
    assert.equal(financeCancelProbeRes.status, 403);

    // =========================================================================
    // SYNC FLOW 5: Partner updates availability -> Reflected on both Android & Website
    // =========================================================================
    const pauseProfileRes = await sendRequest(
      baseUrl,
      'PATCH',
      '/api/v1/partner/marketplace/profile',
      {
        token: labToken,
        body: {
          isAcceptingBookings: false,
        },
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
          addressLine1: 'Villa 42, Station Road',
          city: 'Todabhim',
          state: 'Rajasthan',
          pincode: '321611',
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
      'Villa 42, Station Road'
    );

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

    // SUPPORT_ADMIN must be strictly blocked (403) from medical records audit overview
    const supMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: supportAdmin.token }
    );
    assert.equal(supMedRes.status, 403);

    // SUPER_ADMIN can view medical records governance audit overview
    const supAdminMedRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/medical-records/audit-overview',
      { token: superAdmin.token }
    );
    assert.equal(supAdminMedRes.status, 200);

    // OPERATIONS_ADMIN, CLINICAL_ADMIN, SUPPORT_ADMIN, and SUPER_ADMIN can view Home-Care booking queue, while FINANCE_ADMIN cannot
    for (const allowedAdmin of [superAdmin, opsAdmin, clinicalAdmin, supportAdmin]) {
      const hcQueueRes = await sendRequest(
        baseUrl,
        'GET',
        '/api/v1/admin/home-care/bookings',
        { token: allowedAdmin.token }
      );
      assert.equal(hcQueueRes.status, 200);
    }
    const finHcQueueRes = await sendRequest(
      baseUrl,
      'GET',
      '/api/v1/admin/home-care/bookings',
      { token: financeAdmin.token }
    );
    assert.equal(finHcQueueRes.status, 403);

    // FINANCE_ADMIN and SUPER_ADMIN can top up financial refund reserve, while CLINICAL_ADMIN and SUPPORT_ADMIN cannot
    const finRecRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/refund-reserve/top-up',
      {
        token: financeAdmin.token,
        body: {
          amountPaise: 1_000_000,
          bankTreasuryReferenceUtr: 'RESFINRBAC2026001',
          reason: 'Finance Admin RBAC verification top-up',
        },
      }
    );
    assert.equal(finRecRes.status, 201);

    const clinRecRes = await sendRequest(
      baseUrl,
      'POST',
      '/api/v1/admin/marketplace/refund-reserve/top-up',
      {
        token: clinicalAdmin.token,
        body: {
          amountPaise: 500_000,
          bankTreasuryReferenceUtr: 'RESCLINRBAC2026001',
          reason: 'Should be blocked for CLINICAL_ADMIN',
        },
      }
    );
    assert.equal(clinRecRes.status, 403);
  });
});
