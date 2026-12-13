-- One-time, short-lived Google Drive OAuth state nonces.
-- Only SHA-256 hashes are persisted; the raw nonce remains inside the signed state token.
CREATE TABLE "GoogleDriveOAuthStateNonce" (
  "id" TEXT NOT NULL,
  "nonceHash" TEXT NOT NULL,
  "adminUserId" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoogleDriveOAuthStateNonce_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GoogleDriveOAuthStateNonce_nonceHash_key"
  ON "GoogleDriveOAuthStateNonce"("nonceHash");

CREATE INDEX "GoogleDriveOAuthStateNonce_expiresAt_idx"
  ON "GoogleDriveOAuthStateNonce"("expiresAt");

CREATE INDEX "GoogleDriveOAuthStateNonce_adminUserId_expiresAt_idx"
  ON "GoogleDriveOAuthStateNonce"("adminUserId", "expiresAt");
