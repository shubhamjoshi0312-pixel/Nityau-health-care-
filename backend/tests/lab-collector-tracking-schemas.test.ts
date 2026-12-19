import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignLabCollectorSchema,
  collectorAssignmentDecisionSchema,
  collectorAssignmentStatusSchema,
  collectorPickupOtpVerificationSchema,
  collectorLiveAvailabilitySchema,
  collectorSpecimenScanSchema,
  collectorLocationConsentSchema,
  collectorLocationUpdateSchema,
  patientCollectorLocationConsentSchema,
  patientPickupLocationUpdateSchema,
} from '../src/modules/medical-records/medical-records.schemas.js';

describe('Lab collector tracking request validation', () => {
  it('accepts only valid latitude and longitude with explicit collector consent', () => {
    assert.equal(collectorLocationUpdateSchema.safeParse({
      latitude: 26.012345,
      longitude: 76.123456,
      accuracyM: 25,
      consentConfirmed: true,
    }).success, true);
    assert.equal(collectorLocationUpdateSchema.safeParse({
      latitude: 91,
      longitude: 76,
      consentConfirmed: true,
    }).success, false);
    assert.equal(collectorLocationUpdateSchema.safeParse({
      latitude: 26,
      longitude: 76,
      consentConfirmed: false,
    }).success, false);
  });

  it('accepts patient consent grant and revocation without accepting non-boolean values', () => {
    assert.equal(patientCollectorLocationConsentSchema.safeParse({ granted: true }).success, true);
    assert.equal(patientCollectorLocationConsentSchema.safeParse({ granted: false }).success, true);
    assert.equal(patientCollectorLocationConsentSchema.safeParse({ granted: 'yes' }).success, false);
  });

  it('validates patient pickup coordinates and requires explicit consent', () => {
    assert.equal(patientPickupLocationUpdateSchema.safeParse({
      latitude: 26.012345,
      longitude: 76.123456,
      accuracyM: 30,
      consentConfirmed: true,
    }).success, true);
    assert.equal(patientPickupLocationUpdateSchema.safeParse({
      latitude: 26.012345,
      longitude: 76.123456,
      consentConfirmed: false,
    }).success, false);
    assert.equal(patientPickupLocationUpdateSchema.safeParse({
      latitude: 26.012345,
      longitude: 181,
      consentConfirmed: true,
    }).success, false);
  });

  it('accepts collector consent grant and revocation', () => {
    assert.equal(collectorLocationConsentSchema.safeParse({ granted: true }).success, true);
    assert.equal(collectorLocationConsentSchema.safeParse({ granted: false }).success, true);
  });

  it('validates collector assignment decisions and only supported progress states', () => {
    assert.equal(collectorAssignmentDecisionSchema.safeParse({ accept: true }).success, true);
    assert.equal(collectorAssignmentDecisionSchema.safeParse({ accept: 'true' }).success, false);
    assert.equal(collectorAssignmentStatusSchema.safeParse({ status: 'EN_ROUTE' }).success, true);
    assert.equal(collectorAssignmentStatusSchema.safeParse({ status: 'ARRIVED' }).success, true);
    assert.equal(collectorAssignmentStatusSchema.safeParse({ status: 'SAMPLE_COLLECTED' }).success, false);
    assert.equal(collectorAssignmentStatusSchema.safeParse({ status: 'COMPLETED' }).success, false);
  });

  it('validates online, busy and offline live availability with Indian PIN coverage', () => {
    assert.equal(collectorLiveAvailabilitySchema.safeParse({
      status: 'ONLINE', servicePinCodes: ['321611'], serviceRadiusKm: 10, etaMinutes: 25,
    }).success, true);
    assert.equal(collectorLiveAvailabilitySchema.safeParse({
      status: 'BUSY', servicePinCodes: ['321611'], serviceRadiusKm: 10, etaMinutes: 15,
    }).success, true);
    assert.equal(collectorLiveAvailabilitySchema.safeParse({
      status: 'OFFLINE', servicePinCodes: ['321611'], serviceRadiusKm: 10,
    }).success, true);
    assert.equal(collectorLiveAvailabilitySchema.safeParse({
      status: 'ONLINE', servicePinCodes: ['32161'], etaMinutes: 25,
    }).success, false);
    assert.equal(collectorLiveAvailabilitySchema.safeParse({
      status: 'ONLINE', servicePinCodes: ['321611'],
    }).success, false);
  });

  it('validates unique vial barcode input and specimen type', () => {
    assert.equal(collectorSpecimenScanSchema.safeParse({
      barcode: 'AYU-10245-01',
      specimenType: 'EDTA',
    }).success, true);
    assert.equal(collectorSpecimenScanSchema.safeParse({
      barcode: 'short',
      specimenType: 'EDTA',
    }).success, false);
    assert.equal(collectorSpecimenScanSchema.safeParse({
      barcode: 'AYU-10245-02',
      specimenType: 'INVALID',
    }).success, false);
  });

  it('requires an exact four-digit in-app pickup code', () => {
    assert.equal(collectorPickupOtpVerificationSchema.safeParse({ otp: '4827' }).success, true);
    assert.equal(collectorPickupOtpVerificationSchema.safeParse({ otp: '827' }).success, false);
    assert.equal(collectorPickupOtpVerificationSchema.safeParse({ otp: '48270' }).success, false);
    assert.equal(collectorPickupOtpVerificationSchema.safeParse({ otp: '48A7' }).success, false);
  });

  it('requires a UUID when assigning a lab collector membership', () => {
    assert.equal(assignLabCollectorSchema.safeParse({ staffMembershipId: 'not-a-uuid' }).success, false);
    assert.equal(assignLabCollectorSchema.safeParse({ staffMembershipId: '123e4567-e89b-42d3-a456-426614174000' }).success, true);
  });
});
