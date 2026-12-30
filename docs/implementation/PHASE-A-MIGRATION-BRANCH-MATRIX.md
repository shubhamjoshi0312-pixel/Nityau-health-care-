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