-- Add optional lab-specific metadata to partner service catalog entries.
-- Existing services remain valid; values are estimates supplied by the laboratory.
ALTER TABLE "PartnerServiceCatalog"
  ADD COLUMN "sampleType" VARCHAR(100),
  ADD COLUMN "turnaroundHours" INTEGER;

ALTER TABLE "PartnerServiceCatalog"
  ADD CONSTRAINT "PartnerServiceCatalog_turnaroundHours_check"
  CHECK ("turnaroundHours" IS NULL OR ("turnaroundHours" >= 1 AND "turnaroundHours" <= 720));
