import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

describe('Admin payment notification access and state', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.reset();
  });

  afterEach(() => {
    injectTestDatabaseAdapter(null);
  });

  function seedAdmin(role: UserRole, id: string) {
    const mobile = id === 'finance-admin' ? '9111100091' : '9111100092';
    testPrismaAdapter.seedTestUser({ id, mobile, role, fullName: role });
    return cryptoUtil.signAccessToken({ userId: id, mobile, role });
  }

  async function seedPayment(input: {
    id: string;
    utr: string;
    verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  }) {
    await prisma.paymentLedgerEntry.create({
      data: {
        id: input.id,
        bookingId: 'booking-notification-test',
        idempotencyKey: `idempotency-${input.id}`,
        entryType: 'COLLECTION_CREDIT',
        amountPaise: 12500,
        channelType: 'MANUAL_UTR_VERIFIED',
        externalReferenceUtr: input.utr,
        verificationStatus: input.verificationStatus,
        submittedByUserId: 'patient-user',
      },
    });
  }

  it('shows only pending UTR verification items to Finance Admin and excludes settled/rejected entries', async () => {
    const financeToken = seedAdmin(UserRole.FINANCE_ADMIN, 'finance-admin');
    await seedPayment({ id: 'payment-pending', utr: 'UTR-PENDING-001', verificationStatus: 'PENDING' });
    await seedPayment({ id: 'payment-verified', utr: 'UTR-VERIFIED-001', verificationStatus: 'VERIFIED' });
    await seedPayment({ id: 'payment-rejected', utr: 'UTR-REJECTED-001', verificationStatus: 'REJECTED' });

    const response = await request(createApp())
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${financeToken}`);

    assert.equal(response.status, 200);
    const items = response.body.data.items as Array<{ id: string; message: string; category: string }>;
    const paymentItems = items.filter((item) => item.category === 'PAYMENT_VERIFICATION');
    assert.equal(paymentItems.length, 1);
    assert.equal(paymentItems[0].id, 'notif_payment_verify_payment-pending');
    assert.match(paymentItems[0].message, /with UTR UTR-PENDING-001/);
    assert.match(paymentItems[0].message, /manual bank-credit verification/);
  });

  it('does not expose Finance payment notifications to Operations Admin', async () => {
    const operationsToken = seedAdmin(UserRole.OPERATIONS_ADMIN, 'operations-admin');
    await seedPayment({ id: 'payment-finance-only', utr: 'UTR-FINANCE-ONLY', verificationStatus: 'PENDING' });

    const response = await request(createApp())
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${operationsToken}`);

    assert.equal(response.status, 200);
    const items = response.body.data.items as Array<{ category: string }>;
    assert.equal(items.some((item) => item.category === 'PAYMENT_VERIFICATION'), false);
  });

  it('rejects patient access to the Admin notification inbox', async () => {
    const mobile = '9111100093';
    testPrismaAdapter.seedTestUser({ id: 'patient-user', mobile, role: UserRole.PATIENT });
    const patientToken = cryptoUtil.signAccessToken({
      userId: 'patient-user',
      mobile,
      role: UserRole.PATIENT,
    });

    const response = await request(createApp())
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${patientToken}`);

    assert.equal(response.status, 403);
  });
});
