-- Dedicated encrypted storage for account lifecycle, data-rights and privacy grievance records.
-- Application-layer AES-256-GCM encryption is mandatory for payloadEncrypted.
CREATE TABLE "PrivacyRequestRecord" (
  "id" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "requestType" VARCHAR(40) NOT NULL,
  "referenceId" VARCHAR(40) NOT NULL,
  "status" VARCHAR(48) NOT NULL,
  "payloadEncrypted" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyRequestRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PrivacyRequestRecord_patientUserId_fkey"
    FOREIGN KEY ("patientUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PrivacyRequestRecord_referenceId_key"
  ON "PrivacyRequestRecord"("referenceId");
CREATE INDEX "PrivacyRequestRecord_patientUserId_requestType_updatedAt_idx"
  ON "PrivacyRequestRecord"("patientUserId", "requestType", "updatedAt");
CREATE INDEX "PrivacyRequestRecord_requestType_status_updatedAt_idx"
  ON "PrivacyRequestRecord"("requestType", "status", "updatedAt");
