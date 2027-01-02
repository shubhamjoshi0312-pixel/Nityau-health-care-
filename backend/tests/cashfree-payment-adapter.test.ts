import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

const validOrder = (bookingId: string, overrides: Record<string, unknown> = {}) => ({
  id: `cashfree-${bookingId}`,
  bookingId,
  idempotencyKey: `cashfree-idem-${bookingId}`,
  environment: 'test',
  cfOrderId: `cf-${bookingId}`,
  paymentSessionId: `session-${bookingId}`,
  amountPaise: 12550,
  currency: 'INR',
  status: 'CREATED',
  expiresAt: new Date(Date.now() + 60_000),
  ...overrides,
});

const validBooking = (id: string) => ({
  id,
  // MarketplaceBooking.idempotencyKey is required and unique in the Prisma schema.
  idempotencyKey: `booking-idem-${id}`,
  // Keep the booking's service + home-visit and commission + partner totals conserved,
  // as required by the same CHECK constraint enforced by PostgreSQL.
  quotedBasePricePaise: 12550,
  quotedHomeVisitFeePaise: 0,
  grossTotalAmountPaise: 12550,
  platformCommissionPaise: 0,
  partnerNetPayablePaise: 12550,
});

const hasPrismaCode = (code: string) => (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === code);

describe('Cashfree in-memory Prisma adapter constraints', () => {
  it('enforces booking FK and CHECK constraints even when the table is empty', async () => {
    const db = new InMemoryPrismaAdapter();

    await assert.rejects(
      db.cashfreePaymentOrder.create({ data: validOrder('missing-booking') }),
      hasPrismaCode('P2003')
    );

    await db.marketplaceBooking.create({ data: validBooking('booking-checks') });
    for (const overrides of [
      { amountPaise: 0 },
      { amountPaise: Number.MAX_SAFE_INTEGER + 1 },
      { currency: 'USD' },
      { environment: 'live' },
      { status: 'UNKNOWN' },
    ]) {
      await assert.rejects(
        db.cashfreePaymentOrder.create({ data: validOrder('booking-checks', overrides) }),
        hasPrismaCode('P2004')
      );
    }
    assert.equal(await db.cashfreePaymentOrder.count(), 0);
  });

  it('enforces the one-active-checkout-per-booking partial unique index', async () => {
    const db = new InMemoryPrismaAdapter();
    await db.marketplaceBooking.create({ data: validBooking('booking-active') });
    await db.cashfreePaymentOrder.create({ data: validOrder('booking-active') });

    await assert.rejects(
      db.cashfreePaymentOrder.create({
        data: validOrder('booking-active', {
          id: 'cashfree-second',
          idempotencyKey: 'idem-second',
          cfOrderId: 'cf-second',
          paymentSessionId: 'session-second',
        }),
      }),
      hasPrismaCode('P2002')
    );

    await db.cashfreePaymentOrder.update({
      where: { id: 'cashfree-booking-active' },
      data: { status: 'EXPIRED' },
    });
    await db.cashfreePaymentOrder.create({
      data: validOrder('booking-active', {
        id: 'cashfree-replacement',
        idempotencyKey: 'idem-replacement',
        cfOrderId: 'cf-replacement',
        paymentSessionId: 'session-replacement',
      }),
    });
    assert.equal(await db.cashfreePaymentOrder.count(), 2);
  });

  it('preflights deleteMany restrictions so a failed bulk delete is atomic', async () => {
    const db = new InMemoryPrismaAdapter();
    await db.marketplaceBooking.create({ data: validBooking('booking-unreferenced') });
    await db.marketplaceBooking.create({ data: validBooking('booking-referenced') });
    await db.cashfreePaymentOrder.create({ data: validOrder('booking-referenced') });

    await assert.rejects(
      db.marketplaceBooking.deleteMany({
        where: { id: { in: ['booking-unreferenced', 'booking-referenced'] } },
      }),
      hasPrismaCode('P2003')
    );

    assert.ok(await db.marketplaceBooking.findUnique({ where: { id: 'booking-unreferenced' } }));
    assert.ok(await db.marketplaceBooking.findUnique({ where: { id: 'booking-referenced' } }));
    assert.equal(await db.marketplaceBooking.count(), 2);
  });
});
