-- Additive lab facility cash collection support. Existing bookings retain MANUAL_UPI_UTR.
CREATE TYPE "BookingPaymentMode" AS ENUM ('MANUAL_UPI_UTR', 'CASH_AT_FACILITY');

ALTER TYPE "PaymentChannelType" ADD VALUE IF NOT EXISTS 'CASH_AT_FACILITY';

ALTER TABLE "MarketplaceBooking"
  ADD COLUMN "paymentMode" "BookingPaymentMode" NOT NULL DEFAULT 'MANUAL_UPI_UTR';

ALTER TABLE "PaymentLedgerEntry"
  ALTER COLUMN "externalReferenceUtr" DROP NOT NULL,
  ADD COLUMN "cashReceiptNumber" TEXT;

CREATE UNIQUE INDEX "PaymentLedgerEntry_cashReceiptNumber_key"
  ON "PaymentLedgerEntry"("cashReceiptNumber");
