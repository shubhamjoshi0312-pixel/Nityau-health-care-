-- Additive, append-only custody ledger. Existing sample rows and eventHistoryJson are preserved.
CREATE TABLE "LabSampleCustodyEvent" (
  "id" TEXT NOT NULL,
  "labSampleTrackingId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "fromStatus" "LabSampleStatus",
  "toStatus" "LabSampleStatus",
  "actorUserId" TEXT NOT NULL,
  "actorRole" TEXT NOT NULL,
  "barcode" TEXT,
  "scanMethod" TEXT,
  "specimenCondition" TEXT,
  "exceptionCode" TEXT,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabSampleCustodyEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabSampleCustodyEvent_labSampleTrackingId_fkey"
    FOREIGN KEY ("labSampleTrackingId") REFERENCES "LabSampleTracking"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "LabSampleCustodyEvent_labSampleTrackingId_occurredAt_idx"
  ON "LabSampleCustodyEvent"("labSampleTrackingId", "occurredAt");
CREATE INDEX "LabSampleCustodyEvent_actorUserId_occurredAt_idx"
  ON "LabSampleCustodyEvent"("actorUserId", "occurredAt");
CREATE INDEX "LabSampleCustodyEvent_barcode_occurredAt_idx"
  ON "LabSampleCustodyEvent"("barcode", "occurredAt");
