import { test, describe, before } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Doctor live consultation access boundaries', () => {
  const app = createApp();

  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'consultation-doctor-001',
      mobile: '9811200011',
      role: UserRole.DOCTOR,
      fullName: 'Consultation Doctor',
    });
    testPrismaAdapter.seedTestUser({
      id: 'consultation-patient-001',
      mobile: '9811200012',
      role: UserRole.PATIENT,
      fullName: 'Consultation Patient',
    });
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'consultation-patient-001',
    mobile: '9811200012',
    role: UserRole.PATIENT,
  });

  test('incoming consultation list rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/doctors/me/consultations/incoming');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('incoming consultation list is restricted to doctor accounts', async () => {
    const response = await request(app)
      .get('/api/v1/doctors/me/consultations/incoming')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });
});
