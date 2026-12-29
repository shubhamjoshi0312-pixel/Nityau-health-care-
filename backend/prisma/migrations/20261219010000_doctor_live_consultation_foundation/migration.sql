-- Additive foundation for AYUVDWAR doctor live consultations.
-- No existing tables or records are modified or deleted.

CREATE TYPE "DoctorLiveStatus" AS ENUM ('ONLINE', 'BUSY', 'OFFLINE', 'DISCONNECTED');
CREATE TYPE "ConsultationMode" AS ENUM ('VIDEO', 'AUDIO');
CREATE TYPE "DoctorConsultationStatus" AS ENUM (
  'CREATED', 'PAYMENT_PENDING', 'PAYMENT_AUTHORIZED', 'RINGING', 'ACCEPTED',
  'CONNECTING', 'IN_PROGRESS', 'COMPLETED', 'DOCTOR_NO_ANSWER',
  'PATIENT_CANCELLED', 'DOCTOR_DECLINED', 'FAILED', 'REFUND_PENDING',
  'REFUNDED', 'DISPUTED'
);
CREATE TYPE "ConsultationPaymentStatus" AS ENUM (
  'PENDING', 'AUTHORIZED', 'CAPTURED', 'VOID_PENDING', 'VOIDED',
  'REFUND_PENDING', 'REFUNDED', 'FAILED'
);
CREATE TYPE "ConsultationLedgerDirection" AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE "ConsultationLedgerEntryType" AS ENUM (
  'PAYMENT_AUTHORIZATION', 'PAYMENT_CAPTURE', 'PAYMENT_VOID',
  'DOCTOR_EARNING_PENDING', 'PLATFORM_COMMISSION', 'REFUND',
  'DOCTOR_PAYOUT', 'ADJUSTMENT'
);
CREATE TYPE "PrescriptionStatus" AS ENUM ('DRAFT', 'FINALIZED', 'AMENDED', 'VOIDED');
CREATE TYPE "PrescriptionItemType" AS ENUM ('MEDICINE', 'LAB_TEST', 'INSTRUCTION');
CREATE TYPE "ConsultationOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'RETRY', 'DEAD_LETTER');

CREATE TABLE "DoctorConsultationSettings" (
  "id" TEXT NOT NULL,
  "doctorProfileId" TEXT NOT NULL,
  "videoFeePaise" INTEGER NOT NULL,
  "audioFeePaise" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "maxConcurrentCalls" INTEGER NOT NULL DEFAULT 1,
  "followUpDays" INTEGER NOT NULL DEFAULT 3,
  "isLiveConsultationOn" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DoctorConsultationSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DoctorConsultationSettings_doctorProfileId_fkey"
    FOREIGN KEY ("doctorProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DoctorConsultationSettings_videoFeePaise_check" CHECK ("videoFeePaise" >= 0),
  CONSTRAINT "DoctorConsultationSettings_audioFeePaise_check" CHECK ("audioFeePaise" >= 0),
  CONSTRAINT "DoctorConsultationSettings_maxConcurrentCalls_check" CHECK ("maxConcurrentCalls" >= 1),
  CONSTRAINT "DoctorConsultationSettings_followUpDays_check" CHECK ("followUpDays" BETWEEN 0 AND 7)
);
CREATE UNIQUE INDEX "DoctorConsultationSettings_doctorProfileId_key" ON "DoctorConsultationSettings"("doctorProfileId");
CREATE INDEX "DoctorConsultationSettings_isLiveConsultationOn_idx" ON "DoctorConsultationSettings"("isLiveConsultationOn");

CREATE TABLE "DoctorLiveAvailability" (
  "id" TEXT NOT NULL,
  "doctorProfileId" TEXT NOT NULL,
  "status" "DoctorLiveStatus" NOT NULL DEFAULT 'OFFLINE',
  "acceptingCalls" BOOLEAN NOT NULL DEFAULT false,
  "lastHeartbeatAt" TIMESTAMPTZ(3),
  "nextAvailableAt" TIMESTAMPTZ(3),
  "statusChangedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DoctorLiveAvailability_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DoctorLiveAvailability_doctorProfileId_fkey"
    FOREIGN KEY ("doctorProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DoctorLiveAvailability_doctorProfileId_key" ON "DoctorLiveAvailability"("doctorProfileId");
CREATE INDEX "DoctorLiveAvailability_status_acceptingCalls_lastHeartbeatAt_idx"
  ON "DoctorLiveAvailability"("status", "acceptingCalls", "lastHeartbeatAt");

CREATE TABLE "DoctorAvailabilitySlot" (
  "id" TEXT NOT NULL,
  "doctorProfileId" TEXT NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "period" VARCHAR(16) NOT NULL,
  "capacity" INTEGER NOT NULL DEFAULT 1,
  "bookedCount" INTEGER NOT NULL DEFAULT 0,
  "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DoctorAvailabilitySlot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DoctorAvailabilitySlot_doctorProfileId_fkey"
    FOREIGN KEY ("doctorProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DoctorAvailabilitySlot_time_check" CHECK ("endsAt" > "startsAt"),
  CONSTRAINT "DoctorAvailabilitySlot_capacity_check" CHECK ("capacity" > 0 AND "bookedCount" >= 0 AND "bookedCount" <= "capacity")
);
CREATE UNIQUE INDEX "DoctorAvailabilitySlot_doctorProfileId_startsAt_endsAt_key"
  ON "DoctorAvailabilitySlot"("doctorProfileId", "startsAt", "endsAt");
CREATE INDEX "DoctorAvailabilitySlot_doctorProfileId_startsAt_isBlocked_idx"
  ON "DoctorAvailabilitySlot"("doctorProfileId", "startsAt", "isBlocked");

CREATE TABLE "DoctorConsultation" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "doctorUserId" TEXT NOT NULL,
  "doctorProfileId" TEXT NOT NULL,
  "mode" "ConsultationMode" NOT NULL,
  "status" "DoctorConsultationStatus" NOT NULL DEFAULT 'CREATED',
  "feePaise" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "commissionBasisPoints" INTEGER NOT NULL,
  "commissionPaise" INTEGER NOT NULL,
  "doctorNetPaise" INTEGER NOT NULL,
  "roomName" TEXT,
  "ringExpiresAt" TIMESTAMPTZ(3),
  "expiresAt" TIMESTAMPTZ(3),
  "acceptedAt" TIMESTAMPTZ(3),
  "connectedAt" TIMESTAMPTZ(3),
  "startedAt" TIMESTAMPTZ(3),
  "endedAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  "failureReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DoctorConsultation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DoctorConsultation_patientId_fkey"
    FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DoctorConsultation_doctorUserId_fkey"
    FOREIGN KEY ("doctorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DoctorConsultation_doctorProfileId_fkey"
    FOREIGN KEY ("doctorProfileId") REFERENCES "PartnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DoctorConsultation_amounts_check"
    CHECK ("feePaise" >= 0 AND "commissionPaise" >= 0 AND "doctorNetPaise" >= 0),
  CONSTRAINT "DoctorConsultation_commission_bps_check"
    CHECK ("commissionBasisPoints" BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX "DoctorConsultation_idempotencyKey_key" ON "DoctorConsultation"("idempotencyKey");
CREATE UNIQUE INDEX "DoctorConsultation_roomName_key" ON "DoctorConsultation"("roomName");
CREATE INDEX "DoctorConsultation_patientId_createdAt_idx" ON "DoctorConsultation"("patientId", "createdAt" DESC);
CREATE INDEX "DoctorConsultation_doctorProfileId_status_createdAt_idx" ON "DoctorConsultation"("doctorProfileId", "status", "createdAt" DESC);
CREATE INDEX "DoctorConsultation_status_expiresAt_idx" ON "DoctorConsultation"("status", "expiresAt");

CREATE TABLE "ConsultationPayment" (
  "id" TEXT NOT NULL,
  "consultationId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "providerCode" VARCHAR(40) NOT NULL,
  "providerOrderReference" TEXT,
  "providerPaymentReference" TEXT,
  "amountPaise" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "status" "ConsultationPaymentStatus" NOT NULL DEFAULT 'PENDING',
  "authorizedAt" TIMESTAMPTZ(3),
  "capturedAt" TIMESTAMPTZ(3),
  "voidedAt" TIMESTAMPTZ(3),
  "refundedAt" TIMESTAMPTZ(3),
  "lastProviderEventId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ConsultationPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationPayment_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "DoctorConsultation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationPayment_amountPaise_check" CHECK ("amountPaise" >= 0)
);
CREATE UNIQUE INDEX "ConsultationPayment_idempotencyKey_key" ON "ConsultationPayment"("idempotencyKey");
CREATE UNIQUE INDEX "ConsultationPayment_providerOrderReference_key" ON "ConsultationPayment"("providerOrderReference");
CREATE UNIQUE INDEX "ConsultationPayment_providerPaymentReference_key" ON "ConsultationPayment"("providerPaymentReference");
CREATE UNIQUE INDEX "ConsultationPayment_lastProviderEventId_key" ON "ConsultationPayment"("lastProviderEventId");
CREATE INDEX "ConsultationPayment_consultationId_status_idx" ON "ConsultationPayment"("consultationId", "status");

CREATE TABLE "ConsultationLedgerEntry" (
  "id" TEXT NOT NULL,
  "consultationId" TEXT NOT NULL,
  "transactionGroupId" VARCHAR(100) NOT NULL,
  "accountCode" VARCHAR(48) NOT NULL,
  "direction" "ConsultationLedgerDirection" NOT NULL,
  "entryType" "ConsultationLedgerEntryType" NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
  "idempotencyKey" TEXT NOT NULL,
  "providerReference" VARCHAR(160),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultationLedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationLedgerEntry_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "DoctorConsultation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationLedgerEntry_amountPaise_check" CHECK ("amountPaise" > 0)
);
CREATE UNIQUE INDEX "ConsultationLedgerEntry_idempotencyKey_key" ON "ConsultationLedgerEntry"("idempotencyKey");
CREATE INDEX "ConsultationLedgerEntry_consultationId_createdAt_idx" ON "ConsultationLedgerEntry"("consultationId", "createdAt");
CREATE INDEX "ConsultationLedgerEntry_transactionGroupId_idx" ON "ConsultationLedgerEntry"("transactionGroupId");
CREATE INDEX "ConsultationLedgerEntry_accountCode_createdAt_idx" ON "ConsultationLedgerEntry"("accountCode", "createdAt");

CREATE TABLE "ConsultationEvent" (
  "id" TEXT NOT NULL,
  "consultationId" TEXT NOT NULL,
  "eventType" VARCHAR(64) NOT NULL,
  "providerEventId" TEXT,
  "actorUserId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultationEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationEvent_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "DoctorConsultation"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ConsultationEvent_providerEventId_key" ON "ConsultationEvent"("providerEventId");
CREATE INDEX "ConsultationEvent_consultationId_createdAt_idx" ON "ConsultationEvent"("consultationId", "createdAt");
CREATE INDEX "ConsultationEvent_eventType_createdAt_idx" ON "ConsultationEvent"("eventType", "createdAt");

CREATE TABLE "ConsultationPrescription" (
  "id" TEXT NOT NULL,
  "consultationId" TEXT NOT NULL,
  "status" "PrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
  "diagnosis" TEXT,
  "clinicalNotes" TEXT,
  "advice" TEXT,
  "followUpInstructions" TEXT,
  "followUpDays" INTEGER,
  "pdfStorageKey" TEXT,
  "finalizedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ConsultationPrescription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationPrescription_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "DoctorConsultation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationPrescription_followUpDays_check"
    CHECK ("followUpDays" IS NULL OR "followUpDays" BETWEEN 0 AND 7)
);
CREATE UNIQUE INDEX "ConsultationPrescription_consultationId_key" ON "ConsultationPrescription"("consultationId");
CREATE INDEX "ConsultationPrescription_status_finalizedAt_idx" ON "ConsultationPrescription"("status", "finalizedAt");

CREATE TABLE "ConsultationPrescriptionItem" (
  "id" TEXT NOT NULL,
  "prescriptionId" TEXT NOT NULL,
  "itemType" "PrescriptionItemType" NOT NULL,
  "catalogItemId" TEXT,
  "displayName" VARCHAR(240) NOT NULL,
  "dosage" TEXT,
  "route" TEXT,
  "frequency" TEXT,
  "durationDays" INTEGER,
  "instructions" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultationPrescriptionItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationPrescriptionItem_prescriptionId_fkey"
    FOREIGN KEY ("prescriptionId") REFERENCES "ConsultationPrescription"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationPrescriptionItem_durationDays_check"
    CHECK ("durationDays" IS NULL OR "durationDays" >= 0)
);
CREATE INDEX "ConsultationPrescriptionItem_prescriptionId_sortOrder_idx"
  ON "ConsultationPrescriptionItem"("prescriptionId", "sortOrder");
CREATE INDEX "ConsultationPrescriptionItem_itemType_catalogItemId_idx"
  ON "ConsultationPrescriptionItem"("itemType", "catalogItemId");

CREATE TABLE "ConsultationFollowUpAccess" (
  "id" TEXT NOT NULL,
  "consultationId" TEXT NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultationFollowUpAccess_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationFollowUpAccess_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "DoctorConsultation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultationFollowUpAccess_time_check" CHECK ("expiresAt" > "startsAt")
);
CREATE UNIQUE INDEX "ConsultationFollowUpAccess_consultationId_key" ON "ConsultationFollowUpAccess"("consultationId");
CREATE INDEX "ConsultationFollowUpAccess_expiresAt_isEnabled_idx" ON "ConsultationFollowUpAccess"("expiresAt", "isEnabled");

CREATE TABLE "ConsultationOutboxEvent" (
  "id" TEXT NOT NULL,
  "dedupeKey" VARCHAR(180) NOT NULL,
  "aggregateType" VARCHAR(48) NOT NULL,
  "aggregateId" VARCHAR(100) NOT NULL,
  "eventType" VARCHAR(64) NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "ConsultationOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ConsultationOutboxEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultationOutboxEvent_attempts_check" CHECK ("attempts" >= 0)
);
CREATE UNIQUE INDEX "ConsultationOutboxEvent_dedupeKey_key" ON "ConsultationOutboxEvent"("dedupeKey");
CREATE INDEX "ConsultationOutboxEvent_status_availableAt_idx" ON "ConsultationOutboxEvent"("status", "availableAt");
CREATE INDEX "ConsultationOutboxEvent_aggregateType_aggregateId_idx"
  ON "ConsultationOutboxEvent"("aggregateType", "aggregateId");
