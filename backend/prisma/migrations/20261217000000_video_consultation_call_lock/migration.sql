-- A dedicated row with a unique doctorUserId serializes call acceptance.
-- It is intentionally empty on deployment; no existing clinical records are changed.
CREATE TABLE "VideoConsultationCallLock" (
  "id" TEXT NOT NULL,
  "doctorUserId" TEXT NOT NULL,
  "encounterId" TEXT NOT NULL,
  "acceptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoConsultationCallLock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VideoConsultationCallLock_doctorUserId_key"
  ON "VideoConsultationCallLock"("doctorUserId");
CREATE UNIQUE INDEX "VideoConsultationCallLock_encounterId_key"
  ON "VideoConsultationCallLock"("encounterId");
CREATE INDEX "VideoConsultationCallLock_acceptedAt_idx"
  ON "VideoConsultationCallLock"("acceptedAt");

ALTER TABLE "VideoConsultationCallLock"
  ADD CONSTRAINT "VideoConsultationCallLock_doctorUserId_fkey"
  FOREIGN KEY ("doctorUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VideoConsultationCallLock"
  ADD CONSTRAINT "VideoConsultationCallLock_encounterId_fkey"
  FOREIGN KEY ("encounterId") REFERENCES "ConsultationEncounter"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
