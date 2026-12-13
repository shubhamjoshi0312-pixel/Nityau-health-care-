ALTER TABLE "PartnerServiceCatalog"
  ADD COLUMN "homeCollectionAvailable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "centerVisitAvailable" BOOLEAN NOT NULL DEFAULT true;

UPDATE "PartnerServiceCatalog"
SET
  "homeCollectionAvailable" = ("deliveryMode" = 'SAMPLE_PICKUP'),
  "centerVisitAvailable" = ("deliveryMode" = 'CLINIC_OR_FACILITY');
