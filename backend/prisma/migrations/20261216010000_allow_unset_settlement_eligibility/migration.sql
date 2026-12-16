-- A newly verified payment is held in escrow before the service is completed.
-- Payout eligibility is assigned later, after the completion/dispute workflow.
-- The Prisma model already treats this timestamp as nullable; align the database
-- constraint with that model so creating the initial settlement does not require
-- a premature payout-eligibility date.
ALTER TABLE "PartnerSettlementLedger"
  ALTER COLUMN "eligibleForPayoutAt" DROP NOT NULL;
