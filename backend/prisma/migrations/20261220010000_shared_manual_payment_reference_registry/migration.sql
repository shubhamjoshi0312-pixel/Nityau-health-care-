-- Shared global registry for manual payment references (UTR).
-- This migration only backfills manual marketplace collection credits. Gateway events,
-- refund debits and admin-verified transfer references are intentionally excluded.
CREATE TYPE "ManualPaymentReferenceWorkflow" AS ENUM ('MARKETPLACE_BOOKING', 'DOCTOR_CONSULTATION');
CREATE TYPE "ManualPaymentReferenceStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

CREATE TABLE "ManualPaymentReferenceClaim" (
  "id" TEXT NOT NULL,
  "normalizedReference" VARCHAR(64) NOT NULL,
  "workflow" "ManualPaymentReferenceWorkflow" NOT NULL,
  "status" "ManualPaymentReferenceStatus" NOT NULL DEFAULT 'PENDING',
  "amountPaise" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "submittedByUserId" TEXT NOT NULL,
  "reviewedByAdminUserId" TEXT,
  "rejectionReason" TEXT,
  "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMPTZ(3),
  "marketplacePaymentLedgerEntryId" TEXT,
  "consultationPaymentId" TEXT,
  CONSTRAINT "ManualPaymentReferenceClaim_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManualPaymentReferenceClaim_owner_check" CHECK (
    ("workflow" = 'MARKETPLACE_BOOKING' AND "marketplacePaymentLedgerEntryId" IS NOT NULL AND "consultationPaymentId" IS NULL)
    OR
    ("workflow" = 'DOCTOR_CONSULTATION' AND "consultationPaymentId" IS NOT NULL AND "marketplacePaymentLedgerEntryId" IS NULL)
  ),
  CONSTRAINT "ManualPaymentReferenceClaim_amount_check" CHECK ("amountPaise" > 0),
  CONSTRAINT "ManualPaymentReferenceClaim_reference_check" CHECK ("normalizedReference" ~ '^[A-Z0-9_-]{6,64}$')
);

CREATE UNIQUE INDEX "ManualPaymentReferenceClaim_normalizedReference_key"
  ON "ManualPaymentReferenceClaim"("normalizedReference");
CREATE UNIQUE INDEX "ManualPaymentReferenceClaim_marketplacePaymentLedgerEntryId_key"
  ON "ManualPaymentReferenceClaim"("marketplacePaymentLedgerEntryId");
CREATE UNIQUE INDEX "ManualPaymentReferenceClaim_consultationPaymentId_key"
  ON "ManualPaymentReferenceClaim"("consultationPaymentId");
CREATE INDEX "ManualPaymentReferenceClaim_workflow_status_submittedAt_idx"
  ON "ManualPaymentReferenceClaim"("workflow", "status", "submittedAt");
CREATE INDEX "ManualPaymentReferenceClaim_submittedByUserId_submittedAt_idx"
  ON "ManualPaymentReferenceClaim"("submittedByUserId", "submittedAt");

ALTER TABLE "ManualPaymentReferenceClaim"
  ADD CONSTRAINT "ManualPaymentReferenceClaim_submittedByUserId_fkey"
  FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualPaymentReferenceClaim"
  ADD CONSTRAINT "ManualPaymentReferenceClaim_reviewedByAdminUserId_fkey"
  FOREIGN KEY ("reviewedByAdminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualPaymentReferenceClaim"
  ADD CONSTRAINT "ManualPaymentReferenceClaim_marketplacePaymentLedgerEntryId_fkey"
  FOREIGN KEY ("marketplacePaymentLedgerEntryId") REFERENCES "PaymentLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualPaymentReferenceClaim"
  ADD CONSTRAINT "ManualPaymentReferenceClaim_consultationPaymentId_fkey"
  FOREIGN KEY ("consultationPaymentId") REFERENCES "ConsultationPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fail closed rather than silently merging legacy references that normalize to one value.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "PaymentLedgerEntry" p
    WHERE p."entryType" = 'COLLECTION_CREDIT'
      AND p."channelType" = 'MANUAL_UTR_VERIFIED'
      AND upper(btrim(p."externalReferenceUtr")) !~ '^[A-Z0-9_-]{6,64}$'
  ) THEN
    RAISE EXCEPTION 'Shared UTR registry migration aborted: invalid legacy manual UTR. Resolve invalid references before retrying.';
  END IF;

  IF EXISTS (
    SELECT upper(btrim(p."externalReferenceUtr"))
    FROM "PaymentLedgerEntry" p
    WHERE p."entryType" = 'COLLECTION_CREDIT'
      AND p."channelType" = 'MANUAL_UTR_VERIFIED'
    GROUP BY upper(btrim(p."externalReferenceUtr"))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Shared UTR registry migration aborted: normalized legacy UTR collision. Resolve duplicates before retrying.';
  END IF;
END $$;

INSERT INTO "ManualPaymentReferenceClaim" (
  "id", "normalizedReference", "workflow", "status", "amountPaise", "currency",
  "submittedByUserId", "reviewedByAdminUserId", "rejectionReason",
  "submittedAt", "reviewedAt", "marketplacePaymentLedgerEntryId"
)
SELECT
  'mprc_' || p."id",
  upper(btrim(p."externalReferenceUtr")),
  'MARKETPLACE_BOOKING'::"ManualPaymentReferenceWorkflow",
  CASE p."verificationStatus"
    WHEN 'VERIFIED' THEN 'VERIFIED'::"ManualPaymentReferenceStatus"
    WHEN 'REJECTED' THEN 'REJECTED'::"ManualPaymentReferenceStatus"
    ELSE 'PENDING'::"ManualPaymentReferenceStatus"
  END,
  p."amountPaise",
  'INR',
  p."submittedByUserId",
  p."verifiedByAdminUserId",
  p."rejectionReason",
  p."createdAt",
  p."verifiedAt",
  p."id"
FROM "PaymentLedgerEntry" p
WHERE p."entryType" = 'COLLECTION_CREDIT'
  AND p."channelType" = 'MANUAL_UTR_VERIFIED';

