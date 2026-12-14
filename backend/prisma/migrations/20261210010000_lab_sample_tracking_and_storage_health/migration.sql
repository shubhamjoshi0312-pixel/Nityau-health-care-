-- Additive migration: Lab Sample Lifecycle Tracking & Google Drive Storage Health Check metadata

DO $$ BEGIN
  CREATE TYPE "LabSampleStatus" AS ENUM (
    'SAMPLE_COLLECTED',
    'RECEIVED_AT_LAB',
    'PROCESSING',
    'REPORT_READY',
    'RECOLLECTION_REQUIRED',
    'REJECTED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "LabSampleType" AS ENUM (
    'BLOOD',
    'URINE',
    'SWAB',
    'STOOL',
    'SPUTUM',
    'BIOPSY',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "GoogleDriveStorageConfig"
  ADD COLUMN IF NOT EXISTS "lastHealthCheckAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "lastHealthCheckStatus" TEXT;

CREATE TABLE IF NOT EXISTS "LabSampleTracking" (
  "id" TEXT NOT NULL,
  "marketplaceBookingId" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "sampleType" "LabSampleType" NOT NULL DEFAULT 'BLOOD',
  "sampleBarcode" TEXT NOT NULL,
  "collectionMode" TEXT NOT NULL DEFAULT 'HOME_COLLECTION',
  "collectorMobileEncrypted" TEXT,
  "collectorNameEncrypted" TEXT,
  "collectionAddressEncrypted" TEXT,
  "collectionNotesEncrypted" TEXT,
  "status" "LabSampleStatus" NOT NULL DEFAULT 'SAMPLE_COLLECTED',
  "statusReasonEncrypted" TEXT,
  "collectedAt" TIMESTAMPTZ(3),
  "receivedAtLabAt" TIMESTAMPTZ(3),
  "processingStartedAt" TIMESTAMPTZ(3),
  "reportReadyAt" TIMESTAMPTZ(3),
  "recollectionRequiredAt" TIMESTAMPTZ(3),
  "rejectedAt" TIMESTAMPTZ(3),
  "eventHistoryJson" TEXT NOT NULL DEFAULT '[]',
  "updatedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "LabSampleTracking_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LabSampleTracking_marketplaceBookingId_key"
  ON "LabSampleTracking"("marketplaceBookingId");

CREATE UNIQUE INDEX IF NOT EXISTS "LabSampleTracking_sampleBarcode_key"
  ON "LabSampleTracking"("sampleBarcode");

CREATE INDEX IF NOT EXISTS "LabSampleTracking_partnerProfileId_status_updatedAt_idx"
  ON "LabSampleTracking"("partnerProfileId", "status", "updatedAt");

CREATE INDEX IF NOT EXISTS "LabSampleTracking_patientUserId_updatedAt_idx"
  ON "LabSampleTracking"("patientUserId", "updatedAt");

CREATE INDEX IF NOT EXISTS "LabSampleTracking_sampleBarcode_idx"
  ON "LabSampleTracking"("sampleBarcode");
