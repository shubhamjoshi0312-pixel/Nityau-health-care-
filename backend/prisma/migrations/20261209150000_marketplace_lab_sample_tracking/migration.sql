-- Track each physical specimen independently; no report file is stored here.
CREATE TYPE "LabSampleStatus" AS ENUM (
  'SAMPLE_COLLECTED',
  'RECEIVED_AT_LAB',
  'PROCESSING',
  'REPORT_READY',
  'RECOLLECTION_REQUIRED',
  'REJECTED'
);

CREATE TABLE "MarketplaceLabSample" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "barcode" VARCHAR(80) NOT NULL,
  "sampleType" VARCHAR(100) NOT NULL,
  "status" "LabSampleStatus" NOT NULL DEFAULT 'SAMPLE_COLLECTED',
  "collectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedAt" TIMESTAMPTZ(3),
  "processingAt" TIMESTAMPTZ(3),
  "reportReadyAt" TIMESTAMPTZ(3),
  "createdByUserId" TEXT NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketplaceLabSample_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketplaceLabSample_sampleType_check" CHECK (length(btrim("sampleType")) BETWEEN 2 AND 100),
  CONSTRAINT "MarketplaceLabSample_barcode_check" CHECK (length(btrim("barcode")) BETWEEN 3 AND 80)
);

CREATE TABLE "MarketplaceLabSampleEvent" (
  "id" TEXT NOT NULL,
  "sampleId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "previousStatus" "LabSampleStatus",
  "nextStatus" "LabSampleStatus" NOT NULL,
  "note" VARCHAR(300),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketplaceLabSampleEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketplaceLabSample_barcode_key" ON "MarketplaceLabSample"("barcode");
CREATE INDEX "MarketplaceLabSample_bookingId_createdAt_idx" ON "MarketplaceLabSample"("bookingId", "createdAt");
CREATE INDEX "MarketplaceLabSample_status_updatedAt_idx" ON "MarketplaceLabSample"("status", "updatedAt");
CREATE INDEX "MarketplaceLabSampleEvent_sampleId_createdAt_idx" ON "MarketplaceLabSampleEvent"("sampleId", "createdAt");
CREATE INDEX "MarketplaceLabSampleEvent_actorUserId_createdAt_idx" ON "MarketplaceLabSampleEvent"("actorUserId", "createdAt");

ALTER TABLE "MarketplaceLabSample"
  ADD CONSTRAINT "MarketplaceLabSample_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MarketplaceLabSampleEvent"
  ADD CONSTRAINT "MarketplaceLabSampleEvent_sampleId_fkey"
  FOREIGN KEY ("sampleId") REFERENCES "MarketplaceLabSample"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MarketplaceLabSample"
  ADD CONSTRAINT "MarketplaceLabSample_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MarketplaceLabSampleEvent"
  ADD CONSTRAINT "MarketplaceLabSampleEvent_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "MarketplaceLabSample_createdByUserId_idx" ON "MarketplaceLabSample"("createdByUserId");
