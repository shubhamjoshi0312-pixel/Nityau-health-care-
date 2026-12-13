# Staging Prisma Migration Runbook

This runbook is for the owner-operated GitHub Actions workflow
`.github/workflows/staging-prisma-migrate.yml`. It applies migrations to the
Neon staging database only; it is not a production deployment procedure.

## Before running

- Confirm the workflow is enabled and run it from the repository's `main`
  branch after the workflow change has been merged.
- The workflow checks out `staging/render-free-backend` explicitly so the
  Prisma schema and migration files match the staging backend branch.
- In the GitHub Actions manual run form, select `staging`, enter the exact
  database name (for example `neondb` only if that is the verified target),
  and type `APPLY_STAGING_MIGRATIONS`.
- The GitHub `staging` environment must have the direct, non-pooled,
  TLS-enforced `STAGING_DIRECT_DATABASE_URL` secret and the matching
  `STAGING_EXPECTED_DB_HOST` variable. Never paste either value into logs,
  issues, pull requests, or chat.

## Migrations verified by the workflow

1. `20261022000000_phase8b_real_backend_foundation`
2. `20261023000000_phase10e_postgres_concurrency_indexes`
3. `20261115000000_cp4_homecare_booking_active_unique_index`
4. `20261119000000_cp45_partner_service_marketplace`
5. `20261208020000_cp46_marketplace_audit_columns`
6. `20261209000000_medical_records_google_drive`
7. `20261213000000_lab_dual_fulfillment`
8. `20261214000000_lab_clinical_specimen_review`

The workflow performs database identity and read-only preflight checks,
validates the Prisma schema, runs `prisma migrate deploy`, then checks that
all eight migrations are recorded as finished and the required extension is
active. Do not bypass a failed preflight or manually execute migration SQL.

## After a successful run

- Confirm `prisma migrate status` reports the database is up to date.
- Independently verify the CP46 columns, LabClinicalReview table and columns, and Medical Records tables exist.
- Deploy the staging backend only after the migration is successful.
- Keep Google Drive uploads and real patient documents disabled until the
  Super Admin configures valid OAuth credentials and token encryption, and
  access-control tests pass.
