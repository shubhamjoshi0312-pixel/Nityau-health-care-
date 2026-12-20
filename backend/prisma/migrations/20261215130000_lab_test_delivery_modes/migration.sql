-- Allow a laboratory to offer the same master test both at its facility and via home sample collection.
-- Existing selections keep the current SAMPLE_PICKUP behavior.
ALTER TABLE "PartnerLabTestSelection"
  ADD COLUMN "deliveryMode" "ServiceDeliveryMode" NOT NULL DEFAULT 'SAMPLE_PICKUP';

DROP INDEX "PartnerLabTestSelection_partnerProfileId_serviceCode_key";

CREATE UNIQUE INDEX "PartnerLabTestSelection_partnerProfileId_serviceCode_deliveryMode_key"
  ON "PartnerLabTestSelection"("partnerProfileId", "serviceCode", "deliveryMode");
