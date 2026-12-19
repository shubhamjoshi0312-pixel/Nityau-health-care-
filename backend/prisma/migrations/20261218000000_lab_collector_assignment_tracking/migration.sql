-- Dedicated lab collector assignment and consent-gated location history.
-- No location is collected by this migration; rows are created only by explicit API actions.

CREATE TYPE "LabCollectorAssignmentStatus" AS ENUM (
  'ASSIGNED',
  'ACCEPTED',
  'DECLINED',
  'EN_ROUTE',
  'ARRIVED',
  'SAMPLE_COLLECTED',
  'CANCELLED',
  'EXPIRED'
);

CREATE TABLE "LabPartnerStaff" (
  "id" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabPartnerStaff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabPartnerStaff_partnerProfileId_fkey"
    FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LabPartnerStaff_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LabPartnerStaff_approvedByUserId_fkey"
    FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- A collector is registered with one laboratory only; this makes the active-assignment guard global per collector.
CREATE UNIQUE INDEX "LabPartnerStaff_userId_key"
  ON "LabPartnerStaff"("userId");
CREATE INDEX "LabPartnerStaff_userId_isActive_idx"
  ON "LabPartnerStaff"("userId", "isActive");
CREATE INDEX "LabPartnerStaff_partnerProfileId_isActive_approvedAt_idx"
  ON "LabPartnerStaff"("partnerProfileId", "isActive", "approvedAt");

CREATE TABLE "LabCollectorAssignment" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "staffMembershipId" TEXT NOT NULL,
  "assignedByUserId" TEXT NOT NULL,
  "status" "LabCollectorAssignmentStatus" NOT NULL DEFAULT 'ASSIGNED',
  "patientLocationConsentAt" TIMESTAMPTZ(3),
  "collectorLocationConsentAt" TIMESTAMPTZ(3),
  "acceptedAt" TIMESTAMPTZ(3),
  "declinedAt" TIMESTAMPTZ(3),
  "enRouteAt" TIMESTAMPTZ(3),
  "arrivedAt" TIMESTAMPTZ(3),
  "sampleCollectedAt" TIMESTAMPTZ(3),
  "trackingStoppedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabCollectorAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabCollectorAssignment_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LabCollectorAssignment_partnerProfileId_fkey"
    FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LabCollectorAssignment_staffMembershipId_fkey"
    FOREIGN KEY ("staffMembershipId") REFERENCES "LabPartnerStaff"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LabCollectorAssignment_assignedByUserId_fkey"
    FOREIGN KEY ("assignedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LabCollectorAssignment_bookingId_key"
  ON "LabCollectorAssignment"("bookingId");
CREATE INDEX "LabCollectorAssignment_partnerProfileId_status_createdAt_idx"
  ON "LabCollectorAssignment"("partnerProfileId", "status", "createdAt");
CREATE INDEX "LabCollectorAssignment_staffMembershipId_status_createdAt_idx"
  ON "LabCollectorAssignment"("staffMembershipId", "status", "createdAt");

-- A collector can have only one live assignment at a time. Terminal states release the collector.
CREATE UNIQUE INDEX "LabCollectorAssignment_one_active_per_collector"
  ON "LabCollectorAssignment"("staffMembershipId")
  WHERE "status" IN ('ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED');

CREATE TABLE "LabCollectorLocationUpdate" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "latitude" DECIMAL(9,6) NOT NULL,
  "longitude" DECIMAL(9,6) NOT NULL,
  "accuracyM" DECIMAL(8,2),
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabCollectorLocationUpdate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabCollectorLocationUpdate_assignmentId_fkey"
    FOREIGN KEY ("assignmentId") REFERENCES "LabCollectorAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LabCollectorLocationUpdate_latitude_check"
    CHECK ("latitude" >= -90 AND "latitude" <= 90),
  CONSTRAINT "LabCollectorLocationUpdate_longitude_check"
    CHECK ("longitude" >= -180 AND "longitude" <= 180),
  CONSTRAINT "LabCollectorLocationUpdate_accuracyM_check"
    CHECK ("accuracyM" IS NULL OR ("accuracyM" >= 0 AND "accuracyM" <= 10000))
);

CREATE INDEX "LabCollectorLocationUpdate_assignmentId_recordedAt_idx"
  ON "LabCollectorLocationUpdate"("assignmentId", "recordedAt" DESC);


-- Patient pickup coordinates are encrypted at application level and retained only while consent is active.
ALTER TABLE "LabCollectorAssignment"
  ADD COLUMN "patientLocationCiphertext" TEXT,
  ADD COLUMN "patientLocationRecordedAt" TIMESTAMPTZ(3);
