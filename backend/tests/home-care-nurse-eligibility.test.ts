import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  HomeCareBookingStatus,
  HomeCareServiceType,
  HomeCareShiftType,
  StaffAvailabilityStatus,
} from '@prisma/client';
import type { HomeCareGenderPreference as HomeCareGenderPreferenceValue } from '@prisma/client';

const HomeCareGenderPreference = { ANY: 'ANY', FEMALE: 'FEMALE', MALE: 'MALE' } as const;
import { injectTestDatabaseAdapter, prisma } from '../src/database/prisma.js';
import { StaffAvailabilityService } from '../src/modules/staff-availability/staff-availability.service.js';
import { HomeCareAssignmentService } from '../src/modules/home-care-assignment/home-care-assignment.service.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';
import { parseNursingRegistrationExpiryDate } from '../src/modules/admin/admin.service.js';

const SERVICE_DATE = '2035-06-15';

describe('Home care verified nurse eligibility', () => {
  it('parses date-only registration expiry through the end of the IST calendar day', () => {
    const middayIst = new Date('2036-01-01T12:00:00+05:30');
    const expiry = parseNursingRegistrationExpiryDate('2036-01-01', middayIst);
    assert.equal(expiry.toISOString(), '2036-01-01T18:29:59.999Z');
    assert.throws(
      () => parseNursingRegistrationExpiryDate('2036-02-30', middayIst),
      /Invalid nursing registration expiry date/
    );
    assert.throws(
      () => parseNursingRegistrationExpiryDate(
        '2035-06-14',
        new Date('2035-06-15T00:00:00+05:30')
      ),
      /current and not expired/
    );
  });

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
    role?: string;
  }) {
    const id = input.id;
    testPrismaAdapter.seedTestUser({
      id,
      mobile: `9${id.padEnd(9, '0').slice(0, 9)}`,
      role: input.role ?? 'STAFF_NURSE',
      isActive: input.active ?? true,
    });
    testPrismaAdapter.seedNursingStaffProfile({
      id: `profile-${id}`,
      userId: id,
      gender: input.gender ?? 'FEMALE',
      qualification: input.qualification ?? 'GNM',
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

  async function seedBooking(input: {
    shiftType?: HomeCareShiftType;
    serviceType?: HomeCareServiceType;
    genderPreference?: HomeCareGenderPreferenceValue;
    familyMemberPresentAtNight?: boolean | null;
    familyPresenceConfirmedAt?: Date | null;
  } = {}) {
    return prisma.homeCareBooking.create({
      data: {
        id: 'booking-test',
        bookingReference: 'HC-TEST-001',
        patientUserId: 'patient-test',
        serviceType: input.serviceType ?? HomeCareServiceType.STAFF_NURSE,
        shiftType: input.shiftType ?? HomeCareShiftType.MORNING,
        serviceDate: SERVICE_DATE,
        startDateTime: new Date('2035-06-15T02:30:00.000Z'),
        endDateTime: new Date('2035-06-15T08:30:00.000Z'),
        addressLine: 'Test address',
        city: 'Todabhim',
        state: 'Rajasthan',
        pincode: '321611',
        status: HomeCareBookingStatus.PENDING_ASSIGNMENT,
        genderPreference: input.genderPreference ?? HomeCareGenderPreference.FEMALE,
        familyMemberPresentAtNight: input.familyMemberPresentAtNight ?? null,
        familyPresenceConfirmedAt: input.familyPresenceConfirmedAt ?? null,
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
    await seedCandidate({ id: 'wrong-role', role: 'GDA' });

    const result = await StaffAvailabilityService.findEligible(
      HomeCareServiceType.STAFF_NURSE,
      HomeCareShiftType.MORNING,
      SERVICE_DATE,
      HomeCareGenderPreference.ANY
    );

    assert.deepEqual(result.map((candidate) => candidate.userId), ['eligible']);
  });

  it('keeps GDA and physiotherapy out of the nursing credential matcher', async () => {
    await seedCandidate({ id: 'gda', role: 'GDA' });

    const result = await StaffAvailabilityService.findEligible(
      HomeCareServiceType.GDA,
      HomeCareShiftType.MORNING,
      SERVICE_DATE,
      HomeCareGenderPreference.ANY
    );

    assert.deepEqual(result, []);
  });

  it('requires a separate verification profile before assigning non-nursing services', async () => {
    await seedBooking({ serviceType: HomeCareServiceType.GDA });
    const service = new HomeCareAssignmentService();

    await assert.rejects(
      service.createAssignment(
        {
          bookingId: 'booking-test',
          staffUserId: 'gda-unverified',
          availabilityId: 'missing-availability',
        },
        'admin-test'
      ),
      /requires its own verified staff credential profile/
    );
  });

  it('does not treat another partner role as a nurse candidate', async () => {
    await seedCandidate({ id: 'gda-role', role: 'GDA' });

    const result = await StaffAvailabilityService.findEligible(
      HomeCareServiceType.STAFF_NURSE,
      HomeCareShiftType.MORNING,
      SERVICE_DATE,
      HomeCareGenderPreference.ANY
    );

    assert.deepEqual(result, []);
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

  it('blocks assignment when nursing approval is pending', async () => {
    await seedCandidate({ id: 'pending-assignment', verificationStatus: 'PENDING_REVIEW' });
    await seedBooking();
    const service = new HomeCareAssignmentService();

    await assert.rejects(
      service.createAssignment(
        {
          bookingId: 'booking-test',
          staffUserId: 'pending-assignment',
          availabilityId: 'availability-pending-assignment',
        },
        'admin-test'
      ),
      /Only nurses with approved credentials/
    );
  });

  it('rechecks gender preference at assignment time', async () => {
    await seedCandidate({ id: 'male-assignment', gender: 'MALE' });
    await seedBooking({ genderPreference: HomeCareGenderPreference.FEMALE });
    const service = new HomeCareAssignmentService();

    await assert.rejects(
      service.createAssignment(
        {
          bookingId: 'booking-test',
          staffUserId: 'male-assignment',
          availabilityId: 'availability-male-assignment',
        },
        'admin-test'
      ),
      /does not match the patient gender preference/
    );
  });

  it('blocks night assignment without confirmed family presence', async () => {
    await seedCandidate({ id: 'night-assignment' });
    await seedBooking({ shiftType: HomeCareShiftType.NIGHT });
    const service = new HomeCareAssignmentService();

    await assert.rejects(
      service.createAssignment(
        {
          bookingId: 'booking-test',
          staffUserId: 'night-assignment',
          availabilityId: 'availability-night-assignment',
        },
        'admin-test'
      ),
      /requires confirmed adult family presence/
    );
  });

  it('does not leak nursing profiles between test resets', async () => {
    await seedCandidate({ id: 'first' });
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);

    const profiles = await prisma.nursingStaffProfile.findMany();
    assert.equal(profiles.length, 0);
  });
});
