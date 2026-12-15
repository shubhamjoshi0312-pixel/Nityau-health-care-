-- Add a dedicated audit action for failed partner payout transfers.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MARKETPLACE_PAYOUT_FAILED';
