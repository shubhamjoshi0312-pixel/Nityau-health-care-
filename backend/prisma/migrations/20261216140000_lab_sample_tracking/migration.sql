-- Additive lab sample lifecycle tracking. Existing bookings remain unset until a lab records a real collection event.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_SAMPLE_STATUS_UPDATED';

CREATE TYPE "LabSampleStatus" AS ENUM (
  'SAMPLE_COLLECTED',
  'RECEIVED_AT_LAB',
  'TESTING_IN_PROGRESS',
  'REPORT_READY'
);

ALTER TABLE "MarketplaceBooking"
  ADD COLUMN "labSampleBarcode" TEXT,
  ADD COLUMN "labSampleStatus" "LabSampleStatus",
  ADD COLUMN "labSampleCollectedAt" TIMESTAMPTZ(3),
  ADD COLUMN "labSampleReceivedAt" TIMESTAMPTZ(3),
  ADD COLUMN "labTestingStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "labReportReadyAt" TIMESTAMPTZ(3),
  ADD COLUMN "labSampleUpdatedAt" TIMESTAMPTZ(3),
  ADD COLUMN "labSampleUpdatedByUserId" TEXT;

CREATE UNIQUE INDEX "MarketplaceBooking_labSampleBarcode_key"
  ON "MarketplaceBooking"("labSampleBarcode");

CREATE INDEX "MarketplaceBooking_partnerProfileId_labSampleStatus_startDateTime_idx"
  ON "MarketplaceBooking"("partnerProfileId", "labSampleStatus", "startDateTime");
