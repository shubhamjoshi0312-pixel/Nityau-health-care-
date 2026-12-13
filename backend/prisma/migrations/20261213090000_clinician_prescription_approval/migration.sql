ALTER TYPE "ConsentPurpose" ADD VALUE IF NOT EXISTS 'CLINICAL_CONSULTATION';

CREATE TYPE "ConsultationEncounterMode" AS ENUM ('AUDIO', 'VIDEO', 'IN_CLINIC');
CREATE TYPE "ConsultationEncounterStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "ClinicalPrescriptionStatus" AS ENUM ('DRAFT', 'ISSUED', 'VOIDED');
CREATE TYPE "ClinicalPrescriptionVersionStatus" AS ENUM ('DRAFT', 'ISSUED', 'SUPERSEDED');
CREATE TYPE "ClinicalNotificationChannel" AS ENUM ('PUSH');
CREATE TYPE "ClinicalNotificationDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

CREATE TABLE "ConsultationEncounter" (
  "id" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "doctorUserId" TEXT NOT NULL,
  "consentId" TEXT NOT NULL,
  "mode" "ConsultationEncounterMode" NOT NULL,
  "status" "ConsultationEncounterStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ConsultationEncounter_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationEncounter_patientId_fkey"
    FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationEncounter_doctorUserId_fkey"
    FOREIGN KEY ("doctorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationEncounter_consentId_fkey"
    FOREIGN KEY ("consentId") REFERENCES "PatientConsent"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ClinicalPrescription" (
  "id" TEXT NOT NULL,
  "encounterId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "doctorUserId" TEXT NOT NULL,
  "status" "ClinicalPrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
  "currentVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ClinicalPrescription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClinicalPrescription_encounterId_fkey"
    FOREIGN KEY ("encounterId") REFERENCES "ConsultationEncounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ClinicalPrescription_patientUserId_fkey"
    FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ClinicalPrescription_doctorUserId_fkey"
    FOREIGN KEY ("doctorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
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
    FOREIGN KEY ("prescriptionId") REFERENCES "ClinicalPrescription"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ClinicalPrescriptionVersion_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ClinicalPrescriptionVersion_confirmedByUserId_fkey"
    FOREIGN KEY ("confirmedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ClinicalPrescriptionNotification" (
  "id" TEXT NOT NULL,
  "prescriptionVersionId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "readAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicalPrescriptionNotification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClinicalPrescriptionNotification_prescriptionVersionId_fkey"
    FOREIGN KEY ("prescriptionVersionId") REFERENCES "ClinicalPrescriptionVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ClinicalPrescriptionNotification_patientUserId_fkey"
    FOREIGN KEY ("patientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "ClinicalNotificationOutbox" (
  "id" TEXT NOT NULL,
  "notificationId" TEXT NOT NULL,
  "channel" "ClinicalNotificationChannel" NOT NULL DEFAULT 'PUSH',
  "status" "ClinicalNotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "idempotencyKey" TEXT NOT NULL,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastAttemptAt" TIMESTAMPTZ(3),
  "deliveredAt" TIMESTAMPTZ(3),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ClinicalNotificationOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClinicalNotificationOutbox_notificationId_fkey"
    FOREIGN KEY ("notificationId") REFERENCES "ClinicalPrescriptionNotification"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ClinicalPrescription_encounterId_key" ON "ClinicalPrescription"("encounterId");
CREATE UNIQUE INDEX "ClinicalPrescriptionVersion_prescriptionId_version_key"
  ON "ClinicalPrescriptionVersion"("prescriptionId", "version");
CREATE UNIQUE INDEX "ClinicalPrescriptionNotification_prescriptionVersionId_key"
  ON "ClinicalPrescriptionNotification"("prescriptionVersionId");
CREATE UNIQUE INDEX "ClinicalNotificationOutbox_notificationId_key"
  ON "ClinicalNotificationOutbox"("notificationId");
CREATE UNIQUE INDEX "ClinicalNotificationOutbox_idempotencyKey_key"
  ON "ClinicalNotificationOutbox"("idempotencyKey");

CREATE INDEX "ConsultationEncounter_patientId_status_startedAt_idx"
  ON "ConsultationEncounter"("patientId", "status", "startedAt");
CREATE INDEX "ConsultationEncounter_doctorUserId_status_startedAt_idx"
  ON "ConsultationEncounter"("doctorUserId", "status", "startedAt");
CREATE INDEX "ConsultationEncounter_consentId_idx" ON "ConsultationEncounter"("consentId");
CREATE INDEX "ClinicalPrescription_patientUserId_status_updatedAt_idx"
  ON "ClinicalPrescription"("patientUserId", "status", "updatedAt");
CREATE INDEX "ClinicalPrescription_doctorUserId_status_updatedAt_idx"
  ON "ClinicalPrescription"("doctorUserId", "status", "updatedAt");
CREATE INDEX "ClinicalPrescriptionVersion_prescriptionId_status_version_idx"
  ON "ClinicalPrescriptionVersion"("prescriptionId", "status", "version");
CREATE INDEX "ClinicalPrescriptionNotification_patientUserId_readAt_createdAt_idx"
  ON "ClinicalPrescriptionNotification"("patientUserId", "readAt", "createdAt");
CREATE INDEX "ClinicalNotificationOutbox_status_nextAttemptAt_idx"
  ON "ClinicalNotificationOutbox"("status", "nextAttemptAt");
