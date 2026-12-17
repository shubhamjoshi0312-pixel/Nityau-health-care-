-- Dedicated private evidence metadata and immutable review history for partner credentials.
-- File bytes remain in private object storage; only an encrypted opaque object key is stored here.
CREATE TYPE "PartnerCredentialType" AS ENUM (
  'PHARMACY_RETAIL_DRUG_LICENSE',
  'PHARMACIST_REGISTRATION_CERTIFICATE',
  'PHARMACIST_DECLARATION',
  'PHARMACY_PREMISES_PROOF',
  'DELIVERY_IDENTITY_PROOF',
  'DELIVERY_ADDRESS_PROOF',
  'OTHER'
);

CREATE TYPE "PartnerCredentialStatus" AS ENUM (
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'SUPERSEDED',
  'EXPIRED'
);

CREATE TYPE "PartnerCredentialReviewDecision" AS ENUM (
  'APPROVED',
  'REJECTED',
  'CHANGES_REQUESTED'
);

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_CREDENTIAL_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_CREDENTIAL_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PARTNER_CREDENTIAL_REVIEWED';

CREATE TABLE "PartnerCredentialDocument" (
  "id" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "credentialType" "PartnerCredentialType" NOT NULL,
  "status" "PartnerCredentialStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "safeFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "fileSizeBytes" INTEGER NOT NULL,
  "checksumSha256" VARCHAR(64) NOT NULL,
  "storageProvider" VARCHAR(32) NOT NULL,
  "storageObjectKeyEncrypted" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3),
  "uploadedByUserId" TEXT NOT NULL,
  "reviewedByAdminUserId" TEXT,
  "reviewedAt" TIMESTAMPTZ(3),
  "rejectionReason" TEXT,
  "supersededAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PartnerCredentialDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PartnerCredentialReview" (
  "id" TEXT NOT NULL,
  "credentialDocumentId" TEXT NOT NULL,
  "reviewerUserId" TEXT NOT NULL,
  "decision" "PartnerCredentialReviewDecision" NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerCredentialReview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "partner_credential_doc_partner_type_status_idx"
  ON "PartnerCredentialDocument"("partnerProfileId", "credentialType", "status");
CREATE INDEX "partner_credential_doc_status_expiry_idx"
  ON "PartnerCredentialDocument"("status", "expiresAt");
CREATE INDEX "partner_credential_doc_uploader_created_idx"
  ON "PartnerCredentialDocument"("uploadedByUserId", "createdAt");
CREATE INDEX "partner_credential_review_doc_created_idx"
  ON "PartnerCredentialReview"("credentialDocumentId", "createdAt");
CREATE INDEX "partner_credential_review_reviewer_created_idx"
  ON "PartnerCredentialReview"("reviewerUserId", "createdAt");

ALTER TABLE "PartnerCredentialDocument"
  ADD CONSTRAINT "PartnerCredentialDocument_partnerProfileId_fkey"
  FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerCredentialDocument"
  ADD CONSTRAINT "PartnerCredentialDocument_uploadedByUserId_fkey"
  FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerCredentialDocument"
  ADD CONSTRAINT "PartnerCredentialDocument_reviewedByAdminUserId_fkey"
  FOREIGN KEY ("reviewedByAdminUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerCredentialReview"
  ADD CONSTRAINT "PartnerCredentialReview_credentialDocumentId_fkey"
  FOREIGN KEY ("credentialDocumentId") REFERENCES "PartnerCredentialDocument"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerCredentialReview"
  ADD CONSTRAINT "PartnerCredentialReview_reviewerUserId_fkey"
  FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Review history is append-only: even an application bug cannot rewrite or erase a decision.
CREATE FUNCTION "prevent_partner_credential_review_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Partner credential review history is immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PartnerCredentialReview_immutable"
BEFORE UPDATE OR DELETE ON "PartnerCredentialReview"
FOR EACH ROW EXECUTE FUNCTION "prevent_partner_credential_review_mutation"();
