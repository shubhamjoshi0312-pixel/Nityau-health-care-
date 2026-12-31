-- Shared, pseudonymous rolling-window authentication rate-limit attempts.
CREATE TABLE "AuthRateLimitAttempt" (
    "id" TEXT NOT NULL,
    "bucketKey" VARCHAR(64) NOT NULL,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuthRateLimitAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuthRateLimitAttempt_bucket_attempted_idx"
ON "AuthRateLimitAttempt"("bucketKey", "attemptedAt");

CREATE INDEX "AuthRateLimitAttempt_attempted_idx"
ON "AuthRateLimitAttempt"("attemptedAt");
