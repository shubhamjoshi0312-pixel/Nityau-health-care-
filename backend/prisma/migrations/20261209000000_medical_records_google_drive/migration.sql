-- ============================================================================
-- NityaAyu Healthcare — Secure Medical Records, Lab Reports & Google Drive Storage
-- Additive PostgreSQL Migration
-- ============================================================================

-- 1. Extend AuditAction Enum (Additive Only)
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MEDICAL_RECORD_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_REPORT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MEDICAL_RECORD_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MEDICAL_RECORD_DELETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MEDICAL_RECORD_SHARED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MEDICAL_RECORD_SHARE_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MEDICAL_RECORD_SHARE_ACCESSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STORAGE_INTEGRATION_CONNECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STORAGE_INTEGRATION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'STORAGE_INTEGRATION_ERROR';

-- 2. Create Medical Records & Storage Enums
CREATE TYPE "MedicalDocumentCategory" AS ENUM (
  'PRESCRIPTION',
  'DISCHARGE_SUMMARY',
  'DIAGNOSTIC_REPORT',
  'LAB_REPORT',
  'IMAGING_SCAN',
  'VACCINATION_RECORD',
  'OTHER'
);

CREATE TYPE "MedicalDocumentSourceType" AS ENUM (
  'PATIENT_UPLOADED',
  'LAB_PARTNER_UPLOADED'
);

CREATE TYPE "MedicalDocumentStatus" AS ENUM (
  'ACTIVE',
  'DELETED'
);

CREATE TYPE "StorageProviderType" AS ENUM (
  'GOOGLE_DRIVE'
);

CREATE TYPE "StorageConnectionStatus" AS ENUM (
  'DISCONNECTED',
  'CONNECTED',
  'ERROR',
  'REVOKED'
);

-- 3. Create MedicalDocument Table
CREATE TABLE "MedicalDocument" (
  "id" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "uploadedByUserId" TEXT NOT NULL,
  "uploadedByRole" TEXT NOT NULL,
  "sourceType" "MedicalDocumentSourceType" NOT NULL DEFAULT 'PATIENT_UPLOADED',
  "marketplaceBookingId" TEXT,
  "partnerProfileId" TEXT,
  "partnerDisplayName" TEXT,
  "title" TEXT NOT NULL,
  "category" "MedicalDocumentCategory" NOT NULL,
  "hospitalOrLabName" TEXT,
  "doctorName" TEXT,
  "reportDate" TIMESTAMPTZ(3) NOT NULL,
  "notes" TEXT,
  "originalFileName" TEXT NOT NULL,
  "safeFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "fileSizeBytes" INTEGER NOT NULL,
  "checksumSha256" TEXT NOT NULL,
  "storageProvider" "StorageProviderType" NOT NULL DEFAULT 'GOOGLE_DRIVE',
  "driveFileId" TEXT NOT NULL,
  "driveFolderId" TEXT NOT NULL,
  "status" "MedicalDocumentStatus" NOT NULL DEFAULT 'ACTIVE',
  "deletedAt" TIMESTAMPTZ(3),
  "deletedByUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "MedicalDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MedicalDocument_fileSizeBytes_check" CHECK ("fileSizeBytes" > 0 AND "fileSizeBytes" <= 10485760),
  CONSTRAINT "MedicalDocument_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocument_patientUserId_fkey" FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocument_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocument_marketplaceBookingId_fkey" FOREIGN KEY ("marketplaceBookingId") REFERENCES "MarketplaceBooking"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocument_partnerProfileId_fkey" FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "MedicalDocument_patientUserId_status_reportDate_idx" ON "MedicalDocument"("patientUserId", "status", "reportDate");
CREATE INDEX "MedicalDocument_patientId_status_category_idx" ON "MedicalDocument"("patientId", "status", "category");
CREATE INDEX "MedicalDocument_partnerProfileId_createdAt_idx" ON "MedicalDocument"("partnerProfileId", "createdAt");
CREATE INDEX "MedicalDocument_marketplaceBookingId_idx" ON "MedicalDocument"("marketplaceBookingId");

-- 4. Create MedicalDocumentShare Table
CREATE TABLE "MedicalDocumentShare" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "recipientUserId" TEXT NOT NULL,
  "recipientPartnerProfileId" TEXT NOT NULL,
  "recipientDisplayName" TEXT NOT NULL,
  "recipientCategory" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "consentId" TEXT NOT NULL,
  "consentVersion" TEXT NOT NULL DEFAULT '1.0',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "revokedByUserId" TEXT,
  "accessCount" INTEGER NOT NULL DEFAULT 0,
  "lastAccessedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "MedicalDocumentShare_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MedicalDocumentShare_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MedicalDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocumentShare_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocumentShare_patientUserId_fkey" FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocumentShare_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocumentShare_recipientPartnerProfileId_fkey" FOREIGN KEY ("recipientPartnerProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "MedicalDocumentShare_documentId_revokedAt_expiresAt_idx" ON "MedicalDocumentShare"("documentId", "revokedAt", "expiresAt");
CREATE INDEX "MedicalDocumentShare_patientUserId_createdAt_idx" ON "MedicalDocumentShare"("patientUserId", "createdAt");
CREATE INDEX "MedicalDocumentShare_recipientUserId_revokedAt_expiresAt_idx" ON "MedicalDocumentShare"("recipientUserId", "revokedAt", "expiresAt");

-- 5. Create MedicalDocumentAccessLog Table
CREATE TABLE "MedicalDocumentAccessLog" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "shareId" TEXT,
  "accessorUserId" TEXT NOT NULL,
  "accessorRole" TEXT NOT NULL,
  "accessorName" TEXT,
  "actionType" TEXT NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "MedicalDocumentAccessLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MedicalDocumentAccessLog_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MedicalDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocumentAccessLog_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "MedicalDocumentShare"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MedicalDocumentAccessLog_accessorUserId_fkey" FOREIGN KEY ("accessorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "MedicalDocumentAccessLog_documentId_createdAt_idx" ON "MedicalDocumentAccessLog"("documentId", "createdAt");
CREATE INDEX "MedicalDocumentAccessLog_shareId_createdAt_idx" ON "MedicalDocumentAccessLog"("shareId", "createdAt");
CREATE INDEX "MedicalDocumentAccessLog_accessorUserId_createdAt_idx" ON "MedicalDocumentAccessLog"("accessorUserId", "createdAt");

-- 6. Create GoogleDriveStorageConfig Table
CREATE TABLE "GoogleDriveStorageConfig" (
  "id" TEXT NOT NULL,
  "configKey" TEXT NOT NULL DEFAULT 'PRIMARY_GOOGLE_DRIVE',
  "status" "StorageConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
  "encryptedRefreshToken" TEXT,
  "encryptedAccessToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ(3),
  "rootFolderId" TEXT,
  "rootFolderName" TEXT NOT NULL DEFAULT 'NityaAyu Medical Reports',
  "connectedAccountEmail" TEXT,
  "connectedByAdminUserId" TEXT,
  "connectedAt" TIMESTAMPTZ(3),
  "revokedByAdminUserId" TEXT,
  "revokedAt" TIMESTAMPTZ(3),
  "uploadFailureCount" INTEGER NOT NULL DEFAULT 0,
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "lastErrorAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "GoogleDriveStorageConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GoogleDriveStorageConfig_configKey_key" ON "GoogleDriveStorageConfig"("configKey");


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
