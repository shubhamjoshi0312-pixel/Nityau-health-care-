-- Lab partner selections are private drafts until priced and submitted for review.
CREATE TYPE "LabTestSelectionStatus" AS ENUM (
  'DRAFT',
  'READY_FOR_REVIEW',
  'APPROVED',
  'REJECTED'
);

CREATE TABLE "PartnerLabTestSelection" (
  "id" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "serviceCode" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "titleHindi" TEXT,
  "specimen" TEXT NOT NULL,
  "fastingRequired" BOOLEAN NOT NULL DEFAULT false,
  "basePricePaise" INTEGER,
  "preparationNotes" TEXT,
  "durationMinutes" INTEGER,
  "status" "LabTestSelectionStatus" NOT NULL DEFAULT 'DRAFT',
  "rejectionReason" TEXT,
  "submittedAt" TIMESTAMPTZ(3),
  "reviewedAt" TIMESTAMPTZ(3),
  "reviewedByUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PartnerLabTestSelection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerLabTestSelection_price_check"
    CHECK ("basePricePaise" IS NULL OR "basePricePaise" BETWEEN 100 AND 50000000),
  CONSTRAINT "PartnerLabTestSelection_duration_check"
    CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 10 AND 720),
  CONSTRAINT "PartnerLabTestSelection_partnerProfileId_fkey"
    FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PartnerLabTestSelection_partnerProfileId_serviceCode_key"
  ON "PartnerLabTestSelection"("partnerProfileId", "serviceCode");
CREATE INDEX "PartnerLabTestSelection_partnerProfileId_status_idx"
  ON "PartnerLabTestSelection"("partnerProfileId", "status");
CREATE INDEX "PartnerLabTestSelection_status_submittedAt_idx"
  ON "PartnerLabTestSelection"("status", "submittedAt");
