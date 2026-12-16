import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { UserRole } from '../src/common/types/roles.enum.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Secure refresh-token rotation', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.JWT_REFRESH_SECRET;
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'refresh-user-001',
      mobile: '9000000001',
      role: UserRole.PATIENT,
      fullName: 'Refresh Test Patient',
    });
  });

  it('persists only an HMAC digest and rotates a refresh credential exactly once', async () => {
    const initial = await authService.createRefreshSession('refresh-user-001');
    const initialHash = (await prisma.refreshToken.findUnique({
      where: { tokenHash: (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(initial.rawToken) },
    }))?.tokenHash;
    assert.ok(initialHash);
    assert.notEqual(initialHash, initial.rawToken);

    const rotated = await authService.rotateRefreshToken(initial.rawToken);
    assert.equal(rotated.user.id, 'refresh-user-001');
    assert.ok(rotated.accessToken);
    assert.notEqual(rotated.rawToken, initial.rawToken);

    const oldRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(initial.rawToken) },
    });
    assert.ok(oldRow?.consumedAt);
    assert.equal(oldRow?.replacedByTokenId !== null, true);
  });

  it('revokes the complete family when a consumed refresh credential is replayed', async () => {
    const initial = await authService.createRefreshSession('refresh-user-001');
    const rotated = await authService.rotateRefreshToken(initial.rawToken);

    await assert.rejects(
      () => authService.rotateRefreshToken(initial.rawToken),
      /reuse detected/i
    );

    const nextHash = (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(rotated.rawToken);
    const nextRow = await prisma.refreshToken.findUnique({ where: { tokenHash: nextHash } });
    assert.ok(nextRow?.revokedAt, 'replacement token must be revoked after replay');
  });

  it('rejects expired refresh credentials', async () => {
    const rawToken = (await import('../src/common/utils/crypto.util.js')).cryptoUtil.generateRefreshToken();
    await prisma.refreshToken.create({
      data: {
        familyId: '8e90a65e-4d0e-4f0c-9f4f-2f3cbf8c7d11',
        userId: 'refresh-user-001',
        tokenHash: (await import('../src/common/utils/crypto.util.js')).cryptoUtil.hashRefreshToken(rawToken),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await assert.rejects(() => authService.rotateRefreshToken(rawToken), /invalid or expired/i);
  });

  it('revokes every active refresh family after password change session revocation request', async () => {
    const first = await authService.createRefreshSession('refresh-user-001');
    const second = await authService.createRefreshSession('refresh-user-001');
    await authService.revokeRefreshSession(undefined, 'refresh-user-001');
    const cryptoUtil = (await import('../src/common/utils/crypto.util.js')).cryptoUtil;
    const rows = await Promise.all([
      prisma.refreshToken.findUnique({ where: { tokenHash: cryptoUtil.hashRefreshToken(first.rawToken) } }),
      prisma.refreshToken.findUnique({ where: { tokenHash: cryptoUtil.hashRefreshToken(second.rawToken) } }),
    ]);
    assert.ok(rows.every((row) => Boolean(row?.revokedAt)));
  });
});
