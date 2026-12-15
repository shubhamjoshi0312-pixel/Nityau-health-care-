-- Additive per-test home sample collection fee. Existing lab tests remain free for home collection until the lab updates and resubmits pricing.
ALTER TABLE "PartnerLabTestSelection"
  ADD COLUMN "homeSampleCollectionFeePaise" INTEGER NOT NULL DEFAULT 0;
