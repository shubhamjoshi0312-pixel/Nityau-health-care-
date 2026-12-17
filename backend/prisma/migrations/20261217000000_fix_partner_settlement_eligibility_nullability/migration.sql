-- A settlement is created when payment is verified, before service completion.
-- Payout eligibility is assigned only after service completion and the dispute window.
-- Keep this nullable to represent a held settlement without prematurely enabling payout.
ALTER TABLE "PartnerSettlementLedger"
  ALTER COLUMN "eligibleForPayoutAt" DROP NOT NULL;
