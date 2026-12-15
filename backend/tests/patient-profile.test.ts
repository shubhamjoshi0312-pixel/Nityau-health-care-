import { test, describe, before } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { generatePatientId } from '../src/common/utils/patient-id.util.js';
import { PatientService } from '../src/modules/patient/patient.service.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import { BloodGroup, Gender } from '@prisma/client';

describe('Step 3.1: Patient Identity & Profile Foundation (Test Adapter)', () => {
  const app = createApp();

  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'patient-uuid-1111',
      mobile: '9811122233',
      role: UserRole.PATIENT,
      fullName: 'Aarav Verma',
    });
    testPrismaAdapter.seedTestUser({
      id: 'patient-uuid-2222',
      mobile: '9844455566',
      role: UserRole.PATIENT,
      fullName: 'Patient Two',
    });
    testPrismaAdapter.seedTestUser({
      id: 'nurse-uuid-3333',
      mobile: '9877788899',
      role: UserRole.STAFF_NURSE,
      fullName: 'Nurse Three',
    });
  });

  // Test Tokens
  const patientAToken = cryptoUtil.signAccessToken({
    userId: 'patient-uuid-1111',
    mobile: '9811122233',
    role: UserRole.PATIENT,
  });

  const nurseToken = cryptoUtil.signAccessToken({
    userId: 'nurse-uuid-3333',
    mobile: '9877788899',
    role: UserRole.STAFF_NURSE,
  });

  test('Patient ID Generator generates valid, unique NA-P-XXXXXXXX format', () => {
    const id1 = generatePatientId();
    const id2 = generatePatientId();

    assert.ok(id1.startsWith('NA-P-'));
    assert.ok(id2.startsWith('NA-P-'));
    assert.strictEqual(id1.length, 13); // 'NA-P-' (5) + 8 chars = 13
    assert.notStrictEqual(id1, id2);
    assert.match(id1, /^NA-P-[2-9A-HJ-NP-Z]{8}$/);
  });

  test('GET /api/v1/patient/profile rejects unauthenticated request with 401', async () => {
    const res = await request(app).get('/api/v1/patient/profile');

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('GET /api/v1/patient/profile rejects staff token with 403 Forbidden', async () => {
    const res = await request(app)
      .get('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${nurseToken}`);

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('GET /api/v1/patient/profile succeeds with authenticated patient token', async () => {
    const res = await request(app)
      .get('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.userId, 'patient-uuid-1111');
    assert.ok(res.body.data.patientId.startsWith('NA-P-'));
    assert.ok(typeof res.body.data.profileCompletionPercentage === 'number');
  });

  test('Patient Isolation: Patient A profile retrieval cannot be hijacked by passing query params', async () => {
    const res = await request(app)
      .get('/api/v1/patient/profile?patientId=NA-P-OTHER999&userId=patient-uuid-2222')
      .set('Authorization', `Bearer ${patientAToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.userId, 'patient-uuid-1111');
    assert.notStrictEqual(res.body.data.userId, 'patient-uuid-2222');
  });

  test('PATCH /api/v1/patient/profile validates Indian pincode format (rejects invalid)', async () => {
    const res = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({ pincode: '123' });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('PATCH /api/v1/patient/profile validates emergency contact mobile number', async () => {
    const res = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        emergencyContacts: [
          {
            name: 'Priya Sharma',
            relationship: 'Sister',
            mobile: '12345',
          },
        ],
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('PATCH /api/v1/patient/profile allows basic demographic updates without clinical consent and blocks clinical/emergency fields without consent (403)', async () => {
    const demoRes = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        firstName: 'Aarav',
        lastName: 'Verma',
        dateOfBirth: '1992-08-20',
        gender: Gender.MALE,
        addressLine1: 'Flat 402, Shanti Niketan',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
      });
    assert.strictEqual(demoRes.status, 200);
    assert.strictEqual(demoRes.body.data.firstName, 'Aarav');

    const blockedClinicalRes = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        bloodGroup: 'O+',
      });
    assert.strictEqual(blockedClinicalRes.status, 403);
    assert.strictEqual(blockedClinicalRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');

    const blockedEmergencyRes = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        emergencyContacts: [
          {
            name: 'Meera Verma',
            relationship: 'Mother',
            mobile: '9899988877',
            priority: 1,
            isActive: true,
          },
        ],
      });
    assert.strictEqual(blockedEmergencyRes.status, 403);
    assert.strictEqual(blockedEmergencyRes.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('re-saving an unchanged consent grant preserves its timestamp; revocation and re-grant create a fresh snapshot', async () => {
    const firstGrant = await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'CLINICAL_CONSULTATION',
        isGranted: true,
        consentVersion: '1.0',
      });
    assert.strictEqual(firstGrant.status, 200);
    const originalGrantedAt = firstGrant.body.data.grantedAt;
    assert.ok(originalGrantedAt);

    const repeatedGrant = await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'CLINICAL_CONSULTATION',
        isGranted: true,
        consentVersion: '1.0',
      });
    assert.strictEqual(repeatedGrant.status, 200);
    assert.strictEqual(repeatedGrant.body.data.grantedAt, originalGrantedAt);

    const versionUpdated = await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'CLINICAL_CONSULTATION',
        isGranted: true,
        consentVersion: '2.0',
      });
    assert.strictEqual(versionUpdated.status, 200);
    assert.strictEqual(versionUpdated.body.data.consentVersion, '2.0');
    assert.notStrictEqual(versionUpdated.body.data.grantedAt, originalGrantedAt);
    const currentGrantedAt = versionUpdated.body.data.grantedAt;

    const revoked = await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'CLINICAL_CONSULTATION',
        isGranted: false,
        consentVersion: '1.0',
      });
    assert.strictEqual(revoked.status, 200);
    assert.ok(revoked.body.data.revokedAt);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const reGranted = await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'CLINICAL_CONSULTATION',
        isGranted: true,
        consentVersion: '1.0',
      });
    assert.strictEqual(reGranted.status, 200);
    assert.ok(reGranted.body.data.grantedAt);
    assert.notStrictEqual(reGranted.body.data.grantedAt, currentGrantedAt);
    assert.strictEqual(reGranted.body.data.revokedAt, null);
  });

  test('PATCH /api/v1/patient/profile updates profile and recalculates completion percentage once required consents are granted', async () => {
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'CARE_RECORD_PROCESSING',
        isGranted: true,
        consentVersion: '1.0',
      });
    await request(app)
      .put('/api/v1/patient/consents')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        purpose: 'EMERGENCY_CONTACT_DISCLOSURE',
        isGranted: true,
        consentVersion: '1.0',
      });

    const updatePayload = {
      firstName: 'Aarav',
      lastName: 'Verma',
      dateOfBirth: '1992-08-20',
      gender: Gender.MALE,
      bloodGroup: 'O+',
      addressLine1: 'Flat 402, Shanti Niketan',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
      emergencyContacts: [
        {
          name: 'Meera Verma',
          relationship: 'Mother',
          mobile: '9899988877',
          priority: 1,
          isActive: true,
        },
      ],
      allergies: [
        {
          allergen: 'Dust Mites',
          severity: 'MILD',
          reaction: 'Sneezing',
        },
      ],
      importantMedicalInfo: {
        conditions: ['Mild Hypertension'],
        surgeries: [],
        implants: [],
        alerts: [],
      },
    };

    const res = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send(updatePayload);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.firstName, 'Aarav');
    assert.strictEqual(res.body.data.lastName, 'Verma');
    assert.strictEqual(res.body.data.bloodGroup, BloodGroup.O_POSITIVE);
    assert.strictEqual(res.body.data.bloodGroupDisplay, 'O+');
    assert.strictEqual(res.body.data.address.city, 'Pune');
    assert.strictEqual(res.body.data.emergencyContacts.length, 1);
    assert.strictEqual(res.body.data.allergies.length, 1);
    assert.strictEqual(res.body.data.importantMedicalInfo.classification, 'PATIENT_REPORTED');
    assert.strictEqual(res.body.data.profileCompletionPercentage, 100);
  });

  test('GET /api/v1/patient/profile/completion returns structured breakdown', async () => {
    const res = await request(app)
      .get('/api/v1/patient/profile/completion')
      .set('Authorization', `Bearer ${patientAToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(typeof res.body.data.percentage === 'number');
    assert.ok(Array.isArray(res.body.data.completedFields));
    assert.ok(Array.isArray(res.body.data.missingFields));
  });

  test('Deterministic Profile Completion Calculator accurately assesses field presence', () => {
    const incomplete = PatientService.calculateCompletion({
      firstName: 'Aarav',
      lastName: null,
      dateOfBirth: null,
      gender: Gender.NOT_SPECIFIED,
      bloodGroup: BloodGroup.NOT_SPECIFIED,
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
      emergencyContacts: [],
    });

    assert.strictEqual(incomplete.isComplete, false);
    assert.strictEqual(incomplete.completedFields.length, 4);
    assert.strictEqual(incomplete.missingFields.length, 5);
    assert.strictEqual(incomplete.percentage, 44);
  });

  test('PATCH /api/v1/patient/profile rejects injection of protected immutable fields (strict validation)', async () => {
    const res = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        firstName: 'Aarav',
        userId: 'hacked-user-id',
        role: 'SUPER_ADMIN',
        profileCompletionPercentage: 100,
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('PATCH /api/v1/patient/profile rejects unauthorized clinical classification injection', async () => {
    const res = await request(app)
      .patch('/api/v1/patient/profile')
      .set('Authorization', `Bearer ${patientAToken}`)
      .send({
        importantMedicalInfo: {
          conditions: ['Asthma'],
          classification: 'CLINICIAN_VERIFIED',
        },
      });

    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'VALIDATION_ERROR');
  });

  test('Patient ID Generator conforms strictly to NA-P-XXXXXXXX without timestamps or PII', () => {
    const samples = Array.from({ length: 25 }, () => generatePatientId());
    const idSet = new Set(samples);
    assert.strictEqual(idSet.size, 25, 'All 25 generated IDs must be distinct and non-colliding');

    for (const id of samples) {
      assert.match(id, /^NA-P-[2-9A-HJ-NP-Z]{8}$/, `ID ${id} must match format NA-P-XXXXXXXX`);
      const currentYear = new Date().getFullYear().toString();
      assert.strictEqual(
        id.includes(currentYear),
        false,
        `ID ${id} must not contain year ${currentYear}`
      );
    }
  });
});
