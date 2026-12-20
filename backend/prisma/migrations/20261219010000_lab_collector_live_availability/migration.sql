-- Live availability for approved lab phlebotomists.
-- ONLINE/BUSY state is heartbeat-gated by the API; stale heartbeats are treated as OFFLINE.
CREATE TYPE "LabCollectorLiveStatus" AS ENUM ('ONLINE', 'BUSY', 'OFFLINE');

CREATE TABLE "LabCollectorAvailability" (
  "id" TEXT NOT NULL,
  "staffMembershipId" TEXT NOT NULL,
  "status" "LabCollectorLiveStatus" NOT NULL DEFAULT 'OFFLINE',
  "servicePinCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "serviceRadiusKm" INTEGER NOT NULL DEFAULT 10,
  "etaMinutes" INTEGER,
  "availableAt" TIMESTAMPTZ(3),
  "lastHeartbeatAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LabCollectorAvailability_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabCollectorAvailability_staffMembershipId_fkey"
    FOREIGN KEY ("staffMembershipId") REFERENCES "LabPartnerStaff"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LabCollectorAvailability_serviceRadiusKm_check"
    CHECK ("serviceRadiusKm" BETWEEN 1 AND 100),
  CONSTRAINT "LabCollectorAvailability_etaMinutes_check"
    CHECK ("etaMinutes" IS NULL OR "etaMinutes" BETWEEN 1 AND 240)
);

CREATE UNIQUE INDEX "LabCollectorAvailability_staffMembershipId_key"
  ON "LabCollectorAvailability"("staffMembershipId");
CREATE INDEX "LabCollectorAvailability_status_lastHeartbeatAt_idx"
  ON "LabCollectorAvailability"("status", "lastHeartbeatAt");
CREATE INDEX "LabCollectorAvailability_servicePinCodes_idx"
  ON "LabCollectorAvailability" USING GIN ("servicePinCodes");
