-- Cash is collected by the laboratory, not held by the platform.
-- Keep this settlement state out of ELIGIBLE_FOR_PAYOUT to prevent duplicate partner disbursement.
ALTER TYPE "MarketplaceSettlementStatus" ADD VALUE 'CASH_COLLECTED_AT_LAB';
