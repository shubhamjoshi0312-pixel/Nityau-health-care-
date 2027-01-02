import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  AuditAction,
  MarketplaceBookingStatus,
  MarketplacePaymentStatus,
  MarketplaceRefundStatus,
  MarketplaceSettlementStatus,
  PaymentChannelType,
  PaymentLedgerEntryType,
  PaymentVerificationStatus,
  RefundAllocationMode,
} from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { auditService } from '../../common/services/audit.service.js';
import { ErrorCodes, type ErrorCode } from '../../common/errors/error-codes.js';
import { prisma, runSerializableTransaction } from '../../database/prisma.js';
import { SLOT_RELEASE_TERMINAL_STATUSES } from './marketplace.types.js';

const CASHFREE_TEST_BASE_URL = 'https://sandbox.cashfree.com/pg';
const CASHFREE_API_VERSION = '2025-01-01';

function fail(message: string, statusCode = 503, code: ErrorCode = ErrorCodes.SERVICE_UNAVAILABLE): never {
  throw new AppError(message, statusCode, code);
}

export function isCashfreeWebhookTimestampFresh(
  timestamp: string,
  nowMs = Date.now(),
  maxAgeMs = 15 * 60 * 1000,
  maxFutureSkewMs = 5 * 60 * 1000
): boolean {
  // Cashfree sends Unix epoch milliseconds in x-webhook-timestamp.
  if (!/^\d{13}$/.test(timestamp)) return false;
  const timestampMs = Number(timestamp);
  if (!Number.isSafeInteger(timestampMs) || timestampMs <= 0) return false;
  return timestampMs >= nowMs - maxAgeMs && timestampMs <= nowMs + maxFutureSkewMs;
}

export function isCashfreePaymentDetailsConsistent(input: {
  expectedAmountPaise: number;
  providerOrderAmount: unknown;
  providerOrderCurrency: unknown;
  providerPaymentAmount: unknown;
  providerPaymentCurrency: unknown;
  webhookOrderAmount: unknown;
  webhookOrderCurrency: unknown;
  webhookPaymentAmount: unknown;
  webhookPaymentCurrency: unknown;
}): boolean {
  const amountMatches = (value: unknown) => {
    const amount = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
    return Number.isFinite(amount) && amount > 0 && Math.round(amount * 100) === input.expectedAmountPaise;
  };
  const isInr = (value: unknown) => typeof value === 'string' && value.trim().toUpperCase() === 'INR';

  return Number.isSafeInteger(input.expectedAmountPaise) &&
    input.expectedAmountPaise > 0 &&
    amountMatches(input.providerOrderAmount) &&
    amountMatches(input.providerPaymentAmount) &&
    amountMatches(input.webhookOrderAmount) &&
    amountMatches(input.webhookPaymentAmount) &&
    isInr(input.providerOrderCurrency) &&
    isInr(input.providerPaymentCurrency) &&
    isInr(input.webhookOrderCurrency) &&
    isInr(input.webhookPaymentCurrency);
}

export function verifyCashfreeWebhookSignature(
  secret: string,
  timestamp: string,
  rawBodyBuffer: Buffer,
  signature: string
): boolean {
  if (!secret || !timestamp || !signature || !rawBodyBuffer?.length) return false;
  const expected = createHmac('sha256', secret)
    .update(timestamp + rawBodyBuffer.toString('utf8'), 'utf8')
    .digest();
  const received = Buffer.from(signature, 'base64');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function stableCashfreeIdempotencyUuid(idempotencyKey: string): string {
  const hex = createHash('sha256').update(`AYUVDWAR:CASHFREE:IDEMPOTENCY:${idempotencyKey}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function stableCashfreeBookingIdempotencyKey(bookingId: string): string {
  // One provider order identity per booking: retries with fresh client request IDs
  // must recover the same Cashfree order if the DB write after provider creation failed.
  return `cashfree_booking_${createHash('sha256').update(bookingId).digest('hex').slice(0, 40)}`;
}

export function stableCashfreeOrderId(bookingId: string, idempotencyKey: string): string {
  const digest = createHash('sha256')
    .update(`AYUVDWAR:CASHFREE:TEST:${bookingId}:${idempotencyKey}`)
    .digest('hex')
    .slice(0, 32)
    .toUpperCase();
  return `AYV_${digest}`;
}

function getTestCredentials(requireCheckoutUrls = false) {
  const configuredEnvironment = (process.env.CASHFREE_ENV || 'test').trim().toLowerCase();
  // Production is intentionally hard-disabled in this first integration phase.
  if (configuredEnvironment !== 'test' && configuredEnvironment !== 'sandbox') {
    fail('Cashfree Live mode is disabled. AYUVDWAR checkout is currently Sandbox-only.');
  }

  const clientId = (process.env.CASHFREE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.CASHFREE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    fail('Cashfree Sandbox credentials are not configured on the backend.');
  }

  const returnUrl = (process.env.CASHFREE_RETURN_URL || '').trim();
  const notifyUrl = (process.env.CASHFREE_NOTIFY_URL || '').trim();
  if (requireCheckoutUrls && (!returnUrl || !/^https:\/\//i.test(returnUrl))) {
    fail('A verified HTTPS CASHFREE_RETURN_URL must be configured before checkout can start.');
  }
  if (requireCheckoutUrls && (!notifyUrl || !/^https:\/\//i.test(notifyUrl))) {
    fail('A verified HTTPS CASHFREE_NOTIFY_URL must be configured before checkout can start.');
  }

  return { clientId, clientSecret, returnUrl, notifyUrl };
}

async function cashfreeRequest(path: string, init: RequestInit = {}) {
  const credentials = getTestCredentials();
  let response: Response;
  try {
    response = await fetch(`${CASHFREE_TEST_BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'x-api-version': CASHFREE_API_VERSION,
        'x-client-id': credentials.clientId,
        'x-client-secret': credentials.clientSecret,
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    fail('Cashfree Sandbox could not be reached. No payment has been confirmed.');
  }

  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    // Do not forward Cashfree response bodies: they may contain identifiers or provider diagnostics.
    fail(`Cashfree Sandbox rejected the request (HTTP ${response.status}).`, 502);
  }
  if (!body || typeof body !== 'object') {
    fail('Cashfree Sandbox returned an invalid response.', 502);
  }
  return body;
}

export class CashfreePaymentService {
  async createPatientCheckoutOrder(
    actor: { userId: string; role: string },
    bookingId: string,
    idempotencyKey: string
  ) {
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
      fail('A valid payment idempotency key is required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) {
      fail('Marketplace booking not found.', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (booking.bookedByUserId !== actor.userId) {
      fail('Only the patient who owns this booking can start its checkout.', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const bookedByUser = await prisma.user.findUnique({
      where: { id: booking.bookedByUserId },
    });
    if (!bookedByUser) {
      fail('Booking patient account was not found.', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Canonical server-side key survives browser/app retries that generate a new request key.
    // Booking payment expiry is the boundary; a new booking gets a new provider identity.
    const checkoutIdempotencyKey = stableCashfreeBookingIdempotencyKey(booking.id);

    if (booking.bookingStatus !== 'PENDING_PAYMENT' || !['UNPAID', 'PAYMENT_FAILED'].includes(booking.paymentStatus)) {
      fail('This booking is not awaiting payment.', 409, ErrorCodes.CONFLICT);
    }
    if (booking.paymentExpiresAt.getTime() <= Date.now()) {
      fail('This booking payment window has expired. Please refresh the booking.', 409, ErrorCodes.CONFLICT);
    }
    if (!Number.isSafeInteger(booking.grossTotalAmountPaise) || booking.grossTotalAmountPaise <= 0) {
      fail('Booking amount is invalid. Checkout cannot continue.', 409, ErrorCodes.CONFLICT);
    }
    if (!/^\+?[1-9][0-9]{9,14}$/.test(bookedByUser.mobile)) {
      fail('A valid patient phone number is required for Cashfree checkout.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const existing = await prisma.cashfreePaymentOrder.findUnique({
      where: { idempotencyKey: checkoutIdempotencyKey },
    });
    if (existing) {
      if (
        existing.bookingId !== bookingId ||
        existing.amountPaise !== booking.grossTotalAmountPaise ||
        existing.environment !== 'test'
      ) {
        fail('Payment idempotency key is already associated with a different checkout.', 409, ErrorCodes.CONFLICT);
      }
      if (existing.status === 'PAID' || existing.status === 'REQUIRES_REVIEW') {
        fail('This Cashfree order has already been processed. Refresh the booking status.', 409, ErrorCodes.CONFLICT);
      }
      if (existing.expiresAt.getTime() <= Date.now()) {
        await prisma.cashfreePaymentOrder.update({
          where: { id: existing.id },
          data: { status: 'EXPIRED' },
        });
        fail('This Cashfree checkout session has expired. Start a new payment attempt.', 409, ErrorCodes.CONFLICT);
      }
      return this.toPatientCheckoutResponse(existing);
    }

    const expiredActiveOrders = await prisma.cashfreePaymentOrder.findMany({
      where: {
        bookingId,
        environment: 'test',
        status: { in: ['CREATED', 'PENDING'] },
        expiresAt: { lte: new Date() },
      },
      select: { id: true },
    });
    if (expiredActiveOrders.length > 0) {
      await prisma.cashfreePaymentOrder.updateMany({
        where: { id: { in: expiredActiveOrders.map((item) => item.id) } },
        data: { status: 'EXPIRED' },
      });
    }

    const activeOrder = await prisma.cashfreePaymentOrder.findFirst({
      where: {
        bookingId,
        environment: 'test',
        status: { in: ['CREATED', 'PENDING'] },
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (activeOrder) {
      return this.toPatientCheckoutResponse(activeOrder);
    }

    const { returnUrl, notifyUrl } = getTestCredentials(true);
    const cfOrderId = stableCashfreeOrderId(booking.id, checkoutIdempotencyKey);
    const amount = (booking.grossTotalAmountPaise / 100).toFixed(2);
    const orderPayload: Record<string, unknown> = {
      order_id: cfOrderId,
      order_amount: Number(amount),
      order_currency: 'INR',
      order_expiry_time: booking.paymentExpiresAt.toISOString(),
      customer_details: {
        customer_id: `AYV_${createHash('sha256').update(booking.bookedByUserId).digest('hex').slice(0, 24)}`,
        customer_phone: booking.bookedByUser.mobile.replace(/^\+/, ''),
        ...(bookedByUser.fullName
          ? { customer_name: booking.bookedByUser.fullName.slice(0, 100) }
          : {}),
      },
      order_meta: {
        notify_url: notifyUrl,
        return_url: returnUrl.includes('?')
          ? `${returnUrl}&order_id={order_id}`
          : `${returnUrl}?order_id={order_id}`,
      },
      // Do not disclose internal booking or patient identifiers to the payment provider.
      order_note: 'AYUVDWAR patient booking',
    };

    const providerOrder = await cashfreeRequest('/orders', {
      method: 'POST',
      headers: {
        'x-idempotency-key': stableCashfreeIdempotencyUuid(checkoutIdempotencyKey),
      },
      body: JSON.stringify(orderPayload),
    });

    const paymentSessionId = typeof providerOrder.payment_session_id === 'string'
      ? providerOrder.payment_session_id
      : '';
    const returnedOrderId = typeof providerOrder.order_id === 'string'
      ? providerOrder.order_id
      : '';
    if (!paymentSessionId || returnedOrderId !== cfOrderId) {
      fail('Cashfree did not return the expected checkout session. Payment was not confirmed.', 502);
    }

    const expiresAt = booking.paymentExpiresAt;
    let created;
    try {
      created = await runSerializableTransaction(async (tx) => {
        const latestBooking = await tx.marketplaceBooking.findUnique({
          where: { id: booking.id },
        });
        if (
          !latestBooking ||
          latestBooking.bookedByUserId !== actor.userId ||
          latestBooking.bookingStatus !== 'PENDING_PAYMENT' ||
          !['UNPAID', 'PAYMENT_FAILED'].includes(latestBooking.paymentStatus) ||
          latestBooking.grossTotalAmountPaise !== booking.grossTotalAmountPaise ||
          latestBooking.paymentExpiresAt.getTime() <= Date.now()
        ) {
          throw new AppError(
            'Booking state changed while Cashfree checkout was being created. Refresh before retrying.',
            409,
            ErrorCodes.CONFLICT
          );
        }
        return tx.cashfreePaymentOrder.create({
          data: {
            bookingId: booking.id,
            idempotencyKey: checkoutIdempotencyKey,
            environment: 'test',
            cfOrderId,
            paymentSessionId,
            amountPaise: booking.grossTotalAmountPaise,
            currency: 'INR',
            status: 'CREATED',
            expiresAt,
          },
        });
      });
    } catch (error) {
      const prismaCode = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
      if (prismaCode !== 'P2002') throw error;
      const concurrentOrder = await prisma.cashfreePaymentOrder.findUnique({
        where: { idempotencyKey: checkoutIdempotencyKey },
      });
      if (
        concurrentOrder &&
        concurrentOrder.bookingId === booking.id &&
        concurrentOrder.amountPaise === booking.grossTotalAmountPaise
      ) {
        return this.toPatientCheckoutResponse(concurrentOrder);
      }
      const activeConcurrentOrder = await prisma.cashfreePaymentOrder.findFirst({
        where: {
          bookingId: booking.id,
          environment: 'test',
          status: { in: ['CREATED', 'PENDING'] },
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (activeConcurrentOrder) {
        // The competing Cashfree order was never returned to the patient; only the
        // session attached to the single persisted active order is exposed.
        return this.toPatientCheckoutResponse(activeConcurrentOrder);
      }
      throw error;
    }

    return this.toPatientCheckoutResponse(created);
  }

  async processCashfreeWebhook(params: {
    rawBodyBuffer: Buffer;
    signatureHeader: string;
    timestampHeader: string;
    parsedPayload: unknown;
  }) {
    const { clientSecret } = getTestCredentials();
    if (!params.rawBodyBuffer?.length || !params.signatureHeader || !params.timestampHeader) {
      fail('Cashfree webhook signature headers or raw body are missing.', 401, ErrorCodes.UNAUTHORIZED);
    }

    if (!isCashfreeWebhookTimestampFresh(params.timestampHeader)) {
      fail('Cashfree webhook timestamp is outside the allowed replay window.', 401, ErrorCodes.UNAUTHORIZED);
    }

    if (!verifyCashfreeWebhookSignature(
      clientSecret,
      params.timestampHeader,
      params.rawBodyBuffer,
      params.signatureHeader
    )) {
      fail('Cashfree webhook signature verification failed.', 401, ErrorCodes.UNAUTHORIZED);
    }

    const payload = params.parsedPayload as {
      type?: unknown;
      data?: {
        order?: { order_id?: unknown; order_amount?: unknown; order_currency?: unknown };
        payment?: { cf_payment_id?: unknown; payment_status?: unknown; payment_amount?: unknown; payment_currency?: unknown };
      };
    };
    const orderId = typeof payload?.data?.order?.order_id === 'string'
      ? payload.data.order.order_id
      : '';
    const paymentId = payload?.data?.payment?.cf_payment_id === undefined
      ? ''
      : String(payload.data.payment.cf_payment_id);
    const paymentStatus = typeof payload?.data?.payment?.payment_status === 'string'
      ? payload.data.payment.payment_status.toUpperCase()
      : '';
    const eventType = typeof payload?.type === 'string' ? payload.type : 'UNKNOWN';
    if (!orderId || !paymentId) {
      fail('Cashfree webhook is missing the order or payment identifier.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const order = await prisma.cashfreePaymentOrder.findUnique({ where: { cfOrderId: orderId } });
    if (!order || order.environment !== 'test') {
      fail('Cashfree order was not found in the active Sandbox environment.', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (paymentStatus !== 'SUCCESS') {
      // Once a successful capture (or a conflict requiring review) has been
      // recorded, late FAILED/PENDING notifications must not downgrade it.
      if (order.status !== 'PAID' && order.status !== 'REQUIRES_REVIEW') {
        await prisma.cashfreePaymentOrder.update({
          where: { id: order.id },
          data: { cfPaymentStatus: paymentStatus || 'PENDING', lastVerifiedAt: new Date() },
        });
      }
      return { deduplicatedReplay: false, orderId, paymentStatus: 'PENDING' };
    }
    if (order.status === 'PAID' && order.cfPaymentId === paymentId) {
      return { deduplicatedReplay: true, orderId, paymentStatus: 'PAID_VERIFIED' };
    }
    // A signed notification is a trigger, not the source of truth. Confirm the order
    // and exact successful payment directly against Cashfree before crediting AYUVDWAR.
    const providerOrder = await cashfreeRequest(`/orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
    const providerPayments = await cashfreeRequest(
      `/orders/${encodeURIComponent(orderId)}/payments`,
      { method: 'GET' }
    );
    const paymentRows = Array.isArray(providerPayments)
      ? providerPayments
      : Array.isArray((providerPayments as any).payments)
        ? (providerPayments as any).payments
        : [];
    const verifiedPayment = paymentRows.find((row: any) =>
      String(row?.cf_payment_id ?? '') === paymentId &&
      String(row?.payment_status ?? '').toUpperCase() === 'SUCCESS'
    );
    if (
      String(providerOrder.order_status ?? '').toUpperCase() !== 'PAID' ||
      !verifiedPayment ||
      !isCashfreePaymentDetailsConsistent({
        expectedAmountPaise: order.amountPaise,
        providerOrderAmount: providerOrder.order_amount,
        providerOrderCurrency: providerOrder.order_currency,
        providerPaymentAmount: verifiedPayment.payment_amount,
        providerPaymentCurrency: verifiedPayment.payment_currency,
        webhookOrderAmount: payload.data?.order?.order_amount,
        webhookOrderCurrency: payload.data?.order?.order_currency,
        webhookPaymentAmount: payload.data?.payment?.payment_amount,
        webhookPaymentCurrency: payload.data?.payment?.payment_currency,
      })
    ) {
      fail('Cashfree payment could not be independently verified against the stored booking amount.', 409, ErrorCodes.CONFLICT);
    }

    const existingLedger = await prisma.paymentLedgerEntry.findUnique({
      where: { gatewayReference: `CASHFREE:${paymentId}` },
    });
    if (existingLedger) {
      return { deduplicatedReplay: true, orderId, paymentStatus: 'PAID_VERIFIED' };
    }

    const booking = await prisma.marketplaceBooking.findUnique({ where: { id: order.bookingId } });
    if (!booking || booking.grossTotalAmountPaise !== order.amountPaise) {
      fail('Cashfree payment does not match the current booking amount.', 409, ErrorCodes.CONFLICT);
    }

    const eventTimeMs = Number(params.timestampHeader);
    const parsedEventTimestamp = new Date(eventTimeMs);
    const eventTimestamp = Number.isFinite(eventTimeMs) && eventTimeMs > 0 && Number.isFinite(parsedEventTimestamp.getTime())
      ? parsedEventTimestamp
      : new Date();
    const payloadSha256 = createHash('sha256').update(params.rawBodyBuffer).digest('hex');

    const reconciliationStatus = await runSerializableTransaction(async (tx) => {
      const replay = await tx.paymentLedgerEntry.findUnique({
        where: { gatewayReference: `CASHFREE:${paymentId}` },
      });
      if (replay) return { status: 'PAID_VERIFIED', deduplicatedReplay: true };

      const lockedBooking = await tx.marketplaceBooking.findUnique({ where: { id: order.bookingId } });
      if (!lockedBooking || lockedBooking.grossTotalAmountPaise !== order.amountPaise) {
        throw new AppError('Booking changed while Cashfree payment was being reconciled.', 409, ErrorCodes.CONFLICT);
      }
      if (![MarketplacePaymentStatus.UNPAID, MarketplacePaymentStatus.PAYMENT_FAILED].includes(lockedBooking.paymentStatus)) {
        // A second, independently verified successful capture must be auditable,
        // but must never create a second collection credit or trigger an auto-refund.
        const existingReceipt = await tx.paymentWebhookEventReceipt.findUnique({
          where: {
            providerCode_providerEventId: {
              providerCode: 'CASHFREE',
              providerEventId: paymentId,
            },
          },
        });
        if (!existingReceipt) {
          const conflictReceipt = await tx.paymentWebhookEventReceipt.create({
            data: {
              providerCode: 'CASHFREE',
              providerEventId: paymentId,
              providerMerchantId: order.cfOrderId,
              eventType,
              bookingId: lockedBooking.id,
              paymentLedgerEntryId: null,
              rawTimestampHeader: params.timestampHeader,
              eventTimestamp,
              payloadSha256,
              signatureVerified: true,
            },
          });
          await auditService.record(
            {
              actorId: lockedBooking.bookedByUserId,
              action: AuditAction.MARKETPLACE_PAYMENT_VERIFIED,
              resourceType: 'PaymentWebhookEventReceipt',
              resourceId: conflictReceipt.id,
              details: {
                providerCode: 'CASHFREE',
                providerEventId: paymentId,
                bookingId: lockedBooking.id,
                amountPaise: order.amountPaise,
                reconciliationStatus: 'REQUIRES_REVIEW',
              },
            },
            tx
          );
        }
        await tx.cashfreePaymentOrder.update({
          where: { id: order.id },
          data: {
            // Preserve the first successful Cashfree capture as the order's
            // canonical paid state. If another payment channel paid the booking,
            // this Cashfree order remains flagged for manual review.
            status: order.status === 'PAID' ? 'PAID' : 'REQUIRES_REVIEW',
            cfPaymentStatus: `SUCCESS_CONFLICT_REQUIRES_REVIEW:${paymentId}`,
            lastVerifiedAt: new Date(),
          },
        });
        return { status: 'REQUIRES_REVIEW', deduplicatedReplay: Boolean(existingReceipt) };
      }

      const ledgerEntry = await tx.paymentLedgerEntry.create({
        data: {
          bookingId: lockedBooking.id,
          idempotencyKey: `cashfree-payment:${paymentId}`,
          entryType: PaymentLedgerEntryType.COLLECTION_CREDIT,
          amountPaise: order.amountPaise,
          channelType: PaymentChannelType.GATEWAY_WEBHOOK,
          externalReferenceUtr: null,
          gatewayReference: `CASHFREE:${paymentId}`,
          gatewayEventId: `CASHFREE:${paymentId}`,
          gatewaySignatureVerified: true,
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          submittedByUserId: lockedBooking.bookedByUserId,
          verifiedAt: new Date(),
        },
      });

      const receipt = await tx.paymentWebhookEventReceipt.create({
        data: {
          providerCode: 'CASHFREE',
          providerEventId: paymentId,
          providerMerchantId: order.cfOrderId,
          eventType,
          bookingId: lockedBooking.id,
          paymentLedgerEntryId: ledgerEntry.id,
          rawTimestampHeader: params.timestampHeader,
          eventTimestamp,
          payloadSha256,
          signatureVerified: true,
        },
      });

      await auditService.record(
        {
          actorId: lockedBooking.bookedByUserId,
          action: AuditAction.MARKETPLACE_PAYMENT_VERIFIED,
          resourceType: 'PaymentWebhookEventReceipt',
          resourceId: receipt.id,
          details: {
            providerCode: 'CASHFREE',
            providerEventId: paymentId,
            bookingId: lockedBooking.id,
            amountPaise: order.amountPaise,
            reconciliationStatus: SLOT_RELEASE_TERMINAL_STATUSES.has(lockedBooking.bookingStatus as any)
              ? 'REFUND_PENDING'
              : 'PAID_VERIFIED',
          },
        },
        tx
      );

      await tx.cashfreePaymentOrder.update({
        where: { id: order.id },
        data: {
          status: 'PAID',
          cfPaymentId: paymentId,
          cfPaymentStatus: paymentStatus || 'SUCCESS',
          lastVerifiedAt: new Date(),
        },
      });

      if (SLOT_RELEASE_TERMINAL_STATUSES.has(lockedBooking.bookingStatus as any)) {
        await tx.marketplaceBooking.update({
          where: { id: lockedBooking.id },
          data: {
            paymentStatus: MarketplacePaymentStatus.REFUND_PENDING,
            refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
          },
        });
        await tx.refundRequest.create({
          data: {
            bookingId: lockedBooking.id,
            idempotencyKey: `cashfree-late-payment-refund:${paymentId}`,
            requestedByUserId: lockedBooking.bookedByUserId,
            allocationMode: RefundAllocationMode.PROPORTIONAL,
            requestedAmountPaise: order.amountPaise,
            reason: 'Cashfree payment was verified after the booking entered a terminal state; manual refund review is required.',
            refundStatus: MarketplaceRefundStatus.REFUND_REQUESTED,
          },
        });
        return { status: 'REFUND_PENDING', deduplicatedReplay: false };
      }

      await tx.marketplaceBooking.update({
        where: { id: lockedBooking.id },
        data: {
          bookingStatus: MarketplaceBookingStatus.CONFIRMED,
          paymentStatus: MarketplacePaymentStatus.PAID_VERIFIED,
          settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
        },
      });

      const settlementExists = await tx.partnerSettlementLedger.findUnique({
        where: { bookingId: lockedBooking.id },
      });
      if (!settlementExists) {
        await tx.partnerSettlementLedger.create({
          data: {
            bookingId: lockedBooking.id,
            partnerProfileId: lockedBooking.partnerProfileId,
            grossBookingAmountPaise: lockedBooking.grossTotalAmountPaise,
            platformCommissionPaise: lockedBooking.platformCommissionPaise,
            initialPartnerPayablePaise: lockedBooking.partnerNetPayablePaise,
            refundDeductionPaise: 0,
            finalPartnerPayablePaise: lockedBooking.partnerNetPayablePaise,
            settlementStatus: MarketplaceSettlementStatus.HELD_IN_ESCROW,
          },
        });
      }
      return { status: 'PAID_VERIFIED', deduplicatedReplay: false };
    });

    return {
      deduplicatedReplay: reconciliationStatus?.deduplicatedReplay ?? false,
      orderId,
      paymentStatus: reconciliationStatus?.status ?? 'PAID_VERIFIED',
    };
  }

  private toPatientCheckoutResponse(order: {
    cfOrderId: string;
    paymentSessionId: string;
    amountPaise: number;
    currency: string;
    status: string;
    expiresAt: Date;
    environment: string;
  }) {
    return {
      provider: 'CASHFREE',
      environment: order.environment,
      orderId: order.cfOrderId,
      paymentSessionId: order.paymentSessionId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      status: order.status,
      expiresAt: order.expiresAt,
    };
  }
}

export const cashfreePaymentService = new CashfreePaymentService();
