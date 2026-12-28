CREATE TABLE "PatientNotification" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" VARCHAR(64) NOT NULL,
  "titleHi" VARCHAR(180) NOT NULL,
  "titleEn" VARCHAR(180) NOT NULL,
  "bodyHi" VARCHAR(600) NOT NULL,
  "bodyEn" VARCHAR(600) NOT NULL,
  "targetType" VARCHAR(40),
  "targetId" TEXT,
  "dedupeKey" VARCHAR(180) NOT NULL,
  "readAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatientNotification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientNotification_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PatientNotification_dedupeKey_key"
  ON "PatientNotification"("dedupeKey");
CREATE INDEX "PatientNotification_userId_createdAt_idx"
  ON "PatientNotification"("userId", "createdAt" DESC);
CREATE INDEX "PatientNotification_userId_readAt_createdAt_idx"
  ON "PatientNotification"("userId", "readAt", "createdAt" DESC);
