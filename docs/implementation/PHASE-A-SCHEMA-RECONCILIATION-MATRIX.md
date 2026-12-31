# AYUVDWAR Phase A — Prisma schema reconciliation matrix

**Evidence date:** 2026-12-31  
**Branch:** `implementation/ayuvdwar-phase-a-baseline`  
**Baseline parent before this schema-only patch:** `19a40adf6de19c84697dc8089152b377cf03fcef`

## Evidence and method

The matrix compares:
1. Original migration SQL (the canonical declaration of the deployed schema);
2. The introspected schema from the disposable PostgreSQL migration-baseline artifact;
3. The candidate `backend/prisma/schema.prisma`;
4. The generated 326-line diagnostic SQL diff.

The generated diff is diagnostic only. It has not been applied to any database. Source migrations inspected include the foundation migration `20261022000000_phase8b_real_backend_foundation`, marketplace migration `20261119000000_cp45_partner_service_marketplace`, staging compatibility/metadata migration `20261208020000_cp46_marketplace_audit_columns`, and later forward migrations for refresh tokens, consultation consent, video lifecycle, refund fingerprint and active-dispute uniqueness.

## Reconciliation decisions

| Area | Original migration / later migration evidence | Candidate correction |
|---|---|---|
| User password defaults | Foundation migration defines `passwordHash` and `passwordSalt` as `TEXT NOT NULL DEFAULT ''`. | Keep both required strings and represent `@default("")`. |
| Refund approval amount | CP45 defines `RefundRequest.approvedAmountPaise` as `INTEGER NOT NULL DEFAULT 0`; its conservation check assumes a numeric value. | Keep required `Int @default(0)`; do not allow Prisma to drop NOT NULL/default. |
| Commission scope | CP45 defines `scopeType` as `NOT NULL DEFAULT 'GLOBAL_DEFAULT'`. | Represent `@default(GLOBAL_DEFAULT)`. |
| Marketplace booking defaults | CP45 defines defaults of 0/500 bps for quoted home visit fee, service commission, home-visit commission, platform home-visit commission and partner home-visit share. | Restore those exact Prisma defaults. |
| Updated timestamps | Foundation and CP45 create affected `updatedAt` columns with `DEFAULT CURRENT_TIMESTAMP`. Prisma `@updatedAt` alone does not represent that database default. | Add `@default(now()) @updatedAt` to affected models, preserving the existing timestamp precision. |
| CP45 timestamp precision | CP45 uses bare PostgreSQL `TIMESTAMPTZ` for marketplace timestamps, which is PostgreSQL precision 6. The diff's `SET DATA TYPE TIMESTAMPTZ(3)` would narrow that precision. | Use `@db.Timestamptz(6)` for the CP45 fields identified by the diff. Later migrations that explicitly declare `TIMESTAMPTZ(3)` remain at precision 3. |
| CP45 bounded strings | CP45 explicitly declares `VARCHAR(n)` for idempotency keys, UTRs, profile/license fields, service catalog fields, webhook identifiers, dispute/recovery reasons and other listed fields. | Add matching `@db.VarChar(n)` annotations instead of widening them to TEXT. |
| Reserve-account key/FK | CP45 defines both `PlatformRefundReserveAccount.id` and `PlatformRefundReserveLedger.reserveAccountId` as `VARCHAR(40)`; FK is `ON DELETE RESTRICT ON UPDATE CASCADE`. | Represent both as `@db.VarChar(40)`, preserving the existing relation and FK behavior. |
| Nullable payment submitter | CP45 allows `PaymentLedgerEntry.submittedByUserId` to be NULL. | Keep nullable; do not infer historical values from current write paths. |
| Settlement eligibility | Later forward migration intentionally allows unset settlement eligibility. | Preserve the later nullable state; do not restore CP45's original NOT NULL declaration. |
| Partial active-dispute uniqueness | Forward migration creates a PostgreSQL partial unique index for one active dispute per booking. | Preserve the existing documented raw partial-index migration; do not replace it with an ordinary Prisma unique constraint. |

## Original indexes preserved

The CP45 migration creates the following indexes which the candidate model had replaced with indexes over different columns. The schema patch preserves these original indexes by explicit `map` names rather than silently deleting or renaming deployed indexes:

| Original database index | Original columns |
|---|---|
| `MarketplaceBooking_status_expires_idx` | `bookingStatus, paymentExpiresAt` |
| `PartnerPayoutAccount_partner_status_idx` | `partnerProfileId, verificationStatus, isActive` |
| `PartnerProfile_category_status_city_idx` | `partnerCategory, verificationStatus, isPubliclyListed, serviceCity` |
| `PartnerProfile_servicePincode_idx` | `servicePincode` |
| `PartnerServiceCatalog_delivery_status_idx` | `deliveryMode, approvalStatus, isActive` |
| `PaymentWebhookEventReceipt_booking_received_idx` | `bookingId, receivedAt` |
| `PlatformCommissionConfig_scope_active_idx` | `scopeType, isActive, effectiveFrom` |
| `PlatformRefundReserveLedger_account_type_created_idx` | `reserveAccountId, entryType, createdAt` |

The unchanged index names are represented with explicit Prisma `map` names. Candidate-only indexes without query-plan/workload evidence were removed from the model; the final candidate adds no unverified index DDL.

## Schema-only patch contents

The candidate schema patch:
- restores the password, refund, commission and booking defaults above;
- restores the original timestamp precision and bounded varchar lengths for CP45 columns;
- preserves affected `updatedAt` defaults;
- restores the reserve key type and FK compatibility;
- restores the eight original indexes and maps the 20 unchanged index names;
- does not edit any applied migration SQL or migration ledger row.

## Verification result

All required disposable PostgreSQL and exact-commit CI checks were completed successfully on candidate commit `3c617fcedcbc324e17474634df42f97e125c0440`; see the final verification section below. No diagnostic SQL was applied to any database. No staging or production database was changed. No deployment, merge, payout, refund, or payment action was performed.


## Final index reconciliation decision — 2026-12-31

The post-patch disposable diff contained only candidate-added indexes plus one index-name rename. The application-query review found that several candidate indexes were redundant with preserved CP45 indexes (leading-column prefixes or an existing composite unique index), while other candidate indexes had no current query path or workload evidence. These were removed from the Prisma model rather than adding unverified write overhead or inventing a new migration. The original eight CP45 indexes remain represented. The one long Prisma-generated unique-index name was mapped to its actual PostgreSQL 63-character identifier, eliminating an unnecessary rename.

The remaining candidate-only index set is intentionally empty at this baseline. The service-partner search continues to use the original category/status/city composite and service-pincode index; additional composite search indexes can be introduced later only with measured query plans and a forward-only migration. The three commission override lookups remain covered by the existing partial unique indexes created in CP45.

At that historical checkpoint, the final schema-only index correction still required exact-commit CI and disposable-diff verification. Those checks subsequently passed on commit `3c617fcedcbc324e17474634df42f97e125c0440`, as recorded below. No migration file or live database was changed by the correction.


## Final residual rename correction — 2026-12-31

The exact disposable PostgreSQL introspection for commit `c61860ba771f2055c63b54dce5f91234137a5cc1` reported one remaining diagnostic statement: rename index `PartnerLabTestSelection_partnerProfileId_serviceCode_deliveryMo` to `PartnerLabTestSelection_partnerProfileId_serviceCode_delive`. The introspected existing identifier is 63 characters and is the canonical deployed name. The Prisma `map` is therefore corrected to the exact introspected identifier `PartnerLabTestSelection_partnerProfileId_serviceCode_deliveryMo`; the shorter `..._delive` mapping was incorrect. This is a Prisma schema-only name reconciliation, not a database rename or migration. Both CI workflows and the disposable fresh/upgrade diff must be rerun on the resulting exact commit before Phase A can pass.


## Final exact-commit verification — 2026-12-31

Candidate commit: `3c617fcedcbc324e17474634df42f97e125c0440`.

- Migration Baseline workflow [#32](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52879164059): completed/success.
- Backend CI [#1181](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52879164039): completed/success.
- Fresh install: 27/27 migrations successful.
- Upgrade simulation: deployed 15-migration baseline plus current forward chain successful.
- Repeated deploy: idempotent.
- Both disposable ledgers: exactly 27 successful rows.
- Prisma migration end state matches `schema.prisma`.
- Fresh-install and upgrade schemas are identical.
- AuditAction enum order and active-dispute partial unique index verified.
- Backend automated tests (including PostgreSQL integration), Prisma Client generation and TypeScript build passed.
- Final diagnostic `current-schema-drift.sql` is empty apart from the comment `-- This is an empty migration.`.

The workflow logs explicitly confirm that all PostgreSQL instances were ephemeral GitHub Actions service containers; no Neon or Render database was used. Phase A's candidate migration-baseline and Prisma schema-reconciliation exit criteria are therefore **PASS**. This is not authorization to merge, deploy, or migrate a live database.
