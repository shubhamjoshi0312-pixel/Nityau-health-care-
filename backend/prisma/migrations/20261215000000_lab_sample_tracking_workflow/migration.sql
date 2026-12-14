DO $$
BEGIN
  CREATE TYPE "LabSampleType" AS ENUM ('BLOOD', 'URINE', 'SWAB', 'STOOL', 'SPUTUM', 'BIOPSY', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "LabSampleStatus" AS ENUM (
    'AWAITING_COLLECTION',
    'SAMPLE_COLLECTED',
    'RECEIVED_AT_LAB',
    'PROCESSING',
    'REPORT_READY',
    'RECOLLECTION_REQUIRED',
    'REJECTED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TYPE "LabSampleStatus" ADD VALUE IF NOT EXISTS 'AWAITING_COLLECTION' BEFORE 'SAMPLE_COLLECTED';

CREATE TABLE IF NOT EXISTS "LabSampleTracking" (
  "id" TEXT NOT NULL,
  "marketplaceBookingId" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "sampleType" "LabSampleType" NOT NULL DEFAULT 'BLOOD',
  "sampleBarcode" TEXT NOT NULL,
  "collectionMode" TEXT NOT NULL DEFAULT 'HOME_COLLECTION',
  "collectorName" TEXT,
  "collectionAddress" TEXT,
  "collectionNotes" TEXT,
  "status" "LabSampleStatus" NOT NULL DEFAULT 'AWAITING_COLLECTION',
  "statusReason" TEXT,
  "collectedAt" TIMESTAMPTZ(3),
  "receivedAtLabAt" TIMESTAMPTZ(3),
  "processingStartedAt" TIMESTAMPTZ(3),
  "reportReadyAt" TIMESTAMPTZ(3),
  "recollectionRequiredAt" TIMESTAMPTZ(3),
  "rejectedAt" TIMESTAMPTZ(3),
  "eventHistoryJson" TEXT NOT NULL DEFAULT '[]',
  "updatedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "collectorMobile" TEXT,
  CONSTRAINT "LabSampleTracking_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "LabSampleTracking" ALTER COLUMN "status" SET DEFAULT 'AWAITING_COLLECTION';

CREATE UNIQUE INDEX IF NOT EXISTS "LabSampleTracking_marketplaceBookingId_key" ON "LabSampleTracking"("marketplaceBookingId");
CREATE UNIQUE INDEX IF NOT EXISTS "LabSampleTracking_sampleBarcode_key" ON "LabSampleTracking"("sampleBarcode");
CREATE INDEX IF NOT EXISTS "LabSampleTracking_partnerProfileId_status_updatedAt_idx" ON "LabSampleTracking"("partnerProfileId", "status", "updatedAt");
CREATE INDEX IF NOT EXISTS "LabSampleTracking_patientUserId_updatedAt_idx" ON "LabSampleTracking"("patientUserId", "updatedAt");
CREATE INDEX IF NOT EXISTS "LabSampleTracking_sampleBarcode_idx" ON "LabSampleTracking"("sampleBarcode");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabSampleTracking_marketplaceBookingId_fkey') THEN
    ALTER TABLE "LabSampleTracking" ADD CONSTRAINT "LabSampleTracking_marketplaceBookingId_fkey"
      FOREIGN KEY ("marketplaceBookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabSampleTracking_partnerProfileId_fkey') THEN
    ALTER TABLE "LabSampleTracking" ADD CONSTRAINT "LabSampleTracking_partnerProfileId_fkey"
      FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabSampleTracking_patientId_fkey') THEN
    ALTER TABLE "LabSampleTracking" ADD CONSTRAINT "LabSampleTracking_patientId_fkey"
      FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabSampleTracking_patientUserId_fkey') THEN
    ALTER TABLE "LabSampleTracking" ADD CONSTRAINT "LabSampleTracking_patientUserId_fkey"
      FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LabSampleTracking_updatedByUserId_fkey') THEN
    ALTER TABLE "LabSampleTracking" ADD CONSTRAINT "LabSampleTracking_updatedByUserId_fkey"
      FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
