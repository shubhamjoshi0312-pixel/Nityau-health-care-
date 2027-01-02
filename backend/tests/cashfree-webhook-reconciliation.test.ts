import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AuditAction } from '@prisma/client';
import { CashfreePaymentService } from '../src/modules/marketplace/cashfree-payment.service.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

const secret = 'cashfree-webhook-test-secret';
const orderId = 'AYV_TEST_ORDER_00000000000000000000000000000000';
const bookingId = 'booking-cashfree-webhook-test';
const paymentId = 'second-capture-2002';
const originalFetch = globalThis.fetch;
const service = new CashfreePaymentService();

function signedWebhook(paymentStatus: string, cfPaymentId: string) {
  const timestamp = String(Date.now());
  const payload = {
    type: 'PAYMENT_SUCCESS_WEBHOOK',
    data: {
      order: { order_id: orderId, order_amount: 100, order_currency: 'INR' },
      payment: {
        cf_payment_id: cfPaymentId,
        payment_status: paymentStatus,
        payment_amount: 100,
        payment_currency: 'INR',
      },
    },
  };
  const rawBodyBuffer = Buffer.from(JSON.stringify(payload));
  const signatureHeader = createHmac('sha256', secret)
    .update(timestamp + rawBodyBuffer.toString('utf8'), 'utf8')
    .digest('base64');
  return { rawBodyBuffer, signatureHeader, timestampHeader: timestamp, parsedPayload: payload };
}

async function seedPaidBookingAndOrder() {
  await testPrismaAdapter.marketplaceBooking.create({
    data: {
      id: bookingId,
      bookedByUserId: 'patient-1',
      partnerProfileId: 'partner-1',
      grossTotalAmountPaise: 10000,
      quotedBasePricePaise: 10000,
      quotedHomeVisitFeePaise: 0,
      platformCommissionPaise: 500,
      partnerNetPayablePaise: 9500,
      bookingStatus: 'CONFIRMED',
      paymentStatus: 'PAID_VERIFIED',
      settlementStatus: 'HELD_IN_ESCROW',
    },
  });
  await testPrismaAdapter.cashfreePaymentOrder.create({
    data: {
      id: 'cashfree-order-row-1',
      bookingId,
      idempotencyKey: 'cashfree-idempotency-00000001',
      environment: 'test',
      cfOrderId: orderId,
      paymentSessionId: 'sandbox-session-1',
      amountPaise: 10000,
      currency: 'INR',
      status: 'PAID',
      cfPaymentId: 'first-capture-1001',
      cfPaymentStatus: 'SUCCESS',
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
}

beforeEach(async () => {
  process.env.NODE_ENV = 'test';
  process.env.CASHFREE_ENV = 'test';
  process.env.CASHFREE_CLIENT_ID = 'TEST_CASHFREE_CLIENT';
  process.env.CASHFREE_CLIENT_SECRET = secret;
  injectTestDatabaseAdapter(testPrismaAdapter);
  testPrismaAdapter.reset();
  await seedPaidBookingAndOrder();
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url.endsWith('/payments')
      ? [{
          cf_payment_id: paymentId,
          payment_status: 'SUCCESS',
          payment_amount: 100,
          payment_currency: 'INR',
        }]
      : { order_status: 'PAID', order_amount: 100, order_currency: 'INR' };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  injectTestDatabaseAdapter(null);
  delete process.env.CASHFREE_ENV;
  delete process.env.CASHFREE_CLIENT_ID;
  delete process.env.CASHFREE_CLIENT_SECRET;
});

describe('Cashfree webhook reconciliation safeguards', () => {
  it('writes one audit event for a first verified capture in the same transaction', async () => {
    await testPrismaAdapter.marketplaceBooking.update({
      where: { id: bookingId },
      data: { bookingStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' },
    });
    await testPrismaAdapter.cashfreePaymentOrder.update({
      where: { id: 'cashfree-order-row-1' },
      data: { status: 'CREATED', cfPaymentId: null, cfPaymentStatus: 'PENDING' },
    });

    const result = await service.processCashfreeWebhook(signedWebhook('SUCCESS', paymentId));
    assert.equal(result.paymentStatus, 'PAID_VERIFIED');

    const receipts = await testPrismaAdapter.paymentWebhookEventReceipt.findMany({ where: { providerCode: 'CASHFREE' } });
    const audits = await testPrismaAdapter.auditLog.findMany({
      where: { actorId: 'patient-1', action: AuditAction.MARKETPLACE_PAYMENT_VERIFIED },
    });
    assert.equal(receipts.length, 1);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].resourceType, 'PaymentWebhookEventReceipt');
    assert.equal(audits[0].resourceId, receipts[0].id);
    assert.match(String(audits[0].detailsJson), /PAID_VERIFIED/);
  });

  it('audits a second verified capture without overwriting the first paid order identity', async () => {
    const result = await service.processCashfreeWebhook(signedWebhook('SUCCESS', paymentId));
    assert.equal(result.paymentStatus, 'REQUIRES_REVIEW');

    const order = await testPrismaAdapter.cashfreePaymentOrder.findUnique({ where: { id: 'cashfree-order-row-1' } });
    assert.equal(order?.status, 'PAID');
    assert.equal(order?.cfPaymentId, 'first-capture-1001');
    assert.equal(order?.cfPaymentStatus, `SUCCESS_CONFLICT_REQUIRES_REVIEW:${paymentId}`);

    const receipts = await testPrismaAdapter.paymentWebhookEventReceipt.findMany({ where: { providerCode: 'CASHFREE' } });
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].providerEventId, paymentId);
    assert.equal(receipts[0].paymentLedgerEntryId, null);

    const audits = await testPrismaAdapter.auditLog.findMany({
      where: { actorId: 'patient-1', action: AuditAction.MARKETPLACE_PAYMENT_VERIFIED },
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].resourceType, 'PaymentWebhookEventReceipt');
    assert.equal(audits[0].resourceId, receipts[0].id);
    assert.match(String(audits[0].detailsJson), /REQUIRES_REVIEW/);
  });

  it('does not let a delayed FAILED/PENDING webhook downgrade a paid order or conflict marker', async () => {
    await service.processCashfreeWebhook(signedWebhook('SUCCESS', paymentId));
    const result = await service.processCashfreeWebhook(signedWebhook('FAILED', paymentId));
    assert.equal(result.paymentStatus, 'PENDING');

    const order = await testPrismaAdapter.cashfreePaymentOrder.findUnique({ where: { id: 'cashfree-order-row-1' } });
    assert.equal(order?.status, 'PAID');
    assert.equal(order?.cfPaymentId, 'first-capture-1001');
    assert.equal(order?.cfPaymentStatus, `SUCCESS_CONFLICT_REQUIRES_REVIEW:${paymentId}`);
  });

  it('does not create a duplicate audit event when the same second-capture webhook is replayed', async () => {
    await service.processCashfreeWebhook(signedWebhook('SUCCESS', paymentId));
    await service.processCashfreeWebhook(signedWebhook('SUCCESS', paymentId));
    const audits = await testPrismaAdapter.auditLog.findMany({
      where: { actorId: 'patient-1', action: AuditAction.MARKETPLACE_PAYMENT_VERIFIED },
    });
    assert.equal(audits.length, 1);
  });
});
