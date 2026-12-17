import assert from 'node:assert/strict';
import test from 'node:test';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

test('lab collector membership is unique per lab and collector', async () => {
  testPrismaAdapter.reset();
  const input = {
    labPartnerProfileId: 'lab-profile-1',
    collectorUserId: 'collector-user-1',
    status: 'PENDING_VERIFICATION',
    qualificationSummary: 'DMLT',
  };

  await testPrismaAdapter.labCollectorMembership.create({ data: input });
  await assert.rejects(
    testPrismaAdapter.labCollectorMembership.create({ data: input }),
    (error: any) => error?.code === 'P2002'
  );
});

test('only one offered or accepted collector assignment can exist per booking', async () => {
  testPrismaAdapter.reset();
  const first = await testPrismaAdapter.labSampleCollectionAssignment.create({
    data: {
      marketplaceBookingId: 'booking-1',
      labPartnerProfileId: 'lab-profile-1',
      membershipId: 'membership-1',
      assignedByUserId: 'lab-owner-1',
      status: 'OFFERED',
    },
  });

  await assert.rejects(
    testPrismaAdapter.labSampleCollectionAssignment.create({
      data: {
        marketplaceBookingId: 'booking-1',
        labPartnerProfileId: 'lab-profile-1',
        membershipId: 'membership-2',
        assignedByUserId: 'lab-owner-1',
        status: 'ACCEPTED',
      },
    }),
    (error: any) => error?.code === 'P2002'
  );

  await testPrismaAdapter.labSampleCollectionAssignment.update({
    where: { id: first.id },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
  const replacement = await testPrismaAdapter.labSampleCollectionAssignment.create({
    data: {
      marketplaceBookingId: 'booking-1',
      labPartnerProfileId: 'lab-profile-1',
      membershipId: 'membership-2',
      assignedByUserId: 'lab-owner-1',
      status: 'OFFERED',
    },
  });
  assert.equal(replacement.status, 'OFFERED');
});

test('collection proof persistence stores an OTP HMAC and consent evidence fields', async () => {
  testPrismaAdapter.reset();
  const proof = await testPrismaAdapter.labSampleCollectionProof.create({
    data: {
      assignmentId: 'assignment-1',
      otpHmac: 'keyed-hmac-not-plaintext',
      expiresAt: new Date(Date.now() + 5 * 60_000),
      consentGranted: true,
      consentPurpose: 'HOME_SAMPLE_COLLECTION',
      consentVersion: '1.0',
      consentGrantedAt: new Date(),
      patientConfirmedByUserId: 'patient-user-1',
      confirmationMethod: 'PATIENT_OTP',
    },
  });

  assert.equal(proof.otpHmac, 'keyed-hmac-not-plaintext');
  assert.equal(proof.consentGranted, true);
  assert.equal('otp' in proof, false);
  assert.equal('plaintextOtp' in proof, false);
});
