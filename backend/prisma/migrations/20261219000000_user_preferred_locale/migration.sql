-- Add a shared language preference for patient, partner, and admin accounts.
-- Existing patient.preferredLanguage remains intact for backwards compatibility.
ALTER TABLE "User"
ADD COLUMN "preferredLocale" VARCHAR(20) NOT NULL DEFAULT 'hi-IN';
