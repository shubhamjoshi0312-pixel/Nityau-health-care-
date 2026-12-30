DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ServiceDisputeTicket"
    WHERE "status" IN ('OPEN', 'UNDER_ADMIN_REVIEW')
    GROUP BY "bookingId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot add one-active-dispute-per-booking index: duplicate active disputes exist';
  END IF;
END $$;

CREATE UNIQUE INDEX "ServiceDisputeTicket_one_active_per_booking_key"
  ON "ServiceDisputeTicket" ("bookingId")
  WHERE "status" IN ('OPEN', 'UNDER_ADMIN_REVIEW');

ALTER TYPE "AuditAction"
  ADD VALUE IF NOT EXISTS 'MARKETPLACE_DISPUTE_RESOLVED';
