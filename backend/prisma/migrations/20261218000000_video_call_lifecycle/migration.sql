-- Persist video-call lifecycle separately from the clinical encounter lifecycle.
CREATE TYPE "VideoConsultationCallStatus" AS ENUM ('REQUESTED', 'ACCEPTED', 'ENDED', 'CANCELLED', 'REJECTED');

ALTER TABLE "ConsultationEncounter"
ADD COLUMN "videoCallStatus" "VideoConsultationCallStatus" NOT NULL DEFAULT 'REQUESTED';

-- Existing active locks represent accepted calls; existing unlocked video encounters
-- remain pending because their previous call-ending state cannot be inferred safely.
UPDATE "ConsultationEncounter" AS encounter
SET "videoCallStatus" = 'ACCEPTED'
WHERE encounter."mode" = 'VIDEO'
  AND EXISTS (
    SELECT 1 FROM "VideoConsultationCallLock" AS call_lock
    WHERE call_lock."encounterId" = encounter."id"
  );
