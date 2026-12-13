CREATE TYPE "ClinicalPrescriptionStatus" AS ENUM ('DRAFT', 'ISSUED', 'VOIDED');
CREATE TYPE "ClinicalPrescriptionVersionStatus" AS ENUM ('DRAFT', 'ISSUED', 'SUPERSEDED');

CREATE TABLE "ClinicalPrescription" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "doctorUserId" TEXT NOT NULL,
  "status" "ClinicalPrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
  "currentVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ClinicalPrescription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClinicalPrescriptionVersion" (
  "id" TEXT NOT NULL,
  "prescriptionId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "ClinicalPrescriptionVersionStatus" NOT NULL DEFAULT 'DRAFT',
  "contentJson" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "confirmedByUserId" TEXT,
  "confirmedAt" TIMESTAMPTZ(3),
  "amendmentReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicalPrescriptionVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClinicalPrescriptionVersion_prescriptionId_fkey"
    FOREIGN KEY ("prescriptionId") REFERENCES "ClinicalPrescription"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ClinicalPrescriptionNotification" (
  "id" TEXT NOT NULL,
  "prescriptionVersionId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "readAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicalPrescriptionNotification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClinicalPrescriptionNotification_prescriptionVersionId_fkey"
    FOREIGN KEY ("prescriptionVersionId") REFERENCES "ClinicalPrescriptionVersion"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ClinicalPrescription_bookingId_key" ON "ClinicalPrescription"("bookingId");
CREATE INDEX "ClinicalPrescription_patientUserId_status_updatedAt_idx"
  ON "ClinicalPrescription"("patientUserId", "status", "updatedAt");
CREATE INDEX "ClinicalPrescription_doctorUserId_status_updatedAt_idx"
  ON "ClinicalPrescription"("doctorUserId", "status", "updatedAt");
CREATE UNIQUE INDEX "ClinicalPrescriptionVersion_prescriptionId_version_key"
  ON "ClinicalPrescriptionVersion"("prescriptionId", "version");
CREATE INDEX "ClinicalPrescriptionVersion_prescriptionId_status_version_idx"
  ON "ClinicalPrescriptionVersion"("prescriptionId", "status", "version");
CREATE UNIQUE INDEX "ClinicalPrescriptionNotification_prescriptionVersionId_key"
  ON "ClinicalPrescriptionNotification"("prescriptionVersionId");
CREATE INDEX "ClinicalPrescriptionNotification_patientUserId_readAt_createdAt_idx"
  ON "ClinicalPrescriptionNotification"("patientUserId", "readAt", "createdAt");
