# NityaAyu Healthcare — Day 4 Production Deployment, Database Backup/Restore & Incident Runbook

> **STRICT OPERATIONAL GUARDRAIL**: Never commit secrets, database passwords, JWT keys, or release keystores to Git. Never run `prisma migrate reset`, `prisma db push --force-reset`, or automatic database seeding against staging or production databases.

---

## 1. Pre-Deployment Environment & Secrets Checklist

Before starting the NityaAyu clinical backend in `staging` or `production`, verify all required environment variables in the secret manager:

| Variable | Required in Prod | Validation Rule in `env.ts` | Safe Generation / Example |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Yes | Must be `production` (or `staging`) | `NODE_ENV=production` |
| `PORT` | Yes | `1..65535` (default `4000`) | `PORT=4000` |
| `DATABASE_URL` | Yes | Valid `postgresql://` URI with `?sslmode=require` | `postgresql://<user>:<pass>@<host>:5432/nityaayu_prod?schema=public&sslmode=require` |
| `JWT_ACCESS_SECRET` | Yes | Minimum 32 UTF-8 bytes; rejects test/placeholder values | `openssl rand -hex 32` (64 hex chars = 64 bytes) |
| `MARKETPLACE_FIELD_ENCRYPTION_KEY` | Yes | Dedicated secret, minimum 32 bytes; must not reuse JWT key; keep stable and backed up | Generate independently (e.g. `openssl rand -base64 48`); store only in secret manager |
| `MARKETPLACE_WEBHOOK_SECRET_<PROVIDER>` | When that provider webhook is enabled | Independent provider-specific signing secret, minimum 32 bytes; no JWT/key reuse | Configure per enabled provider in secret manager; never place in Git or chat |
| `JWT_ACCESS_EXPIRES_IN` | Optional | Default `15m` | `15m` |
| `JWT_ISSUER` | Optional | Default `nityaayu-healthcare-api` | `nityaayu-healthcare-api` |
| `JWT_AUDIENCE` | Optional | Default `nityaayu-healthcare-client` | `nityaayu-healthcare-client` |
| `TRUST_PROXY_HOPS` | Yes (Cloud LB) | Integer `0..2` (`1` for single Cloud Run / Render LB) | `TRUST_PROXY_HOPS=1` |
| `SMS_OTP_PROVIDER` | Yes | Rejects `TEST_HARNESS` in `staging`/`production` | `DISABLED` until DLT SMS gateway is live |
| `ADMIN_BOOTSTRAP_TOKEN` | One-time only | >= 32 bytes; permanently locks once 1 `SUPER_ADMIN` exists | Remove from environment immediately after initial bootstrap |

---

## 2. Database Migration Ordering & Deployment Checklist

### Verified Migration Chain (`backend/prisma/migrations`)
1. `20261022000000_phase8b_real_backend_foundation/migration.sql`
   - Base clinical identity (`User`, `RevokedToken`, `Patient`, `PatientConsent`, `HomeCareBooking`, `StaffAvailability`, `HomeCareAssignment`, `HomeCareAttendance`, `HomeCareCareTask`, `AuditLog`) and core enums.
2. `20261023000000_phase10e_postgres_concurrency_indexes/migration.sql`
   - Forward-only partial unique indexes `HomeCareAssignment_active_bookingId_key` and `HomeCareAssignment_active_availabilityId_key` preventing double active staff assignments.
3. `20261115000000_cp4_homecare_booking_active_unique_index/migration.sql`
   - Pre-flight duplicate detector + partial unique index `HomeCareBooking_active_patient_date_shift_service_key` preventing duplicate active patient bookings for the same date, shift, and service.
4. `20261119000000_cp45_partner_service_marketplace/migration.sql`
   - Enables `btree_gist`, extends `ConsentPurpose` (`MARKETPLACE_SERVICE_DELIVERY`) and `AuditAction`, and creates all 18 Partner Marketplace tables, CHECK constraints, partial unique indexes, and GiST slot exclusion constraints.

### Step-by-Step Production Migration Procedure
1. **Verify Direct PostgreSQL Connection (No PgBouncer Transaction Pooler)**:
   - Prisma Migrate requires PostgreSQL session-level advisory locks (`pg_advisory_lock`). Ensure `DATABASE_URL` during migration points to the direct database port (`5432`) with `?sslmode=require`.
2. **Take Pre-Migration Logical Backup**:
   ```bash
   pg_dump --format=custom --no-owner --no-privileges --file="nityaayu_pre_migration_$(date -u +%Y%m%dT%H%M%SZ).dump" "$DIRECT_DATABASE_URL"
   ```
3. **Run Read-Only Pre-Flight Conflict Checks** (Required before migrations 2 & 3 on existing databases):
   ```sql
   -- 1. Check duplicate active HomeCareAssignment per booking
   SELECT "bookingId", COUNT(*) FROM "HomeCareAssignment"
   WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS')
   GROUP BY "bookingId" HAVING COUNT(*) > 1;

   -- 2. Check duplicate active HomeCareBooking per patient/date/shift/service
   SELECT "patientUserId", "serviceDate", "shiftType", "serviceType", COUNT(*)
   FROM "HomeCareBooking"
   WHERE "status" IN ('PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS')
   GROUP BY "patientUserId", "serviceDate", "shiftType", "serviceType"
   HAVING COUNT(*) > 1;
   ```
4. **Check Migration Status**:
   ```bash
   npm --prefix backend run migrate:status
   ```
5. **Apply Pending Migrations Non-Destructively**:
   ```bash
   npm --prefix backend run migrate:deploy
   ```

---

## 3. Database Backup & Isolated Restore Verification Procedure

### A. Daily Encrypted Backup Procedure
```bash
# 1. Create compressed custom-format PostgreSQL dump
BACKUP_FILE="nityaayu_backup_$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --no-owner --no-privileges --file="$BACKUP_FILE" "$DIRECT_DATABASE_URL"

# 2. Compute SHA-256 integrity checksum
sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"
```

### B. Isolated Restore Verification Drill (Never Restore Over Live Production Without Incident Declaration)
1. Provision an isolated, disposable verification database (`nityaayu_restore_verify_tmp`).
2. Verify backup archive checksum:
   ```bash
   sha256sum -c "${BACKUP_FILE}.sha256"
   ```
3. Restore into the isolated verification database:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$ISOLATED_VERIFY_DATABASE_URL" "$BACKUP_FILE"
   ```
4. Verify schema and ledger integrity in the restored database:
   ```sql
   SELECT COUNT(*) AS migration_count FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL;
   SELECT COUNT(*) AS user_count FROM "User";
   SELECT COUNT(*) AS audit_count FROM "AuditLog";
   ```
5. Destroy the temporary verification database immediately after drill completion.

---

## 4. Application Rollback & Incident Containment Runbooks

### A. Application Rollback Procedure
- All database migrations in NityaAyu are **additive and forward-compatible** (no column drops or destructive table renames).
- If an application container deploy exhibits regressions:
  1. Shift traffic back to the previous immutable container revision / release tag in Cloud Run / Render / Railway.
  2. Verify `/api/v1/health` returns `200 OK` and `/api/v1/health/ready` returns `200 OK` (`database: "connected"`).
  3. Inspect structured error logs (redacted via `logger.util.ts`) by `requestId`.

### B. Security Incident Containment (Compromised Token, Staff Account, or Partner Account)
1. **Compromised Patient/Staff/Partner Account**:
   - Use the Admin Dashboard (`/admin`) as `SUPER_ADMIN` or `OPERATIONS_ADMIN` to set `User.isActive = false` (or suspend the Partner Profile via `SUSPENDED`).
   - Deactivating a user immediately blocks all authenticated API calls (`authenticateToken` re-queries `User.isActive` on every request).
2. **Suspected Global JWT Secret Compromise**:
   - Rotate `JWT_ACCESS_SECRET` in the secret manager with a freshly generated 64-byte secret (`openssl rand -hex 32`) and restart the backend instances.
   - All existing access tokens are immediately invalidated globally, forcing clean re-authentication.
3. **Admin Account Lockout / Recovery**:
   - Because `ADMIN_BOOTSTRAP_TOKEN` permanently locks once at least one `SUPER_ADMIN` exists, recovery of a locked `SUPER_ADMIN` requires either:
     - Another active `SUPER_ADMIN` re-enabling the account via `PATCH /api/v1/admin/users/:id/status`, or
     - Direct database owner execution via audited `psql` console setting `"isActive" = true` for the verified `SUPER_ADMIN` `mobile` and inserting an `AuditLog` entry.

---

## 5. Android Owner-Controlled Release Signing Process

1. **Generate Dedicated Upload Keystore Offline (Owner Machine Only — Never Inside Cloud Container or Git)**:
   ```bash
   keytool -genkeypair -v \
     -keystore nityaayu-upload-keystore.jks \
     -alias nityaayu_upload_key \
     -keyalg RSA -keysize 4096 -validity 9125
   ```
2. **Store Keystore in Hardware-Backed Vault / Offline Encrypted Backup**:
   - Enroll in **Google Play App Signing** so Google Play manages the final distribution key and the owner holds the upload key.
3. **Supply Signing Credentials Only in External Release CI / Local Owner Build**:
   - Build with `-PNITYAAYU_API_BASE_URL=https://api.<owner-domain>` and verify `ReleaseSigningAudit.evaluateSigningState(isDebugBuild = false, certificateSubjectDn)` reports `isUnsafeReleaseSignedWithDebugKey == false`.
