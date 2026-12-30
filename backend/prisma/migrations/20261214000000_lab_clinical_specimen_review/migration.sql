ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_CLINICAL_REVIEW_UPDATED' AFTER 'STORAGE_INTEGRATION_ERROR';

CREATE TYPE "LabClinicalReviewStatus" AS ENUM (
  'PENDING_CLINICAL_REVIEW',
  'VERIFIED',
  'REJECTED'
);

CREATE TABLE "LabClinicalReview" (
  "id" TEXT NOT NULL,
  "testCode" TEXT NOT NULL,
  "status" "LabClinicalReviewStatus" NOT NULL DEFAULT 'PENDING_CLINICAL_REVIEW',
  "specimenType" TEXT NOT NULL,
  "tubeOrContainer" TEXT NOT NULL,
  "additive" TEXT NOT NULL,
  "requiredVolume" TEXT NOT NULL,
  "collectionMethod" TEXT NOT NULL,
  "patientPreparation" TEXT NOT NULL,
  "precautions" TEXT NOT NULL,
  "storageAndTransport" TEXT NOT NULL,
  "rejectionCriteria" TEXT NOT NULL,
  "contraindications" TEXT NOT NULL,
  "methodNotes" TEXT,
  "reviewNotes" TEXT,
  "reviewerUserId" TEXT,
  "reviewedAt" TIMESTAMPTZ(3),
  "reviewVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabClinicalReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LabClinicalReview_testCode_key" ON "LabClinicalReview"("testCode");
CREATE INDEX "LabClinicalReview_status_updatedAt_idx" ON "LabClinicalReview"("status", "updatedAt");

ALTER TABLE "LabClinicalReview"
  ADD CONSTRAINT "LabClinicalReview_reviewerUserId_fkey"
  FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
