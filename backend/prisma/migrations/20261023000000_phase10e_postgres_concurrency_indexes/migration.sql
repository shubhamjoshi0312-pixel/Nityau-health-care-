-- =============================================================================
-- NityaAyu Healthcare — Phase 10E/10F Additive PostgreSQL Concurrency Migration
-- =============================================================================
-- Forward-only, non-destructive partial unique indexes on "HomeCareAssignment".
--
-- Active assignment statuses verified across the codebase:
--   - 'OFFERED'     (created by HomeCareAssignmentService.createAssignment)
--   - 'ACCEPTED'    (transitioned by HomeCareAssignmentService.acceptAssignment)
--   - 'IN_PROGRESS' (transitioned by HomeCareAttendanceService.verifyStartOtp)
--
-- Terminal / non-active statuses excluded from the partial index predicate so
-- rejected or cancelled offers release the booking and staff availability slot:
--   - 'REJECTED'    (releases both bookingId and availabilityId)
--   - 'CANCELLED'   (releases availabilityId when booking is cancelled)
--   - 'COMPLETED'   (shift finished; StaffAvailability.status remains 'ASSIGNED')
--
-- PRE-DEPLOYMENT REQUIREMENT (Run read-only against target DB before applying):
--   1. Check for duplicate active assignments per booking:
--      SELECT "bookingId", COUNT(*) AS active_count
--      FROM "HomeCareAssignment"
--      WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS')
--      GROUP BY "bookingId"
--      HAVING COUNT(*) > 1;
--
--   2. Check for duplicate active assignments per staff availability slot:
--      SELECT "availabilityId", COUNT(*) AS active_count
--      FROM "HomeCareAssignment"
--      WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS')
--      GROUP BY "availabilityId"
--      HAVING COUNT(*) > 1;
-- =============================================================================

-- 1. Enforce at most one active assignment per home-care booking
CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareAssignment_active_bookingId_key"
ON "HomeCareAssignment"("bookingId")
WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS');

-- 2. Enforce at most one active assignment per staff availability slot
CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareAssignment_active_availabilityId_key"
ON "HomeCareAssignment"("availabilityId")
WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS');
