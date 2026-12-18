import { test, describe, before } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Patient notification inbox access control', () => {
  const app = createApp();

  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'notification-patient-001',
      mobile: '9811100011',
      role: UserRole.PATIENT,
      fullName: 'Notification Patient',
    });
    testPrismaAdapter.seedTestUser({
      id: 'notification-staff-001',
      mobile: '9811100012',
      role: UserRole.STAFF_NURSE,
      fullName: 'Notification Staff',
    });
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'notification-patient-001',
    mobile: '9811100011',
    role: UserRole.PATIENT,
  });
  const staffToken = cryptoUtil.signAccessToken({
    userId: 'notification-staff-001',
    mobile: '9811100012',
    role: UserRole.STAFF_NURSE,
  });

  test('notification inbox rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/patient/notifications');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('notification inbox is restricted to patient role', async () => {
    const response = await request(app)
      .get('/api/v1/patient/notifications')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('mark-all-read endpoint is restricted to patient role', async () => {
    const response = await request(app)
      .post('/api/v1/patient/notifications/read-all')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });
});
