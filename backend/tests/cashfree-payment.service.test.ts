import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isCashfreeWebhookTimestampFresh,
  isCashfreePaymentDetailsConsistent,
  stableCashfreeBookingIdempotencyKey,
  stableCashfreeIdempotencyUuid,
  stableCashfreeOrderId,
  verifyCashfreeWebhookSignature,
} from '../src/modules/marketplace/cashfree-payment.service.js';

describe('Cashfree Sandbox payment primitives', () => {
  it('rejects malformed, stale, and future webhook timestamps to prevent replay', () => {
    const now = 1_798_545_600_000;
    assert.equal(isCashfreeWebhookTimestampFresh(String(now), now), true);
    assert.equal(isCashfreeWebhookTimestampFresh(String(now - 15 * 60 * 1000), now), true);
    assert.equal(isCashfreeWebhookTimestampFresh(String(now - 15 * 60 * 1000 - 1), now), false);
    assert.equal(isCashfreeWebhookTimestampFresh(String(now + 5 * 60 * 1000), now), true);
    assert.equal(isCashfreeWebhookTimestampFresh(String(now + 5 * 60 * 1000 + 1), now), false);
    assert.equal(isCashfreeWebhookTimestampFresh('not-a-timestamp', now), false);
    assert.equal(isCashfreeWebhookTimestampFresh('12345', now), false);
  });


  it('requires matching INR amounts and currencies in provider and webhook records', () => {
    const valid = {
      expectedAmountPaise: 12550,
      providerOrderAmount: 125.5,
      providerOrderCurrency: 'INR',
      providerPaymentAmount: '125.50',
      providerPaymentCurrency: 'INR',
      webhookOrderAmount: 125.5,
      webhookOrderCurrency: 'INR',
      webhookPaymentAmount: '125.50',
      webhookPaymentCurrency: 'INR',
    };
    assert.equal(isCashfreePaymentDetailsConsistent(valid), true);
    assert.equal(isCashfreePaymentDetailsConsistent({ ...valid, providerPaymentCurrency: 'USD' }), false);
    assert.equal(isCashfreePaymentDetailsConsistent({ ...valid, webhookPaymentCurrency: undefined }), false);
    assert.equal(isCashfreePaymentDetailsConsistent({ ...valid, webhookOrderCurrency: 'USD' }), false);
    assert.equal(isCashfreePaymentDetailsConsistent({ ...valid, webhookOrderAmount: 125.49 }), false);
    assert.equal(isCashfreePaymentDetailsConsistent({ ...valid, providerPaymentAmount: Number.NaN }), false);
    assert.equal(isCashfreePaymentDetailsConsistent({ ...valid, expectedAmountPaise: 0 }), false);
  });

  it('verifies the exact raw-body HMAC and rejects body or timestamp changes', () => {
    const secret = 'sandbox-test-secret';
    const timestamp = '1798545600000';
    const rawBody = Buffer.from('{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"payment":{"cf_payment_id":123}}}', 'utf8');
    const signature = createHmac('sha256', secret)
      .update(timestamp + '.' + rawBody.toString('utf8'), 'utf8')
      .digest('base64');

    assert.equal(verifyCashfreeWebhookSignature(secret, timestamp, rawBody, signature), true);
    assert.equal(
      verifyCashfreeWebhookSignature(secret, timestamp, Buffer.from(rawBody.toString('utf8') + ' '), signature),
      false
    );
    assert.equal(verifyCashfreeWebhookSignature(secret, timestamp + '1', rawBody, signature), false);
    assert.equal(verifyCashfreeWebhookSignature(secret, timestamp, rawBody, 'not-a-signature'), false);
  });

  it('uses one stable provider identity per booking across client retries', () => {
    const bookingId = 'booking-private-id';
    const first = stableCashfreeBookingIdempotencyKey(bookingId);
    const retryAfterFreshClientKey = stableCashfreeBookingIdempotencyKey(bookingId);
    const anotherBooking = stableCashfreeBookingIdempotencyKey('another-booking-id');

    assert.match(first, /^cashfree_booking_[0-9a-f]{40}$/);
    assert.equal(first, retryAfterFreshClientKey);
    assert.notEqual(first, anotherBooking);
    assert.equal(first.includes(bookingId), false);
  });

  it('creates stable provider-safe identifiers without exposing booking or patient identifiers', () => {
    const first = stableCashfreeIdempotencyUuid('checkout-attempt-000001');
    const repeated = stableCashfreeIdempotencyUuid('checkout-attempt-000001');
    const second = stableCashfreeIdempotencyUuid('checkout-attempt-000002');

    assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(first, repeated);
    assert.notEqual(first, second);

    const orderId = stableCashfreeOrderId('booking-private-id', 'checkout-attempt-000001');
    assert.match(orderId, /^AYV_[0-9A-F]{32}$/);
    assert.equal(orderId, stableCashfreeOrderId('booking-private-id', 'checkout-attempt-000001'));
    assert.notEqual(orderId, stableCashfreeOrderId('booking-private-id', 'checkout-attempt-000002'));
    assert.equal(orderId.includes('booking-private-id'), false);
  });
});
