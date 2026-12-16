-- Add encrypted counterparts for sensitive lab sample details.
-- Keep legacy columns intact so already-applied migrations retain their checksums and
-- any existing rows remain readable during a controlled backfill.
ALTER TABLE "LabSampleTracking"
  ADD COLUMN IF NOT EXISTS "collectorNameEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "collectorMobileEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "collectionAddressEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "collectionNotesEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "statusReasonEncrypted" TEXT;
