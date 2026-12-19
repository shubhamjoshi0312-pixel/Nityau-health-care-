import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HomeCareGenderPreference,
  HomeCareServiceType,
  HomeCareShiftType,
  StaffAvailabilityStatus,
} from '@prisma/client';
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { StaffAvailabilityService } from '../src/modules/staff-availability/staff-availability.service.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

const SERVICE_DATE = '2035-06-15';

describe('Home care verified nurse eligibility', () => {
  beforeEach(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
  });

  async function seedCandidate(input: {
    id: string;
    gender?: 'MALE' | 'FEMALE';
    verificationStatus?: 'VERIFIED' | 'PENDING_REVIEW' | 'SUSPENDED';
    governmentIdStatus?: 'VERIFIED' | 'PENDING' | 'REJECTED';
    policeVerificationStatus?: 'VERIFIED' | 'PENDING' | 'REJECTED';
    qualification?: 'ANM' | 'GNM' | 'BSC_NURSING' | 'OTHER';
    registrationExpiryDate?: Date | null;
    active?: boolean;
  }) {
    const id = input.id;
    testPrismaAdapter.seedTestUser({
      id,
      mobile: `9${id.padEnd(9, '0').slice(0, 9)}`,
      role: 'STAFF_NURSE',
      isActive: input.active ?? true,
    });
    await prisma.nursingStaffProfile.create({
      data: {
        id: `profile-${id}`,
        userId: id,
        gender: input.gender ?? 'FEMALE',
        qualification: input.qualification ?? 'GNM',
        qualificationOther: null,
        registrationAuthority: 'Rajasthan Nursing Council',
        registrationNumberHash: `hash-${id}`,
        registrationNumberMasked: '******1234',
        registrationExpiryDate:
          input.registrationExpiryDate === undefined
            ? new Date('2036-01-01T00:00:00.000Z')
            : input.registrationExpiryDate,
        governmentIdStatus: input.governmentIdStatus ?? 'VERIFIED',
        governmentIdReference: 'private-ref',
        policeVerificationStatus: input.policeVerificationStatus ?? 'VERIFIED',
        policeVerificationReference: 'private-police-ref',
        verificationStatus: input.verificationStatus ?? 'VERIFIED',
        reviewedByAdminUserId: null,
        reviewedAt: new Date(),
        rejectionReason: null,
      },
    });
    const startDateTime = new Date('2035-06-15T02:30:00.000Z');
    const endDateTime = new Date('2035-06-15T08:30:00.000Z');
    await prisma.staffAvailability.create({
      data: {
        id: `availability-${id}`,
        staffUserId: id,
        professionalId: `NURSE-${id}`,
        serviceType: HomeCareServiceType.STAFF_NURSE,
        shiftType: HomeCareShiftType.MORNING,
        serviceDate: SERVICE_DATE,
        startDateTime,
        endDateTime,
        status: StaffAvailabilityStatus.AVAILABLE,
        cancellationReason: null,
        cancelledAt: null,
      },
    });
  }

  it('returns only verified, active, currently registered nurses', async () => {
    await seedCandidate({ id: 'eligible' });
    await seedCandidate({ id: 'pending', verificationStatus: 'PENDING_REVIEW' });
    await seedCandidate({ id: 'no-id', governmentIdStatus: 'PENDING' });
    await seedCandidate({ id: 'no-police', policeVerificationStatus: 'PENDING' });
    await seedCandidate({ id: 'expired', registrationExpiryDate: new Date('2020-01-01T00:00:00.000Z') });
    await seedCandidate({ id: 'no-expiry', registrationExpiryDate: null });
    await seedCandidate({ id: 'unqualified', qualification: 'OTHER' });
    await seedCandidate({ id: 'inactive', active: false });

    const result = await StaffAvailabilityService.findEligible(
      HomeCareServiceType.STAFF_NURSE,
      HomeCareShiftType.MORNING,
      SERVICE_DATE,
      HomeCareGenderPreference.ANY
    );

    assert.deepEqual(result.map((candidate) => candidate.userId), ['eligible']);
  });

  it('enforces patient gender preference during candidate matching', async () => {
    await seedCandidate({ id: 'female', gender: 'FEMALE' });
    await seedCandidate({ id: 'male', gender: 'MALE' });

    const result = await StaffAvailabilityService.findEligible(
      HomeCareServiceType.STAFF_NURSE,
      HomeCareShiftType.MORNING,
      SERVICE_DATE,
      HomeCareGenderPreference.FEMALE
    );

    assert.deepEqual(result.map((candidate) => candidate.userId), ['female']);
  });

  it('does not leak nursing profiles between test resets', async () => {
    await seedCandidate({ id: 'first' });
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);

    const profiles = await prisma.nursingStaffProfile.findMany();
    assert.equal(profiles.length, 0);
  });
});
