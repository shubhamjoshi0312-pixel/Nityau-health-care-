-- Align the live PostgreSQL constraint with the Prisma schema and settlement lifecycle.
-- A settlement is created when payment is verified, before service completion.
-- Payout eligibility is assigned only after completion and the dispute window.
-- Keeping this nullable preserves that lifecycle and avoids marking funds eligible early.
ALTER TABLE "PartnerSettlementLedger"
  ALTER COLUMN "eligibleForPayoutAt" DROP NOT NULL;
