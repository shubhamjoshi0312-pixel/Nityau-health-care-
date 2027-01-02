-- Additive Cashfree hosted-checkout order tracking.
-- This migration is intentionally not applied to any database by this change.
CREATE TABLE "CashfreePaymentOrder" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "cfOrderId" TEXT NOT NULL,
  "paymentSessionId" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" TEXT NOT NULL DEFAULT 'CREATED',
  "cfPaymentId" TEXT,
  "cfPaymentStatus" TEXT,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "lastVerifiedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "CashfreePaymentOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CashfreePaymentOrder_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CashfreePaymentOrder_amountPaise_check" CHECK ("amountPaise" > 0),
  CONSTRAINT "CashfreePaymentOrder_currency_check" CHECK ("currency" = 'INR'),
  CONSTRAINT "CashfreePaymentOrder_environment_check" CHECK ("environment" IN ('test', 'production')),
  CONSTRAINT "CashfreePaymentOrder_status_check"
    CHECK ("status" IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'REQUIRES_REVIEW'))
);

CREATE UNIQUE INDEX "CashfreePaymentOrder_idempotencyKey_key"
  ON "CashfreePaymentOrder"("idempotencyKey");
CREATE UNIQUE INDEX "CashfreePaymentOrder_cfOrderId_key"
  ON "CashfreePaymentOrder"("cfOrderId");
CREATE UNIQUE INDEX "CashfreePaymentOrder_paymentSessionId_key"
  ON "CashfreePaymentOrder"("paymentSessionId");
CREATE UNIQUE INDEX "CashfreePaymentOrder_cfPaymentId_key"
  ON "CashfreePaymentOrder"("cfPaymentId");
CREATE INDEX "CashfreePaymentOrder_bookingId_status_createdAt_idx"
  ON "CashfreePaymentOrder"("bookingId", "status", "createdAt");
CREATE INDEX "CashfreePaymentOrder_environment_status_expiresAt_idx"
  ON "CashfreePaymentOrder"("environment", "status", "expiresAt");

-- Keep gateway payment identifiers distinct from manual bank UTR references.
ALTER TABLE "PaymentLedgerEntry"
  ALTER COLUMN "externalReferenceUtr" DROP NOT NULL,
  ADD COLUMN "gatewayReference" TEXT;

CREATE UNIQUE INDEX "PaymentLedgerEntry_gatewayReference_key"
  ON "PaymentLedgerEntry"("gatewayReference");

-- Prevent concurrent requests from creating multiple active checkout sessions for one booking.
-- Expired rows are transitioned to EXPIRED before a replacement session is created.
CREATE UNIQUE INDEX "CashfreePaymentOrder_one_active_per_booking_key"
  ON "CashfreePaymentOrder"("bookingId")
  WHERE "status" IN ('CREATED', 'PENDING');
