# AYUVDWAR Phase A — Branch Migration Matrix

Prepared: 2026-12-30
Working branch: implementation/ayuvdwar-phase-a-baseline
Scope: Read-only Git tree inspection. No database access, migration execution or schema changes.

## Exact branch heads
| Ref | Commit |
|---|---|
| implementation/ayuvdwar-phase-a-baseline | 3f82fa2c125f19e04c6b994db030c6b589c93bd9 |
| verify/commission-effective-window-staging | d5c8b771dd2dcb6b469d6283e19b32f5ad4cbf15 |
| main | fef0706e94c6789b3550d7239e5e5cb8424918ff |
| feat/post-consultation-prescription-approval | b9a027e33b63d830da024b5873bff35d45808488 |
| Previously verified deployed Backend | e0898b7d2f97e87a536b34cf10e0708758dae5c7 |

## Migration SQL file counts
| Ref | Files |
|---|---:|
| Working branch / staging | 19 |
| Main | 11 |
| Clinical feature branch | 14 |
| Previously verified deployed Backend commit | 15 |

All four branch trees and the deployed commit tree were read recursively and were not truncated.

## Staging entries absent by same migration name in clinical branch
- 20261208020000_cp46_marketplace_audit_columns
- 20261209000000_medical_records_google_drive
- 20261210000000_lab_test_selection_drafts
- 20261210010000_lab_sample_tracking_and_storage_health (same blob content exists in clinical under a different name)
- 20261212000000_staff_availability_service_pincode
- 20261216000000_secure_refresh_token_rotation
- 20261216010000_allow_unset_settlement_eligibility
- 20261216120000_encrypt_lab_sample_pii
- 20261217000000_fix_partner_settlement_eligibility_nullability
- 20261217170000_lab_test_delivery_modes
- 20261217190000_partner_credential_evidence
- 20261218000000_patient_notification_inbox

## Clinical entries absent by same migration name in staging
- 20261213000000_lab_dual_fulfillment
- 20261214000000_lab_clinical_specimen_review
- 20261215000000_clinician_prescription_approval
- 20261216000000_consultation_consent_grant_snapshot
- 20261217000000_video_consultation_call_lock
- 20261218000000_video_call_lifecycle

## Same-name content divergence
| Migration | Staging Git blob SHA | Clinical Git blob SHA |
|---|---|---|
| 20261208000000_medical_records_and_google_drive_storage | 0b477676da527d179ed50847089c0add15ff42da | ae131cce01109f7a8278a3d88e30a8aa9ddecd4e |
| 20261208010000_google_drive_oauth_one_time_state | 7054cfb94402ff6c9c7ec621ff56d8fd817da60a | 9a224d45f4234ec979096c3a07e94f992f43f574 |

Git blob SHA proves file content divergence, but is not itself the Prisma migration checksum. Compute exact SQL SHA-256 before matching source to _prisma_migrations.

## Same content under different migration names
- Staging 20261210010000_lab_sample_tracking_and_storage_health has blob SHA 126685792b0e5191f9416ceb7e3868f30125f827.
- Clinical 20261209000000_lab_sample_tracking_and_storage_health has the identical blob SHA 126685792b0e5191f9416ceb7e3868f30125f827.
- Prisma tracks migration names as well as checksums. Identical SQL under different names is not interchangeable history.

## Commit graph comparison
- Staging and clinical feature branch are divergent; clinical compare reports 321 commits ahead and 466 behind staging.
- Staging and Main are divergent; Main compare reports 92 commits behind and staging 466 ahead.
- These counts do not establish safe mergeability.

## Decision
Migration execution remains blocked. Do not merge the clinical branch wholesale, copy migration directories, rename applied migrations, modify _prisma_migrations, or run Prisma migrate deploy/resolve.

Next evidence required:
1. Compute SQL SHA-256 for every migration file and compare against all successful live DB checksums.
2. Map every successful live migration name to exact source file and historical commit.
3. Determine whether clinical lab migrations are replacements, duplicate content under renamed migrations, or a separate lineage.
4. Build a canonical forward-only chain on disposable PostgreSQL.
5. Test fresh installation and upgrade from a representative staging schema.
6. Only after passing, prepare a reviewed PR. Do not deploy or apply to staging/production without separate authorization.

## Verification limitations
This round inspected GitHub branch heads, recursive Git trees and migration file identities only. It did not read secret values, access the database, run Prisma CLI, execute tests or modify any existing migration.
 
## Live staging checksum reconciliation — completed

A read-only query was run against the identified Neon staging branch `nityaayu-staging-active` (`br-weathered-smoke-azh1oh6h`), database `neondb`. The query selected only migration name, checksum, finished/rolled-back flags and start timestamp from `public."_prisma_migrations"`; no application records or secret values were selected.

Observed ledger state:
- 21 total migration attempts.
- 19 successful rows (`finished_at IS NOT NULL`).
- 2 rolled-back attempts.
- 0 unfinished attempts.
- 0 unresolved failed attempts.

The SHA-256 of every one of the 19 current staging-branch migration SQL files was independently computed from the fetched file content and matched the checksum of the corresponding successful live migration row: **19/19 exact matches**.

This includes the four later staging migrations:
- `20261208000000_medical_records_and_google_drive_storage`
- `20261208010000_google_drive_oauth_one_time_state`
- `20261212000000_staff_availability_service_pincode`
- `20261218000000_patient_notification_inbox`

The `20261119000000_cp45_partner_service_marketplace` migration has two historical rolled-back attempts with checksums `9982f1cbec1e6d5f62c34151c37253926deb464233e7117a17fe4a8bb1821e32` and `695ea29a6ea91ae16d68674ef30bbbf0713bea648aa8baf9676bd540f0670c61`; the successful attempt checksum is `d110ae3381f27d5eb81777b9b9fb87ada3176491f08c3e8dd6cb81f6967ea31a`, which matches the current staging source file.

The successful source-to-live mapping is therefore verified by exact checksum, not inferred from names alone. This proves the current staging source tree is consistent with the successful live migration ledger. It does not make the divergent clinical branch safe to merge, and it does not prove a fresh-install or upgrade chain passes on a disposable database.

## Updated Phase A status

- Live staging successful migration mapping: **PASS (19/19)**.
- Live staging migration ledger state: **PASS (19 successful, 2 rolled back, 0 unfinished)**.
- Clinical branch migration-history reconciliation: **BLOCKED** (different names and different same-name SQL content).
- Disposable PostgreSQL fresh-install test: **NOT RUN**.
- Disposable PostgreSQL upgrade test: **NOT RUN**.
- Schema-to-Prisma model parity test: **NOT RUN**.

No migration command, schema write, migration edit, deploy, merge or production action was performed.


## Reconciliation resolution — 25-migration candidate verified

The clinical branch was not merged wholesale. Six additive migrations were selectively ported onto the staging baseline:
- 20261213000000_lab_dual_fulfillment
- 20261214000000_lab_clinical_specimen_review
- 20261215000000_clinician_prescription_approval
- 20261216000000_consultation_consent_grant_snapshot
- 20261217000000_video_consultation_call_lock
- 20261218000000_video_call_lifecycle

The clinical branch's 20261209000000_lab_sample_tracking_and_storage_health was not copied because its SQL is identical to staging's already-applied 20261210010000_lab_sample_tracking_and_storage_health. Clinical 080000/080100 DDL was not copied because staging already creates those objects through its historical medical-records migration and keeps the two later names as empty compatibility migrations. Staging-specific partner credential, refresh-token, service-pincode, encrypted lab-sample and patient-inbox work was preserved.

The combined branch has exactly 25 SQL migrations. Its Prisma schema is the staging schema with only the required clinical additions merged; the clinical branch schema was not copied wholesale.

**Disposable CI run PASS:** [Run #52765660062](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52765660062)
- Fresh install: 25/25 migrations.
- Upgrade: deployed 15-migration baseline to current 25-migration chain.
- Repeated deploy: no pending migrations.
- Both ledgers: exactly 25 successful, no unfinished.
- AuditAction enum order verified directly in PostgreSQL in both paths.
- Non-AuditAction schema drift matches deployed baseline.
- Normalized fresh-install and upgrade schema dumps identical.

No live Neon or Render database was migrated. No existing migration already applied to live staging was modified. Phase A's source-chain and disposable database verification exit gates are satisfied; the combined branch remains unmerged and undeployed.


## Additional Phase A finding — Prisma schema drift

A full PostgreSQL catalog comparison exposed a pre-existing `AuditAction` enum mismatch that the earlier baseline normalization had hidden:

- Disposable fresh/upgrade PostgreSQL databases contain 75 `AuditAction` values.
- The checked-in Prisma schema initially contained 66 values, with several obsolete names and incorrect ordering.
- Code referenced `MARKETPLACE_PAYMENT_FAILED` and `MARKETPLACE_RECOVERY_RECORDED`, while the database enum contains `MARKETPLACE_PAYMENT_REJECTED` and `MARKETPLACE_PARTNER_RECOVERY_RECORDED`.
- The Prisma enum has now been aligned to the exact 75-value PostgreSQL order; those two code references and the test shim were corrected.
- `MARKETPLACE_DISPUTE_RESOLVED` already exists in the deployed migration history, so the temporary redundant enum migration was removed.
- The candidate now contains 27 SQL migration files: 25 baseline/current files plus the refund fingerprint and active-dispute index migrations.

### Remaining schema reconciliation blocker

The diagnostic `prisma migrate diff --from-migrations ... --to-schema-datamodel ...` still reports a non-empty 384-line SQL diff. It includes missing relation constraints, indexes, compatibility columns and column-type/default differences. Fresh install and deployed-baseline upgrade produce identical database schemas, and the full AuditAction catalog order matches Prisma, but that does **not** prove the checked-in Prisma model fully represents the database.

Do not mark Phase A complete yet. Inspect the complete diff and an introspected schema, classify each difference as:
1. a real missing Prisma field/relation/index/type/default that must be represented;
2. an intentionally retained compatibility column or unsupported partial index that must be explicitly documented and safely ignored by Prisma; or
3. an actual migration defect requiring a new forward-only migration.

No live database changes were made. Production remains uninspected and all migrations/backfills remain blocked from live application.


## Disposable PostgreSQL run — verified 2026-12-31

Workflow run: `52772271263`  
Candidate commit tested: `e05df0dcd88eed0ea91b362577ca0c10d3695f0c`  
Result: **success** (21 successful steps, 0 failed).

The workflow used isolated disposable PostgreSQL databases only:
- Fresh install: all 27 current candidate migrations applied.
- Upgrade simulation: previously deployed 15-file baseline applied, followed by current forward migrations.
- Migration ledger: expected completed migration count and no incomplete/failed rows.
- Fresh and upgrade schemas compared equal.
- The 75-value `AuditAction` order matched in both databases and the Prisma enum.
- The active-dispute partial unique index was present in both databases.

The run also produced a diagnostic Prisma migration-to-schema diff. It is **not** a migration and was not applied. The generated SQL contains potentially destructive operations if applied blindly: dropping 13 foreign keys and 8 indexes, dropping columns (including booking/version, payment webhook metadata, refund reconciliation and payout supersession fields), changing many timestamp/string types/defaults, and recreating/renaming indexes. It also adds some indexes/one foreign key. These are evidence of a model-vs-migration representation mismatch, not authorization to mutate any database.

The introspected Prisma schema was uploaded as a short-lived workflow artifact `ayuvdwar-phase-a-schema-evidence` (artifact ID `18249602079`, run `52772271263`). It is the evidence source for the next field-by-field reconciliation.

### Phase A gate status

- Fresh migration chain: **PASS**
- Previously deployed baseline + forward upgrade: **PASS**
- Migration ledger / checksum state: **PASS**
- Fresh vs upgrade database equivalence: **PASS**
- AuditAction catalog parity: **PASS**
- Active-dispute index presence: **PASS**
- Prisma model vs migration/schema representation: **BLOCKED — review required**

Do not apply the generated diff, alter live schemas, run production/staging migrations, or proceed to Security Hardening until every destructive-looking difference is classified against the checked-in schema, migration SQL, and application usage. In particular, preserve booking/payment/refund/payout audit/history columns and all medical-document relations. No live DB or production changes were made by this run.


## Prisma schema reconciliation — first additive preservation patch

A field-by-field comparison of the disposable database's introspected schema against the checked-in Prisma model confirmed that the database contains historical columns and relations omitted from the Prisma model. The generated diff would therefore have dropped live data-bearing fields if applied.

The candidate branch now restores the omitted model representation without applying any SQL:
- Booking completion confirmer and booking version.
- Medical-document relations to Patient, User, PartnerProfile and MarketplaceBooking, plus inverse relations.
- Medical-document access-log and share recipient relations.
- Partner availability, profile, service, payout, recovery and settlement version/supersession fields.
- Partner service-price history's legacy `reason` column.
- Payment webhook signature timestamp, processing status and received timestamp.
- Refund reserve account creation/version fields.
- Refund reconciliation actor, timestamp, reason and version fields.

This patch is a **schema-only preservation change**. It does not remove columns, rewrite data, apply migrations, or touch a live database. It is not yet verified by CI at this commit. The next pass must run Prisma validation and repeat fresh/upgrade schema-diff diagnostics, then reconcile remaining type/default/index/foreign-key differences before Phase A can pass.


## Second Prisma drift pass — high-risk defaults/nullability classified

The fresh-install and deployed-baseline upgrade workflow passed on commit `8d23d8a7fe44baf6f837e420f49ccdfc0b24a1ee` (run `52875366244`). All migration, ledger, enum/index, and fresh-vs-upgrade equivalence steps succeeded. Its diagnostic artifact showed the prior destructive column drops were eliminated by the additive field/relation restoration.

The remaining diagnostic diff was then classified further:
- `PaymentLedgerEntry.submittedByUserId` is nullable in the original deployed migration, while the checked-in Prisma model declared it required. The model is now nullable to avoid an unverified `SET NOT NULL` migration against historical rows. Current payment creation paths set the submitting user explicitly; this does not justify retroactively assuming every stored row has one.
- `PartnerSettlementLedger.settlementStatus` has database default `HELD_DISPUTE_WINDOW` in the deployed migration, while the checked-in model declared `HELD_IN_ESCROW`. The Prisma default was corrected to the deployed value. Booking code that explicitly sets `HELD_IN_ESCROW` remains explicit.
- Remaining diff includes timestamp precision and varchar/text length declarations, timestamp/update defaults, index definitions/names, and the reserve-account FK being dropped/recreated around a key-type difference. These are not to be applied as generated SQL. They require per-column and per-index reconciliation, with special care around actual data lengths and historical timestamps.

A follow-up disposable CI run was triggered on the corrected schema commit `ae54a9e83f3ef6e592d90a631d3c46e3803bd54b`. Its final result must be recorded before this phase can advance. Phase A remains **BLOCKED** until the residual model/database diff is zero or each intentional difference is explicitly documented and safely represented without destructive SQL.


## Current reconciliation checkpoint — 2026-12-31

A schema-only reconciliation patch is prepared on the implementation branch. It restores source-migration defaults, CP45 timestamp precision and bounded varchar declarations, reserve FK key typing, original CP45 indexes, and unchanged index names. The detailed field/index decisions are recorded in [PHASE-A-SCHEMA-RECONCILIATION-MATRIX.md](./PHASE-A-SCHEMA-RECONCILIATION-MATRIX.md).

The patch is not yet validated by CI. The next gate is Prisma format/validation plus the fresh-install and deployed-baseline upgrade diagnostic on the exact candidate commit. Do not treat this checkpoint as Phase A completion. No live database, deployment, merge, or release was changed.


## Final candidate verification checkpoint — 2026-12-31

This section supersedes earlier historical "NOT RUN"/"BLOCKED" statements above for the final candidate branch only; those statements accurately describe the earlier checkpoints.

- Exact code commit tested: `3c617fcedcbc324e17474634df42f97e125c0440`.
- Current documentation-updated branch head: `3a066f743cfbfe5926637c04a1c8310db5ad7285`.
- Candidate migration directory: 27 SQL migration files.
- The previously deployed 15-file baseline plus current forward migrations passed disposable PostgreSQL upgrade simulation.
- Fresh install passed all 27 migrations; upgrade simulation passed; repeated deploy was idempotent.
- Both disposable ledgers contained exactly 27 successful migration records.
- Fresh and upgraded schemas were identical.
- Prisma migration end state matched `schema.prisma`; final diagnostic drift SQL was empty (only the empty-migration comment).
- AuditAction enum order and active-dispute partial unique index checks passed.
- Backend automated tests, PostgreSQL integration tests, Prisma Client generation and TypeScript build passed.

Exact-commit workflow evidence:
- [Migration Baseline #32 — success](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52879164059).
- [Backend CI #1181 — success](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52879164039).

The final evidence was produced on disposable GitHub Actions PostgreSQL containers only. No live Neon/Render migration, deployment, merge or production mutation occurred. The clinical branch was not merged wholesale; the selective clinical migration port remains part of the candidate branch's forward-only history.
