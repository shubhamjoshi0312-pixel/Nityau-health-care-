-- Bind every consultation to the exact consent grant that was active at encounter start.
-- Existing encounters intentionally remain NULL and cannot be issued retroactively:
-- a fresh consultation must be created after the patient grants consent again.
ALTER TABLE "ConsultationEncounter"
  ADD COLUMN "consentGrantedAtSnapshot" TIMESTAMPTZ(3);
