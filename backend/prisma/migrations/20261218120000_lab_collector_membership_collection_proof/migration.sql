-- Additive foundation for lab-scoped collector authorization and patient collection proof.
-- Existing bookings, sample tracking rows, and patient data are not modified.
CREATE TYPE "LabCollectorMembershipStatus" AS ENUM (
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'REVOKED'
);

CREATE TYPE "LabCollectionAssignmentStatus" AS ENUM (
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED'
);

CREATE TABLE "LabCollectorMembership" (
  "id" TEXT NOT NULL,
  "labPartnerProfileId" TEXT NOT NULL,
  "collectorUserId" TEXT NOT NULL,
  "status" "LabCollectorMembershipStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "qualificationSummary" TEXT NOT NULL,
  "licenseNumberHash" TEXT,
  "licenseNumberMasked" TEXT,
  "licenseAuthority" TEXT,
  "licenseExpiryDate" TIMESTAMPTZ(3),
  "verifiedByAdminUserId" TEXT,
  "verifiedAt" TIMESTAMPTZ(3),
  "suspendedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabCollectorMembership_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabSampleCollectionAssignment" (
  "id" TEXT NOT NULL,
  "marketplaceBookingId" TEXT NOT NULL,
  "labPartnerProfileId" TEXT NOT NULL,
  "membershipId" TEXT NOT NULL,
  "assignedByUserId" TEXT NOT NULL,
  "status" "LabCollectionAssignmentStatus" NOT NULL DEFAULT 'OFFERED',
  "offeredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acceptedAt" TIMESTAMPTZ(3),
  "rejectedAt" TIMESTAMPTZ(3),
  "cancelledAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  "cancellationReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabSampleCollectionAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabSampleCollectionProof" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "otpHmac" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMPTZ(3),
  "verifiedAt" TIMESTAMPTZ(3),
  "patientConfirmedByUserId" TEXT,
  "confirmationMethod" TEXT,
  "consentGranted" BOOLEAN NOT NULL DEFAULT false,
  "consentPurpose" TEXT,
  "consentVersion" TEXT,
  "consentGrantedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabSampleCollectionProof_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LabCollectorMembership_labPartnerProfileId_collectorUserId_key"
  ON "LabCollectorMembership"("labPartnerProfileId", "collectorUserId");
CREATE INDEX "LabCollectorMembership_collectorUserId_status_idx"
  ON "LabCollectorMembership"("collectorUserId", "status");
CREATE INDEX "LabCollectorMembership_labPartnerProfileId_status_idx"
  ON "LabCollectorMembership"("labPartnerProfileId", "status");

CREATE INDEX "LabSampleCollectionAssignment_marketplaceBookingId_status_idx"
  ON "LabSampleCollectionAssignment"("marketplaceBookingId", "status");
CREATE INDEX "LabSampleCollectionAssignment_membershipId_status_offeredAt_idx"
  ON "LabSampleCollectionAssignment"("membershipId", "status", "offeredAt");
CREATE INDEX "LabSampleCollectionAssignment_labPartnerProfileId_status_offeredAt_idx"
  ON "LabSampleCollectionAssignment"("labPartnerProfileId", "status", "offeredAt");
-- An accepted assignment remains the sole active collector for a booking.
CREATE UNIQUE INDEX "LabSampleCollectionAssignment_one_live_per_booking_key"
  ON "LabSampleCollectionAssignment"("marketplaceBookingId")
  WHERE "status" IN ('OFFERED', 'ACCEPTED');

CREATE INDEX "LabSampleCollectionProof_assignmentId_createdAt_idx"
  ON "LabSampleCollectionProof"("assignmentId", "createdAt");
CREATE INDEX "LabSampleCollectionProof_expiresAt_verifiedAt_idx"
  ON "LabSampleCollectionProof"("expiresAt", "verifiedAt");

ALTER TABLE "LabCollectorMembership"
  ADD CONSTRAINT "LabCollectorMembership_labPartnerProfileId_fkey"
  FOREIGN KEY ("labPartnerProfileId") REFERENCES "PartnerProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabCollectorMembership"
  ADD CONSTRAINT "LabCollectorMembership_collectorUserId_fkey"
  FOREIGN KEY ("collectorUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabCollectorMembership"
  ADD CONSTRAINT "LabCollectorMembership_verifiedByAdminUserId_fkey"
  FOREIGN KEY ("verifiedByAdminUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabSampleCollectionAssignment"
  ADD CONSTRAINT "LabSampleCollectionAssignment_marketplaceBookingId_fkey"
  FOREIGN KEY ("marketplaceBookingId") REFERENCES "MarketplaceBooking"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabSampleCollectionAssignment"
  ADD CONSTRAINT "LabSampleCollectionAssignment_labPartnerProfileId_fkey"
  FOREIGN KEY ("labPartnerProfileId") REFERENCES "PartnerProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabSampleCollectionAssignment"
  ADD CONSTRAINT "LabSampleCollectionAssignment_membershipId_fkey"
  FOREIGN KEY ("membershipId") REFERENCES "LabCollectorMembership"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabSampleCollectionAssignment"
  ADD CONSTRAINT "LabSampleCollectionAssignment_assignedByUserId_fkey"
  FOREIGN KEY ("assignedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabSampleCollectionProof"
  ADD CONSTRAINT "LabSampleCollectionProof_assignmentId_fkey"
  FOREIGN KEY ("assignmentId") REFERENCES "LabSampleCollectionAssignment"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
