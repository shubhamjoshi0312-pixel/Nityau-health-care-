import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createMarketplaceBookingSchema } from '../src/modules/marketplace/marketplace.schemas.js';

const base = {
  idempotencyKey: 'hybrid-booking-001',
  partnerProfileId: '11111111-1111-4111-8111-111111111111',
  serviceCatalogId: '22222222-2222-4222-8222-222222222222',
  patientAddress: 'Village Todabhim, Rajasthan',
};

describe('Hybrid live collection booking request validation', () => {
  it('accepts an instant home collection without a patient-facing hourly slot', () => {
    const parsed = createMarketplaceBookingSchema.safeParse({
      ...base,
      bookingMode: 'INSTANT',
      servicePinCode: '321611',
    });
    assert.equal(parsed.success, true);
  });

  it('accepts a scheduled booking using one of the three broad periods', () => {
    const parsed = createMarketplaceBookingSchema.safeParse({
      ...base,
      bookingMode: 'SCHEDULED',
      schedulePeriod: 'MORNING',
      scheduledDate: '2026-12-20',
      servicePinCode: '321611',
    });
    assert.equal(parsed.success, true);
  });

  it('keeps backward compatibility for existing slot-based bookings', () => {
    const parsed = createMarketplaceBookingSchema.safeParse({
      ...base,
      availabilitySlotId: '33333333-3333-4333-8333-333333333333',
    });
    assert.equal(parsed.success, true);
  });

  it('rejects instant bookings without a valid six-digit service PIN code', () => {
    assert.equal(createMarketplaceBookingSchema.safeParse({
      ...base,
      bookingMode: 'INSTANT',
    }).success, false);
    assert.equal(createMarketplaceBookingSchema.safeParse({
      ...base,
      bookingMode: 'INSTANT',
      servicePinCode: '32161',
    }).success, false);
  });

  it('rejects scheduled bookings without both a period and date', () => {
    assert.equal(createMarketplaceBookingSchema.safeParse({
      ...base,
      bookingMode: 'SCHEDULED',
    }).success, false);
    assert.equal(createMarketplaceBookingSchema.safeParse({
      ...base,
      bookingMode: 'SCHEDULED',
      schedulePeriod: 'EVENING',
    }).success, false);
  });
});
