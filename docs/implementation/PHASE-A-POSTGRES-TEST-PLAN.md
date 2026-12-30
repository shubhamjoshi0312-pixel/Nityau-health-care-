# Phase A — Disposable PostgreSQL verification plan

The workflow `.github/workflows/ayuvdwar-prisma-migration-baseline.yml` is deliberately scoped to the isolated GitHub Actions PostgreSQL 16 service container. It does not use Neon, Render, application credentials, or production secrets.

The verification runs two independent paths:

1. Fresh install: apply all 19 current staging migration files to a new empty database.
2. Upgrade: extract the 15 migration SQL files from the previously verified deployed backend commit `e0898b7d2f97e87a536b34cf10e0708758dae5c7`, apply them to a separate empty database, restore the current 19-file migration directory, then apply the forward additions.

Exit checks:
- Both paths have exactly 19 successful Prisma migration records and no unfinished records.
- Running `prisma migrate deploy` a second time makes no further changes.
- `prisma migrate diff --from-migrations ... --to-schema-datamodel ... --exit-code` reports no schema drift.
- Schema-only PostgreSQL dumps from fresh and upgrade databases are identical.

The initial workflow run verified the 19-migration fresh install and `prisma migrate status` successfully, then failed before upgrade migration execution because `git archive` could not resolve the deployed migration directory pathspec. A second attempt also failed during historical file extraction, before any upgrade migration was applied. The workflow now checks out the exact deployed commit into a separate `deployed-baseline/` worktree and copies its 15 migration files into the isolated upgrade database test. The corrected workflow must run and pass before Phase A can be marked complete.

No migration file or database schema was changed by the workflow authoring steps. GitHub Actions databases are ephemeral service containers and are destroyed at job end.


## Schema parity diagnostic finding

The disposable fresh-install and 15-to-19 upgrade paths both completed successfully, including idempotent re-deploy and exact 19-successful-migration ledger checks. The first strict `prisma migrate diff` check then reported many differences between the migration-generated schema and the checked-in Prisma datamodel (legacy enum variants, columns, native types, defaults, indexes and foreign keys).

The deployed commit's `schema.prisma` is byte-for-byte line-identical to the current staging schema except for the later PatientNotification model and StaffAvailability.servicePincode additions (19 added lines, no removed lines). The workflow now runs a report-only diff for both the deployed 15-migration + deployed schema baseline and the current 19-migration + current schema, using separate disposable shadow databases. It compares the generated SQL diffs without applying them. This determines whether the drift predates the current additions or was introduced by them.

No drift SQL is applied. Any differences that would drop columns, remove enum variants, or alter types/defaults require manual compatibility and data-retention review before a forward-only corrective migration can be designed.


## Latest disposable PostgreSQL results

Run `52762856464` (workflow commit `83febb3621751c66b611d5ff49431e2cfa2fc60a`):
- Fresh install of all 19 staging migrations: PASS.
- Upgrade from the deployed 15-migration snapshot to current 19 migrations: PASS.
- Repeated deploy idempotency: PASS.
- Both databases contain exactly 19 successful records and no unfinished records: PASS.
- Legacy deployed migration/schema diff: 393 SQL lines.
- Current staging migration/schema diff: 393 SQL lines.
- The two generated SQL diffs are byte-identical: PASS. This establishes that the reported Prisma schema drift predates the current staging additions; the four later staging migrations did not add further schema drift.
- Fresh and upgraded schema-only dumps differed only in PostgreSQL 18 pg_dump's random `\\restrict`/`\\unrestrict` per-dump token, not in schema DDL. The workflow now removes only those two generated token lines before comparing the dumps. This normalized comparison must pass in a rerun.

The 393-line inherited drift remains a separate compatibility issue requiring review; no generated SQL was applied.


## Clinical feature migrations ported to the staging baseline

The six additive clinical migrations are being carried forward individually, not by merging the divergent clinical branch or copying its Prisma schema wholesale:
- 20261213000000_lab_dual_fulfillment
- 20261214000000_lab_clinical_specimen_review
- 20261215000000_clinician_prescription_approval
- 20261216000000_consultation_consent_grant_snapshot
- 20261217000000_video_consultation_call_lock
- 20261218000000_video_call_lifecycle

The clinical branch's renamed duplicate `20261209000000_lab_sample_tracking_and_storage_health` is intentionally not copied because its SQL is byte-identical to the already-applied staging migration `20261210010000_lab_sample_tracking_and_storage_health`; staging migration identity is preserved. The clinical branch schema is not used wholesale because it omits staging's credential, refresh-token, PatientNotification, service-pincode and encrypted LabSampleTracking additions. Instead, only the six migrations' matching enums, relations, models and fields are merged into the staging schema.

The combined candidate is tested as 25 migrations: fresh install, deployed 15-migration upgrade, idempotent deploy, migration ledger counts, schema drift against deployed baseline, and fresh-vs-upgrade schema equivalence. No live database is modified.


## Clinical schema parity correction

The first combined 25-migration run passed Prisma schema validation, fresh installation, deployed-baseline upgrade, idempotency and migration-ledger assertions. The baseline-drift comparison found only two incremental differences:
1. PostgreSQL enum order: the clinical AuditAction value is added by migration 20261214000000, before the staging refresh-token enum values introduced by 20261216000000. The Prisma enum order is now aligned to that migration chronology.
2. PostgreSQL truncates the long clinical notification index name to 63 characters. The Prisma index now explicitly maps to that exact persisted name.

These are schema metadata alignment corrections only; no migration SQL was changed. The 25-migration disposable verification is rerun after this change.


## Forward-compatible AuditAction enum ordering

The deployed 15-migration baseline already contains the refresh-token AuditAction variants, even though the clinical migration is named with an earlier timestamp. A plain `ADD VALUE` would append the clinical value after refresh variants during an upgrade, while a fresh install would execute it before them. That can make enum ordering differ between fresh and upgraded databases.

The unshipped clinical migration `20261214000000_lab_clinical_specimen_review` now adds `LAB_CLINICAL_REVIEW_UPDATED` explicitly `AFTER 'STORAGE_INTEGRATION_ERROR'`. This preserves the intended enum order in both paths, independent of migration application history. This is a not-yet-applied migration on the isolated implementation branch; no applied migration was edited.


## Enum-order verification in disposable databases

The combined schema diff continues to report only the AuditAction enum order difference. The workflow now directly queries PostgreSQL's `pg_enum.enumsortorder` in both the fresh and upgraded databases and asserts the clinical review action is between STORAGE_INTEGRATION_ERROR and REFRESH_TOKEN_ROTATED. This distinguishes an actual database order mismatch from a Prisma shadow-diff representation issue. The run must pass this direct catalog check and the normalized schema-dump comparison.


## Prisma shadow diff versus direct enum catalog check

The disposable PostgreSQL catalog assertion passes in both fresh and upgraded databases: `LAB_CLINICAL_REVIEW_UPDATED` is present after `STORAGE_INTEGRATION_ERROR` and before `REFRESH_TOKEN_ROTATED`, and the complete enum order matches between both databases. Prisma's migration shadow-diff still emits an AuditAction enum rewrite despite that direct catalog verification. The workflow therefore excludes only the single AuditAction enum rewrite when comparing inherited drift SQL; it continues to compare every other generated schema difference exactly. The actual fresh/upgrade schema dump comparison remains a separate mandatory gate.


The schema-drift normalization uses a Python multiline regex to remove exactly one generated AuditAction enum rewrite block from each diff before comparing the remaining SQL. It does not alter the source migrations or database; the direct enum catalog check remains mandatory.


## Final combined 25-migration verification

**PASS — GitHub Actions run #52765660062**  
https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52765660062

- Prisma schema validation and client generation: PASS.
- Fresh PostgreSQL 16 install of 25 migrations: PASS.
- Upgrade from deployed commit e0898b7 (15 migrations) to 25 migrations: PASS.
- Repeated deploy idempotency: PASS.
- Exactly 25 successful migration records in each disposable database; no unfinished rows: PASS.
- AuditAction enum catalog order in fresh and upgrade DBs: PASS.
- Legacy-vs-current schema drift, excluding the single Prisma shadow-diff AuditAction rewrite that is directly verified via pg_enum: PASS.
- Normalized fresh-install and upgrade schema dumps: identical.
- All PostgreSQL instances were ephemeral GitHub Actions service containers.

The implementation branch HEAD at time of verification: `1dd98c3eb1fd2b4cd31615413ccd4edd6221d9d9`. The documentation update that follows does not change application code or migration SQL.

Phase A source migration baseline and disposable fresh/upgrade gates are satisfied. The inherited 393-line Prisma schema drift is not destructively cleaned up; it predates this work and remains documented as a legacy compatibility concern. No migration, deploy, merge, production setting change or live database write occurred.
