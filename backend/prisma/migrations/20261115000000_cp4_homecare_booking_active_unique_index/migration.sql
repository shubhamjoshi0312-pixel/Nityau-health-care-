-- =============================================================================
-- NityaAyu Healthcare — Checkpoint 4 (FIND-CP4-004) Additive PostgreSQL Migration
-- =============================================================================
-- Forward-only, non-destructive partial unique index on "HomeCareBooking" to
-- prevent duplicate active home-care bookings for the same patient, serviceDate,
-- shiftType, and serviceType at the database engine level.
--
-- Active booking statuses enforced by the partial index predicate:
--   - 'PENDING_ASSIGNMENT'
--   - 'ASSIGNED'
--   - 'IN_PROGRESS'
--
-- Terminal statuses excluded from the partial index predicate so a patient can
-- book a new shift after a prior booking is cancelled or completed:
--   - 'CANCELLED'
--   - 'COMPLETED'
--
-- PRE-DEPLOYMENT DUPLICATE DETECTION QUERY (Run read-only before applying):
--   SELECT "patientUserId", "serviceDate", "shiftType", "serviceType", COUNT(*) AS active_count
--   FROM "HomeCareBooking"
--   WHERE "status" IN ('PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS')
--   GROUP BY "patientUserId", "serviceDate", "shiftType", "serviceType"
--   HAVING COUNT(*) > 1;
--
-- SAFETY POLICY:
--   1. Never automatically delete or modify existing patient booking rows.
--   2. If any duplicate active bookings exist in the target database, abort
--      the migration immediately and require manual clinical operations review
--      and explicit approval before data cleanup.
-- =============================================================================

DO $$
DECLARE
    duplicate_group_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO duplicate_group_count
    FROM (
        SELECT "patientUserId", "serviceDate", "shiftType", "serviceType"
        FROM "HomeCareBooking"
        WHERE "status" IN ('PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS')
        GROUP BY "patientUserId", "serviceDate", "shiftType", "serviceType"
        HAVING COUNT(*) > 1
    ) AS duplicate_active_bookings;

    IF duplicate_group_count > 0 THEN
        RAISE EXCEPTION 'FIND-CP4-004 Migration Aborted: Found % group(s) of duplicate active HomeCareBooking records. Automated row removal is prohibited; manual review and approval required before applying HomeCareBooking_active_patient_date_shift_service_key.', duplicate_group_count;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "HomeCareBooking_active_patient_date_shift_service_key"
ON "HomeCareBooking"("patientUserId", "serviceDate", "shiftType", "serviceType")
WHERE "status" IN ('PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS');
