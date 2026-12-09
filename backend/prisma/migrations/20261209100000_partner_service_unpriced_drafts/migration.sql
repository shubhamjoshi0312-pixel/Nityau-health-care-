-- Permit zero only as a private "price not entered yet" draft marker.
-- Application guards keep unpriced services inactive, unapprovable, unschedulable,
-- and absent from patient-facing marketplace queries.
ALTER TABLE "PartnerServiceCatalog"
  DROP CONSTRAINT "PartnerServiceCatalog_basePricePaise_chk";

ALTER TABLE "PartnerServiceCatalog"
  ADD CONSTRAINT "PartnerServiceCatalog_basePricePaise_chk"
  CHECK ("basePricePaise" = 0 OR ("basePricePaise" >= 100 AND "basePricePaise" <= 50000000));
