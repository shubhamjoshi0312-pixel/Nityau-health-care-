ALTER TABLE "PartnerProfile" ADD COLUMN IF NOT EXISTS "weeklyScheduleJson" TEXT;
ALTER TABLE "LabSampleTracking" ADD COLUMN IF NOT EXISTS "collectorMobileEncrypted" TEXT;
