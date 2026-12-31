# AYUVDWAR Phase A — Canonical Migration Baseline

**Prepared:** 2026-12-30  
**Status:** Baseline evidence captured; migration changes intentionally blocked pending full-chain verification.

## Working branch

- Branch: `implementation/ayuvdwar-phase-a-baseline`
- Based on: `verify/commission-effective-window-staging`
- Backend deployed commit previously verified: `e0898b7d2f97e87a536b34cf10e0708758dae5c7`
- Deployed Backend migration tree contains 15 SQL files; all 15 previously verified against successful live staging migration checksums.
- Live staging migration table: 21 records; 19 successful, 2 rolled back, 0 unfinished, 0 unresolved failed.
- Live staging application tables: 39.
- No database write or migration was performed for this baseline.

## Current staging branch evidence

The current staging branch contains the following source files:

| Migration | Source SHA (Git blob) | Source behavior |
|---|---|---|
| 20261208000000_medical_records_and_google_drive_storage | 0b477676da527d179ed50847089c0add15ff42da | Empty compatibility migration; historical migration 20261209000000 creates these objects |
| 20261208010000_google_drive_oauth_one_time_state | 7054cfb94402ff6c9c7ec621ff56d8fd817da60a | Empty compatibility migration; nonce table already created by historical migration |
| 20261212000000_staff_availability_service_pincode | 522dddc815fbd820cce2f72d0cf4a2b470e73689 | Adds nullable StaffAvailability.servicePincode and matching index |
| 20261218000000_patient_notification_inbox | d65a797fc7309894861d48ab69d9f9e5b872ca90 | Creates PatientNotification and unique/index constraints |

The historical `20261209000000_medical_records_google_drive` migration exists in the current staging branch and creates the Medical Records and Google Drive objects.

Current staging Prisma schema blob SHA:
`985f53b5650018dae9d4d3cac71e2e855a97e5ce`.

## Main branch differences confirmed

- Main has a non-empty DDL implementation for `20261208000000_medical_records_and_google_drive_storage`.
- Main has a non-empty DDL implementation for `20261208010000_google_drive_oauth_one_time_state`.
- Main has `20261218000000_patient_notification_inbox`.
- Main does not contain `20261212000000_staff_availability_service_pincode`.
- Main schema blob SHA: `a8625f3f63c9ef63b867ffc43ed78bb78f5ae679`.

This is a material migration-history divergence. The Main DDL files must not be copied over the staging no-op compatibility files without reconstructing the full migration ordering and verifying whether the historical DDL already created the same objects.

## Release and migration guardrails

1. Do not edit an already-applied migration.
2. Do not update or delete rows in `_prisma_migrations` to conceal drift.
3. Do not run `prisma migrate deploy`, `migrate resolve`, or any schema-changing SQL without separate explicit authorization.
4. Do not merge the clinical feature branch directly; its migration history is divergent.
5. First run the full migration chain on disposable PostgreSQL, both from an empty database and from a representative existing schema.
6. Verify Prisma schema, generated client, live schema and migration checksums after the test.
7. Production mapping, backup and restore evidence are prerequisites for any production migration.

## Pending Phase A work

- Capture exact current branch HEAD commit and complete migration directory inventory.
- Reconcile all migration names and checksums across deployed commit, current staging branch, Main and clinical feature branch.
- Verify the complete historical chain, including the 20261209000000 migration and any prior baseline migrations.
- Prepare disposable PostgreSQL fresh-install and upgrade tests.
- Confirm production database mapping without reading or exposing secret values.

**No runtime tests were executed while preparing this document.**


## Current schema reconciliation checkpoint — 2026-12-31

The original migration SQL has now been mapped against the residual 326-line diagnostic diff. High-risk differences include password and refund defaults, commission scope default, booking financial defaults, updatedAt defaults, CP45 timestamp precision, bounded VARCHAR lengths, reserve-account key typing, and eight original indexes whose column sets had been changed in the candidate model. A schema-only correction has been prepared; see [PHASE-A-SCHEMA-RECONCILIATION-MATRIX.md](./PHASE-A-SCHEMA-RECONCILIATION-MATRIX.md).

The schema correction still requires Prisma validation and fresh/upgrade disposable PostgreSQL comparison. No diagnostic SQL was applied. No live database, migration ledger, deployment, or production configuration was changed. Phase A remains blocked.
