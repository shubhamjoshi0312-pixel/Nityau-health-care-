ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LAB_CLINICAL_REVIEW_UPDATED';

CREATE TYPE "LabClinicalReviewStatus" AS ENUM (
  'PENDING_CLINICAL_REVIEW',
  'VERIFIED',
  'REJECTED'
);

CREATE TABLE "LabClinicalReview" (
  "id" TEXT NOT NULL,
  "testCode" TEXT NOT NULL,
  "status" "LabClinicalReviewStatus" NOT NULL DEFAULT 'PENDING_CLINICAL_REVIEW',
  "specimenType" TEXT,
  "tubeOrContainer" TEXT,
  "additive" TEXT,
  "requiredVolume" TEXT,
  "collectionMethod" TEXT,
  "patientPreparation" TEXT,
  "precautions" TEXT,
  "storageAndTransport" TEXT,
  "rejectionCriteria" TEXT,
  "contraindications" TEXT,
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
