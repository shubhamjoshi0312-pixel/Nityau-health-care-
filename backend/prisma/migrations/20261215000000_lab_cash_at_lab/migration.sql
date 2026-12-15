-- AYUVDWAR: Lab visit cash-at-lab payment support (additive)
CREATE TYPE "MarketplacePaymentMethod" AS ENUM ('MANUAL_UPI_UTR', 'CASH_AT_LAB');

ALTER TABLE "MarketplaceBooking"
  ADD COLUMN "paymentMethod" "MarketplacePaymentMethod" NOT NULL DEFAULT 'MANUAL_UPI_UTR';

ALTER TABLE "MarketplaceBooking"
  ALTER COLUMN "paymentExpiresAt" DROP NOT NULL;

CREATE TABLE "LabCashReceipt" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "receiptNumber" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "receivedByUserId" TEXT NOT NULL,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabCashReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabCashReceipt_amountPaise_check" CHECK ("amountPaise" > 0),
  CONSTRAINT "LabCashReceipt_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LabCashReceipt_receivedByUserId_fkey" FOREIGN KEY ("receivedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LabCashReceipt_bookingId_key" ON "LabCashReceipt"("bookingId");
CREATE UNIQUE INDEX "LabCashReceipt_idempotencyKey_key" ON "LabCashReceipt"("idempotencyKey");
CREATE UNIQUE INDEX "LabCashReceipt_receiptNumber_key" ON "LabCashReceipt"("receiptNumber");
CREATE INDEX "LabCashReceipt_receivedByUserId_receivedAt_idx" ON "LabCashReceipt"("receivedByUserId", "receivedAt");
