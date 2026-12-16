import { test, describe, before } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import express, { Response } from 'express';
import jwt from 'jsonwebtoken';
import { authenticateToken, requireRole } from '../src/common/middleware/auth.middleware.js';
import { errorHandler } from '../src/common/middleware/error-handler.middleware.js';
import { requestIdMiddleware } from '../src/common/middleware/request-id.middleware.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { sendSuccess } from '../src/common/utils/response.util.js';
import { AuthenticatedRequest } from '../src/common/types/common.types.js';
import { env } from '../src/config/env.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Auth & RBAC Middleware Foundation', () => {
  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'test-user-123',
      mobile: '9800011122',
      role: UserRole.PATIENT,
    });
    testPrismaAdapter.seedTestUser({
      id: 'patient-456',
      mobile: '9811122233',
      role: UserRole.PATIENT,
    });
    testPrismaAdapter.seedTestUser({
      id: 'nurse-789',
      mobile: '9822233344',
      role: UserRole.STAFF_NURSE,
    });
    testPrismaAdapter.seedTestUser({
      id: 'deactivated-user-999',
      mobile: '9833344455',
      role: UserRole.PATIENT,
      isActive: false,
    });
  });

  // Test express harness with protected test routes
  const app = express();
  app.use(express.json());
  app.use(requestIdMiddleware);

  // Protected route requiring general authentication
  app.get('/protected-me', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
    sendSuccess(res, { user: req.user });
  });

  // Role-gated route requiring STAFF_NURSE or CRITICAL_CARE_NURSE
  app.get(
    '/protected-nurse-area',
    authenticateToken,
    requireRole(UserRole.STAFF_NURSE, UserRole.CRITICAL_CARE_NURSE),
    (req: AuthenticatedRequest, res: Response) => {
      sendSuccess(res, { area: 'nurse-console', user: req.user });
    }
  );

  // Role-gated route requiring SUPER_ADMIN
  app.get(
    '/protected-admin-area',
    authenticateToken,
    requireRole(UserRole.SUPER_ADMIN),
    (_req: AuthenticatedRequest, res: Response) => {
      sendSuccess(res, { area: 'admin-console' });
    }
  );

  app.use(errorHandler);

  test('Rejects request with 401 when Authorization header is missing', async () => {
    const res = await request(app).get('/protected-me');

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('Rejects request with 401 when Authorization header has invalid format', async () => {
    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', 'Basic invalid_token');

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
  });

  test('Rejects request with 401 when token is expired', async () => {
    const expiredToken = jwt.sign(
      {
        userId: 'test-user-expired',
        mobile: '9800011122',
        role: UserRole.PATIENT,
      },
      env.JWT_ACCESS_SECRET,
      {
        expiresIn: '-10s',
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      }
    );

    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', `Bearer ${expiredToken}`);

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'TOKEN_EXPIRED');
  });

  test('Rejects request with 401 when token is tampered/invalid signature', async () => {
    const forgedToken = jwt.sign(
      {
        userId: 'attacker',
        mobile: '9999999999',
        role: UserRole.SUPER_ADMIN,
      },
      'attacker_secret_key_that_does_not_match_server_secret_at_all'
    );

    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', `Bearer ${forgedToken}`);

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INVALID_TOKEN');
  });

  test('Rejects request with 401 when token has wrong issuer or audience', async () => {
    const wrongIssuerToken = jwt.sign(
      {
        userId: 'test-user-123',
        mobile: '9800011122',
        role: UserRole.PATIENT,
      },
      env.JWT_ACCESS_SECRET,
      {
        expiresIn: '5m',
        issuer: 'untrusted-external-issuer',
        audience: env.JWT_AUDIENCE,
      }
    );

    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', `Bearer ${wrongIssuerToken}`);

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INVALID_TOKEN');
  });

  test('Accepts valid Bearer token for authenticated route', async () => {
    const token = cryptoUtil.signAccessToken({
      userId: 'test-user-123',
      mobile: '9800011122',
      role: UserRole.PATIENT,
    });

    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', `Bearer ${token}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.user.id, 'test-user-123');
    assert.strictEqual(res.body.data.user.role, UserRole.PATIENT);
    assert.ok(res.body.data.user.jti);
  });

  test('Rejects a correctly signed token when its user record does not exist', async () => {
    const token = cryptoUtil.signAccessToken({
      userId: 'missing-user-999',
      mobile: '9899999999',
      role: UserRole.SUPER_ADMIN,
    });

    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', `Bearer ${token}`);

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
    assert.strictEqual(res.body.error.message, 'User account not found');
  });

  test('Rejects a correctly signed token when its user account is deactivated', async () => {
    const token = cryptoUtil.signAccessToken({
      userId: 'deactivated-user-999',
      mobile: '9833344455',
      role: UserRole.SUPER_ADMIN,
    });

    const res = await request(app)
      .get('/protected-me')
      .set('Authorization', `Bearer ${token}`);

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'UNAUTHORIZED');
    assert.strictEqual(res.body.error.message, 'User account is deactivated');
  });

  test('Rejects request with 403 when user lacks required role (PATIENT accessing nurse area)', async () => {
    const patientToken = cryptoUtil.signAccessToken({
      userId: 'patient-456',
      mobile: '9811122233',
      role: UserRole.PATIENT,
    });

    const res = await request(app)
      .get('/protected-nurse-area')
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error.code, 'INSUFFICIENT_PERMISSIONS');
    assert.ok(res.body.error.message.includes('Access forbidden for role: PATIENT'));
  });

  test('Allows request with 200 when user has permitted role (STAFF_NURSE accessing nurse area)', async () => {
    const nurseToken = cryptoUtil.signAccessToken({
      userId: 'nurse-789',
      mobile: '9822233344',
      role: UserRole.STAFF_NURSE,
    });

    const res = await request(app)
      .get('/protected-nurse-area')
      .set('Authorization', `Bearer ${nurseToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.area, 'nurse-console');
    assert.strictEqual(res.body.data.user.role, UserRole.STAFF_NURSE);
  });
});
