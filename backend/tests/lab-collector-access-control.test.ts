import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Lab collector assignment access control', () => {
  const app = createApp();
  const patientToken = cryptoUtil.signAccessToken({
    userId: 'collector-test-patient', mobile: '9811100101', role: UserRole.PATIENT,
  });
  const adminToken = cryptoUtil.signAccessToken({
    userId: 'collector-test-admin', mobile: '9811100103', role: UserRole.SUPER_ADMIN,
  });
  const collectorToken = cryptoUtil.signAccessToken({
    userId: 'collector-test-user', mobile: '9811100102', role: UserRole.PHLEBOTOMIST,
  });

  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'collector-test-patient', mobile: '9811100101', role: UserRole.PATIENT,
      fullName: 'Collector Test Patient',
    });
    testPrismaAdapter.seedTestUser({
      id: 'collector-test-admin', mobile: '9811100103', role: UserRole.SUPER_ADMIN,
      fullName: 'Collector Test Admin',
    });
    testPrismaAdapter.seedTestUser({
      id: 'collector-test-user', mobile: '9811100102', role: UserRole.PHLEBOTOMIST,
      fullName: 'Collector Test User',
    });
  });

  it('rejects unauthenticated access to collector assignments', async () => {
    const response = await request(app).get('/api/v1/collector/lab-assignments');
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHORIZED');
  });

  it('does not allow patients to access the collector dashboard', async () => {
    const response = await request(app)
      .get('/api/v1/collector/lab-assignments')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  it('allows authorized operations admins to view pending collector requests', async () => {
    const response = await request(app)
      .get('/api/v1/admin/lab-staff/pending')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data.items, []);
  });

  it('requires an approved lab membership before a phlebotomist can load assignments', async () => {
    const response = await request(app)
      .get('/api/v1/collector/lab-assignments')
      .set('Authorization', `Bearer ${collectorToken}`);
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });
});
