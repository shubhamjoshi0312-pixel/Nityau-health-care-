-- Patient-visible, in-app four-digit home collection verification.
-- OTP plaintext is never persisted; only HMAC and AES-GCM ciphertext are stored.
ALTER TABLE "LabCollectorAssignment"
  ADD COLUMN "pickupOtpHmac" TEXT,
  ADD COLUMN "pickupOtpCiphertext" TEXT,
  ADD COLUMN "pickupOtpExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "pickupOtpFailedAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pickupOtpLockedUntil" TIMESTAMPTZ(3),
  ADD COLUMN "pickupOtpVerifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "pickupOtpVerifiedByUserId" TEXT;

ALTER TABLE "LabCollectorAssignment"
  ADD CONSTRAINT "LabCollectorAssignment_pickupOtpVerifiedByUserId_fkey"
  FOREIGN KEY ("pickupOtpVerifiedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "LabCollectorAssignment_pickupOtpExpiresAt_idx"
  ON "LabCollectorAssignment"("pickupOtpExpiresAt");
