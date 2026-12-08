-- Bring the staging marketplace database in line with schema.prisma.
-- These are additive columns. The staging audit confirmed both affected tables
-- currently contain zero rows, so required webhook metadata can be added NOT NULL
-- without fabricating values for historical events.

ALTER TABLE "PartnerServicePriceHistory"
  ADD COLUMN "changeReason" TEXT;

ALTER TABLE "PaymentWebhookEventReceipt"
  ADD COLUMN "rawTimestampHeader" TEXT NOT NULL,
  ADD COLUMN "eventTimestamp" TIMESTAMPTZ(3) NOT NULL;
