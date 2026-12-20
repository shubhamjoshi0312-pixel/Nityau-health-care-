-- Additive foundation for authenticated patient approval of home-care shift start/end.
-- Existing attendance OTP columns and routes are intentionally retained during client migration.
-- Legacy care tasks keep NULL policy fields and therefore require explicit review; no old task
-- is silently classified as required or optional by this migration.

CREATE TYPE "HomeCareShiftApprovalAction" AS ENUM ('START', 'END');
CREATE TYPE "HomeCareShiftApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED');

ALTER TABLE "HomeCareAssignment"
  ADD COLUMN "taskPolicyVersion" TEXT;

ALTER TABLE "HomeCareCareTask"
  ADD COLUMN "policyVersion" TEXT,
  ADD COLUMN "isRequired" BOOLEAN,
  ADD COLUMN "clinicalReviewedAt" TIMESTAMP(3),
  ADD COLUMN "clinicalReviewedByUserId" TEXT;

ALTER TABLE "HomeCareCareTask"
  ADD CONSTRAINT "HomeCareCareTask_clinicalReviewedByUserId_fkey"
  FOREIGN KEY ("clinicalReviewedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "HomeCareShiftApprovalRequest" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "patientUserId" TEXT NOT NULL,
  "staffUserId" TEXT NOT NULL,
  "action" "HomeCareShiftApprovalAction" NOT NULL,
  "status" "HomeCareShiftApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "requestHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "decidedAt" TIMESTAMP(3),
  "decidedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HomeCareShiftApprovalRequest_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "HomeCareShiftApprovalRequest"
  ADD CONSTRAINT "HomeCareShiftApprovalRequest_assignmentId_fkey"
  FOREIGN KEY ("assignmentId") REFERENCES "HomeCareAssignment"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "HomeCareShiftApprovalRequest_patientUserId_fkey"
  FOREIGN KEY ("patientUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "HomeCareShiftApprovalRequest_staffUserId_fkey"
  FOREIGN KEY ("staffUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "HomeCareShiftApprovalRequest_decidedByUserId_fkey"
  FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "HomeCareShiftApprovalRequest_requestHash_key"
  ON "HomeCareShiftApprovalRequest"("requestHash");
CREATE INDEX "HomeCareShiftApprovalRequest_assignmentId_action_status_idx"
  ON "HomeCareShiftApprovalRequest"("assignmentId", "action", "status");
CREATE INDEX "HomeCareShiftApprovalRequest_patientUserId_status_expiresAt_idx"
  ON "HomeCareShiftApprovalRequest"("patientUserId", "status", "expiresAt");
CREATE INDEX "HomeCareShiftApprovalRequest_staffUserId_createdAt_idx"
  ON "HomeCareShiftApprovalRequest"("staffUserId", "createdAt");

-- At most one live request for a given assignment/action. Expired/rejected/cancelled
-- requests remain auditable and do not block a later request.
CREATE UNIQUE INDEX "HomeCareShiftApprovalRequest_one_pending_per_assignment_action"
  ON "HomeCareShiftApprovalRequest"("assignmentId", "action")
  WHERE "status" = 'PENDING';

CREATE INDEX "HomeCareCareTask_clinicalReviewedByUserId_idx"
  ON "HomeCareCareTask"("clinicalReviewedByUserId");
