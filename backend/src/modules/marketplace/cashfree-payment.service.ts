import { createHash } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { prisma } from '../../database/prisma.js';

const CASHFREE_TEST_BASE_URL = 'https://sandbox.cashfree.com/pg';
const CASHFREE_API_VERSION = '2025-01-01';

function fail(message: string, statusCode = 503, code = ErrorCodes.SERVICE_UNAVAILABLE): never {
  throw new AppError(message, statusCode, code);
}

function stableCashfreeOrderId(bookingId: string, idempotencyKey: string): string {
  const digest = createHash('sha256')
    .update(`AYUVDWAR:CASHFREE:TEST:${bookingId}:${idempotencyKey}`)
    .digest('hex')
    .slice(0, 32)
    .toUpperCase();
  return `AYV_${digest}`;
}

function getTestCredentials() {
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
  if (!returnUrl || !/^https:\/\//i.test(returnUrl)) {
    fail('A verified HTTPS CASHFREE_RETURN_URL must be configured before checkout can start.');
  }

  return { clientId, clientSecret, returnUrl };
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
      include: { bookedByUser: { select: { id: true, mobile: true, fullName: true } } },
    });
    if (!booking) {
      fail('Marketplace booking not found.', 404, ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (booking.bookedByUserId !== actor.userId) {
      fail('Only the patient who owns this booking can start its checkout.', 403, ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }

    const existing = await prisma.cashfreePaymentOrder.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      if (
        existing.bookingId !== bookingId ||
        existing.amountPaise !== booking.grossTotalAmountPaise ||
        existing.environment !== 'test'
      ) {
        fail('Payment idempotency key is already associated with a different checkout.', 409, ErrorCodes.CONFLICT);
      }
      return this.toPatientCheckoutResponse(existing);
    }

    if (booking.bookingStatus !== 'PENDING_PAYMENT' || booking.paymentStatus !== 'UNPAID') {
      fail('This booking is not awaiting payment.', 409, ErrorCodes.CONFLICT);
    }
    if (booking.paymentExpiresAt.getTime() <= Date.now()) {
      fail('This booking payment window has expired. Please refresh the booking.', 409, ErrorCodes.CONFLICT);
    }
    if (!Number.isSafeInteger(booking.grossTotalAmountPaise) || booking.grossTotalAmountPaise <= 0) {
      fail('Booking amount is invalid. Checkout cannot continue.', 409, ErrorCodes.CONFLICT);
    }
    if (!/^\\+?[1-9][0-9]{9,14}$/.test(booking.bookedByUser.mobile)) {
      fail('A valid patient phone number is required for Cashfree checkout.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const { returnUrl } = getTestCredentials();
    const cfOrderId = stableCashfreeOrderId(booking.id, idempotencyKey);
    const amount = (booking.grossTotalAmountPaise / 100).toFixed(2);
    const orderPayload: Record<string, unknown> = {
      order_id: cfOrderId,
      order_amount: Number(amount),
      order_currency: 'INR',
      customer_details: {
        customer_id: `AYV_${createHash('sha256').update(booking.bookedByUserId).digest('hex').slice(0, 24)}`,
        customer_phone: booking.bookedByUser.mobile.replace(/^\+/, ''),
        ...(booking.bookedByUser.fullName
          ? { customer_name: booking.bookedByUser.fullName.slice(0, 100) }
          : {}),
      },
      order_meta: {
        return_url: returnUrl.includes('?')
          ? `${returnUrl}&order_id={order_id}`
          : `${returnUrl}?order_id={order_id}`,
      },
      order_note: `AYUVDWAR booking ${booking.id.slice(0, 12)}`,
      order_tags: { booking_id: booking.id },
    };

    const providerOrder = await cashfreeRequest('/orders', {
      method: 'POST',
      headers: {
        'x-idempotency-key': createHash('sha256').update(idempotencyKey).digest('hex'),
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
    const created = await prisma.cashfreePaymentOrder.create({
      data: {
        bookingId: booking.id,
        idempotencyKey,
        environment: 'test',
        cfOrderId,
        paymentSessionId,
        amountPaise: booking.grossTotalAmountPaise,
        currency: 'INR',
        status: 'CREATED',
        expiresAt,
      },
    });

    return this.toPatientCheckoutResponse(created);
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
