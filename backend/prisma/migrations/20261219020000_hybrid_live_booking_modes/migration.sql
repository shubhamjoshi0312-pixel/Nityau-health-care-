-- Hybrid live / scheduled collection booking metadata.
CREATE TYPE "MarketplaceBookingMode" AS ENUM ('INSTANT', 'SCHEDULED');
CREATE TYPE "SchedulePeriod" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING');

ALTER TABLE "PartnerAvailabilitySlot"
  ADD COLUMN "isSystemGenerated" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "MarketplaceBooking"
  ADD COLUMN "bookingMode" "MarketplaceBookingMode" NOT NULL DEFAULT 'SCHEDULED',
  ADD COLUMN "schedulePeriod" "SchedulePeriod",
  ADD COLUMN "scheduledDate" DATE;

CREATE INDEX "PartnerAvailabilitySlot_isSystemGenerated_idx"
  ON "PartnerAvailabilitySlot"("partnerProfileId", "isSystemGenerated", "slotStartTime");

CREATE INDEX "MarketplaceBooking_bookingMode_scheduledDate_schedulePeriod_idx"
  ON "MarketplaceBooking"("bookingMode", "scheduledDate", "schedulePeriod");
