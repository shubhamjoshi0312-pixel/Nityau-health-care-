-- Additive lab specimen lifecycle and private report metadata.
-- File bytes remain in the private Neon Object Storage bucket; only object keys are stored here.

CREATE TYPE "LabSampleStatus" AS ENUM (
  'REGISTERED',
  'PICKUP_ASSIGNED',
  'COLLECTED',
  'IN_TRANSIT',
  'RECEIVED_AT_LAB',
  'REJECTED',
  'PROCESSING',
  'COMPLETED'
);

CREATE TYPE "LabReportStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REVOKED');

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_SAMPLE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_SAMPLE_STATUS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_REPORT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_REPORT_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_REPORT_ACCESSED';

CREATE TABLE "LabSample" (
  "id" TEXT NOT NULL,
  "sampleCode" TEXT NOT NULL,
  "barcodeValue" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "specimenType" TEXT NOT NULL,
  "status" "LabSampleStatus" NOT NULL DEFAULT 'REGISTERED',
  "createdByUserId" TEXT NOT NULL,
  "collectedByUserId" TEXT,
  "collectedAt" TIMESTAMPTZ(3),
  "receivedByUserId" TEXT,
  "receivedAtLabAt" TIMESTAMPTZ(3),
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabSample_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabSampleEvent" (
  "id" TEXT NOT NULL,
  "sampleId" TEXT NOT NULL,
  "fromStatus" "LabSampleStatus",
  "toStatus" "LabSampleStatus" NOT NULL,
  "note" TEXT,
  "actorUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabSampleEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabReport" (
  "id" TEXT NOT NULL,
  "reportReference" TEXT NOT NULL,
  "sampleId" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "originalFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "status" "LabReportStatus" NOT NULL DEFAULT 'DRAFT',
  "uploadedByUserId" TEXT NOT NULL,
  "publishedByUserId" TEXT,
  "publishedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LabSample_sampleCode_key" ON "LabSample"("sampleCode");
CREATE UNIQUE INDEX "LabSample_barcodeValue_key" ON "LabSample"("barcodeValue");
CREATE INDEX "LabSample_bookingId_status_idx" ON "LabSample"("bookingId", "status");
CREATE INDEX "LabSample_patientId_createdAt_idx" ON "LabSample"("patientId", "createdAt");
CREATE INDEX "LabSample_partnerProfileId_status_createdAt_idx" ON "LabSample"("partnerProfileId", "status", "createdAt");

CREATE INDEX "LabSampleEvent_sampleId_createdAt_idx" ON "LabSampleEvent"("sampleId", "createdAt");
CREATE INDEX "LabSampleEvent_actorUserId_createdAt_idx" ON "LabSampleEvent"("actorUserId", "createdAt");

CREATE UNIQUE INDEX "LabReport_reportReference_key" ON "LabReport"("reportReference");
CREATE UNIQUE INDEX "LabReport_objectKey_key" ON "LabReport"("objectKey");
CREATE INDEX "LabReport_patientId_status_publishedAt_idx" ON "LabReport"("patientId", "status", "publishedAt");
CREATE INDEX "LabReport_bookingId_status_idx" ON "LabReport"("bookingId", "status");
CREATE INDEX "LabReport_sampleId_status_idx" ON "LabReport"("sampleId", "status");

ALTER TABLE "LabSample"
  ADD CONSTRAINT "LabSample_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabSample_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabSample_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabSample_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabSample_collectedByUserId_fkey" FOREIGN KEY ("collectedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabSample_receivedByUserId_fkey" FOREIGN KEY ("receivedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabSampleEvent"
  ADD CONSTRAINT "LabSampleEvent_sampleId_fkey" FOREIGN KEY ("sampleId") REFERENCES "LabSample"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabSampleEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LabReport"
  ADD CONSTRAINT "LabReport_sampleId_fkey" FOREIGN KEY ("sampleId") REFERENCES "LabSample"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabReport_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabReport_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabReport_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "LabReport_publishedByUserId_fkey" FOREIGN KEY ("publishedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guard against invalid or oversized metadata; actual file validation is also enforced by the upload API.
ALTER TABLE "LabReport"
  ADD CONSTRAINT "LabReport_sizeBytes_positive_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 10485760),
  ADD CONSTRAINT "LabReport_mimeType_pdf_check" CHECK ("mimeType" = 'application/pdf');
