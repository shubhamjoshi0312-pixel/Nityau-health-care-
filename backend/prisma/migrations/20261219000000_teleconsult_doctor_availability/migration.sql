CREATE TABLE "TeleconsultDoctorSettings" (
  "id" TEXT NOT NULL,
  "partnerProfileId" TEXT NOT NULL,
  "videoFeePaise" INTEGER NOT NULL DEFAULT 0,
  "audioFeePaise" INTEGER NOT NULL DEFAULT 0,
  "acceptingLiveCalls" BOOLEAN NOT NULL DEFAULT FALSE,
  "lastSeenAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "TeleconsultDoctorSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeleconsultDoctorSettings_partnerProfileId_fkey"
    FOREIGN KEY ("partnerProfileId") REFERENCES "PartnerProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TeleconsultDoctorSettings_videoFeePaise_check"
    CHECK ("videoFeePaise" >= 0),
  CONSTRAINT "TeleconsultDoctorSettings_audioFeePaise_check"
    CHECK ("audioFeePaise" >= 0)
);

CREATE UNIQUE INDEX "TeleconsultDoctorSettings_partnerProfileId_key"
  ON "TeleconsultDoctorSettings"("partnerProfileId");
CREATE INDEX "TeleconsultDoctorSettings_acceptingLiveCalls_lastSeenAt_idx"
  ON "TeleconsultDoctorSettings"("acceptingLiveCalls", "lastSeenAt");
