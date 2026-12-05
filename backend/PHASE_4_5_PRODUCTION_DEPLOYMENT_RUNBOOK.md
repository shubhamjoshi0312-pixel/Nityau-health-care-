# NityaAyu Healthcare (नित्यायु) — Phase 4.5 Production Deployment Runbook
**Pilot Region:** Todabhim, Rajasthan, India  
**Domain:** `NityaAyu.co.in` (`https://api.nityaayu.co.in`)  
**Database:** Neon Managed PostgreSQL 16 (TLS Required)  
**Compute:** Google Cloud Run (`asia-south1` Mumbai)  
**Android Endpoint Config:** `BuildConfig.NITYAAYU_API_BASE_URL` (via `NITYAAYU_API_BASE_URL` or `NITYAAYU_BACKEND_BASE_URL`)

> **STRICT SECURITY & OPERATIONAL GUARDRAIL**
> - Never commit `.env` files, database URIs, JWT secrets, bootstrap tokens, or Android signing keystores to Git.
> - Never run `prisma migrate reset` or `prisma db push --force-reset` against staging or production databases.
> - Do not seed synthetic or fake healthcare providers in production.
> - Execute each phase below only after explicit owner approval.

---

## 1. Neon PostgreSQL Provisioning & Prisma Migration Runbook

### 1.1 Provision Neon PostgreSQL Project
1. Sign in to the **Neon Console** (`https://console.neon.tech`) and create a new project:
   - **Project Name:** `nityaayu-healthcare-prod`
   - **PostgreSQL Version:** `16`
   - **Region:** `AWS ap-south-1 (Mumbai)` (or `AWS ap-southeast-1 (Singapore)` if Mumbai is unavailable on your tier)
   - **Database Name:** `nityaayu_prod`
2. Retrieve **two** connection strings from the Neon Connection Details panel (both must enforce `?sslmode=require`):
   - **Direct Connection URI (`DIRECT_DATABASE_URL`)** — Hostname does **not** contain `-pooler`. Used **exclusively** for running `prisma migrate deploy` and `pg_dump` backups because Prisma Migrate requires session-level PostgreSQL advisory locks (`pg_advisory_lock`).
     ```text
     postgresql://<db_user>:<db_password>@ep-<id>.ap-south-1.aws.neon.tech/nityaayu_prod?schema=public&sslmode=require
     ```
   - **Pooled Connection URI (`DATABASE_URL`)** — Hostname contains `-pooler` (PgBouncer). Used by Google Cloud Run container instances at runtime:
     ```text
     postgresql://<db_user>:<db_password>@ep-<id>-pooler.ap-south-1.aws.neon.tech/nityaayu_prod?schema=public&sslmode=require&pgbouncer=true&connect_timeout=15
     ```

### 1.2 Pre-Migration Verification & Non-Destructive Schema Deployment
Run these commands from an owner-authorized workstation or release runner (never store the URI in a committed file):

```bash
# 1. Export the Neon DIRECT connection URI in your ephemeral shell session only
export DATABASE_URL="postgresql://<db_user>:<db_password>@ep-<id>.ap-south-1.aws.neon.tech/nityaayu_prod?schema=public&sslmode=require"

# 2. Verify Prisma migration status before applying
npm --prefix backend run migrate:status

# 3. Apply the 4 verified forward-only migrations in backend/prisma/migrations/
npm --prefix backend run migrate:deploy

# 4. Confirm all 4 migrations are applied cleanly
npm --prefix backend run migrate:status
```

#### Verified 4-Migration Chain Applied by `migrate:deploy`:
1. `20261022000000_phase8b_real_backend_foundation` — Core clinical & auth tables (`User`, `RevokedToken`, `Patient`, `PatientConsent`, `HomeCareBooking`, `StaffAvailability`, `HomeCareAssignment`, `HomeCareAttendance`, `HomeCareCareTask`, `AuditLog`).
2. `20261023000000_phase10e_postgres_concurrency_indexes` — Partial unique indexes preventing duplicate active staff assignments (`HomeCareAssignment_active_bookingId_key`, `HomeCareAssignment_active_availabilityId_key`).
3. `20261115000000_cp4_homecare_booking_active_unique_index` — Partial unique index preventing duplicate active patient home-care bookings (`HomeCareBooking_active_patient_date_shift_service_key`).
4. `20261119000000_cp45_partner_service_marketplace` — Enables `btree_gist` and creates all 18 Partner Marketplace tables, integer-paise financial ledgers, and GiST slot overlap exclusion constraints.

---

## 2. Google Cloud Secret Manager Configuration

Configure the three production secrets in **Google Cloud Secret Manager** so they are never passed in plain text inside container images or Cloud Build logs:

```bash
export GCP_PROJECT_ID="<your-gcp-project-id>"
export GCP_REGION="asia-south1"

gcloud config set project "$GCP_PROJECT_ID"
gcloud services enable run.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com

# 1. Create DATABASE_URL secret (Use the Neon POOLED URI with ?sslmode=require&pgbouncer=true)
printf "%s" "postgresql://<db_user>:<db_password>@ep-<id>-pooler.ap-south-1.aws.neon.tech/nityaayu_prod?schema=public&sslmode=require&pgbouncer=true&connect_timeout=15" | \
  gcloud secrets create nityaayu-database-url --replication-policy="user-managed" --locations="$GCP_REGION" --data-file=-

# 2. Generate and store a 64-byte (64 hex chars) JWT_ACCESS_SECRET (minimum 32 bytes enforced by env.ts)
openssl rand -hex 32 | tr -d '\n' | \
  gcloud secrets create nityaayu-jwt-access-secret --replication-policy="user-managed" --locations="$GCP_REGION" --data-file=-

# 3. Generate and store a 64-byte one-time ADMIN_BOOTSTRAP_TOKEN
openssl rand -hex 32 | tr -d '\n' | \
  gcloud secrets create nityaayu-admin-bootstrap-token --replication-policy="user-managed" --locations="$GCP_REGION" --data-file=-
```

Grant the dedicated Cloud Run runtime service account `roles/secretmanager.secretAccessor` on those three secrets only.

---

Before exposing the API, set `WEB_APP_ORIGIN` to the exact HTTPS patient-site origin (for example `https://nityaayu.co.in`). The API returns CORS headers only for that exact origin; wildcard origins and credentialed cookies are not enabled. The patient portal keeps access tokens in memory only and sends them as Bearer tokens.\n\n## 3. Google Cloud Run Deployment Runbook (`asia-south1` Mumbai)

### 3.1 Build & Push Container Image via Artifact Registry
Using the approved `backend/Dockerfile` and `backend/.dockerignore`:

```bash
# 1. Create Artifact Registry repository in asia-south1 (once)
gcloud artifacts repositories create nityaayu-backend-repo \
  --repository-format=docker \
  --location="$GCP_REGION" \
  --description="NityaAyu Clinical Backend Images"

# 2. Build and push immutable release image from backend/
export IMAGE_URI="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/nityaayu-backend-repo/nityaayu-api:v1.0.0"

gcloud builds submit ./backend --tag "$IMAGE_URI"
```

### 3.2 Deploy Service to Google Cloud Run (`asia-south1`)
```bash
gcloud run deploy nityaayu-clinical-api \
  --image="$IMAGE_URI" \
  --region="$GCP_REGION" \
  --platform=managed \
  --allow-unauthenticated \
  --port=8080 \
  --cpu=1 \
  --memory=512Mi \
  --min-instances=0 \
  --max-instances=3 \
  --concurrency=40 \
  --timeout=60s \
  --set-env-vars="NODE_ENV=production,TRUST_PROXY_HOPS=1,WEB_APP_ORIGIN=https://nityaayu.co.in,JWT_ACCESS_EXPIRES_IN=15m,JWT_ISSUER=nityaayu-healthcare-api,JWT_AUDIENCE=nityaayu-healthcare-client,SMS_OTP_PROVIDER=DISABLED,ABDM_GATEWAY_ENV=SANDBOX_DISABLED" \
  --set-secrets="DATABASE_URL=nityaayu-database-url:latest,JWT_ACCESS_SECRET=nityaayu-jwt-access-secret:latest,ADMIN_BOOTSTRAP_TOKEN=nityaayu-admin-bootstrap-token:latest"
```

### 3.3 Verify Cloud Run Liveness & Database Readiness Probes
```bash
export CLOUD_RUN_URL="$(gcloud run services describe nityaayu-clinical-api --region="$GCP_REGION" --format='value(status.url)')"

# 1. Liveness Probe (Expect HTTP 200: {"success":true,"data":{"status":"ok","service":"nityaayu-clinical-backend"}})
curl -i "${CLOUD_RUN_URL}/api/v1/health"

# 2. Readiness Probe (Expect HTTP 200: {"success":true,"data":{"status":"ready","service":"nityaayu-clinical-backend","database":"connected"}})
curl -i "${CLOUD_RUN_URL}/api/v1/health/ready"
```

---

## 4. Custom Domain Mapping (`api.nityaayu.co.in`) & HTTPS Verification

1. **Verify Domain Ownership in Google Cloud:**
   - Verify `nityaayu.co.in` ownership in Google Search Console / Cloud Run Domain Mappings.
2. **Create Cloud Run Domain Mapping in `asia-south1`:**
   ```bash
   gcloud beta run domain-mappings create \
     --service=nityaayu-clinical-api \
     --domain=api.nityaayu.co.in \
     --region="$GCP_REGION"
   ```
3. **Configure DNS Record at Your `NityaAyu.co.in` Registrar:**
   - Inspect the required DNS record returned by Cloud Run:
     ```bash
     gcloud beta run domain-mappings describe --domain=api.nityaayu.co.in --region="$GCP_REGION"
     ```
   - Add the `CNAME` record (`api` -> `ghs.googlehosted.com.`) or `A`/`AAAA` records in your `NityaAyu.co.in` DNS zone with DNS proxy/cloud disabled until Google provisions the managed TLS certificate.
4. **Verify TLS Certificate & Security Headers:**
   ```bash
   curl -i https://api.nityaayu.co.in/api/v1/health
   curl -i https://api.nityaayu.co.in/api/v1/health/ready
   ```
   Confirm:
   - HTTP status `200 OK` over TLS 1.2/1.3.
   - Headers include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.

---

## 5. Secure Initial `SUPER_ADMIN` Bootstrap Procedure

The `POST /api/v1/admin/bootstrap` endpoint is fail-closed: it requires `X-Admin-Bootstrap-Token` matching `ADMIN_BOOTSTRAP_TOKEN` (minimum 32 bytes) and **permanently locks** as soon as 1 `SUPER_ADMIN` user exists in PostgreSQL.

1. **Execute One-Time `SUPER_ADMIN` Bootstrap:**
   ```bash
   export BOOTSTRAP_TOKEN="$(gcloud secrets versions access latest --secret=nityaayu-admin-bootstrap-token)"

   curl -X POST https://api.nityaayu.co.in/api/v1/admin/bootstrap \
     -H "Content-Type: application/json" \
     -H "X-Admin-Bootstrap-Token: ${BOOTSTRAP_TOKEN}" \
     -d '{
       "mobile": "<OWNER_10_DIGIT_INDIAN_MOBILE>",
       "fullName": "<OWNER_FULL_NAME>",
       "password": "<STRONG_OWNER_PASSWORD_MIN_10_CHARS>"
     }'
   unset BOOTSTRAP_TOKEN
   ```
2. **Verify Bootstrap Lockout (Second Call Must Fail with 409/403):**
   - Any subsequent call to `POST /api/v1/admin/bootstrap` is rejected because `SUPER_ADMIN` count is now $\ge 1$.
3. **Remove `ADMIN_BOOTSTRAP_TOKEN` Binding from Active Runtime Service:**
   ```bash
   gcloud run services update nityaayu-clinical-api \
     --region="$GCP_REGION" \
     --remove-secrets="ADMIN_BOOTSTRAP_TOKEN"
   ```
   *(Keep the secret in Secret Manager disabled/archived for emergency break-glass recovery if ever required).*
4. **Verify Admin Web Console:**
   - Open `https://api.nityaayu.co.in/admin` in a browser, sign in with the bootstrapped `SUPER_ADMIN` mobile and password, and provision verified Todabhim clinical staff (`OPERATIONS_ADMIN`, `FINANCE_ADMIN`, `DOCTOR`, `STAFF_NURSE`, `GDA`) and approve real healthcare partners (`VERIFIED_APPROVED`).

---

## 6. Android Live Endpoint Configuration (`BuildConfig.NITYAAYU_API_BASE_URL`)

As implemented in `app/build.gradle.kts`, `BuildConfig.NITYAAYU_API_BASE_URL` resolves using this exact 5-step precedence:
1. `NITYAAYU_API_BASE_URL` Gradle property (`-PNITYAAYU_API_BASE_URL=https://api.nityaayu.co.in`)
2. `NITYAAYU_API_BASE_URL` environment variable
3. `NITYAAYU_BACKEND_BASE_URL` Gradle property (`-PNITYAAYU_BACKEND_BASE_URL=https://api.nityaayu.co.in`)
4. `NITYAAYU_BACKEND_BASE_URL` environment variable
5. `""` (empty string — safe Local Offline Development fallback)

### Connecting the Android Application:
- **In AI Studio Build / Secrets Panel:**
  - Set `NITYAAYU_API_BASE_URL` (or `NITYAAYU_BACKEND_BASE_URL`) to `https://api.nityaayu.co.in` (no trailing slash).
- **In CLI / Owner Release Build:**
  ```bash
  gradle :app:assembleDebug -PNITYAAYU_API_BASE_URL=https://api.nityaayu.co.in
  ```
- **Runtime Verification on Device:**
  - `NityaAyuBackendClient.sharedInstance.isBackendConfigured` automatically becomes `true`.
  - Release builds enforce `https://` (`NityaAyuBackendClient` rejects plain `http://` in release builds).
  - Verify end-to-end: Patient Registration -> Post-Login DPDP Legal Consent Gate -> Profile Sync -> Dedicated Full-Screen Marketplace & Home-Care Booking -> Logout & Session Revocation.

---

## 7. Database Backup, Restore Drill & Application Rollback Procedures

### 7.1 Daily Encrypted Logical Backup (In Addition to Neon Point-in-Time Restore)
```bash
export DIRECT_DATABASE_URL="postgresql://<db_user>:<db_password>@ep-<id>.ap-south-1.aws.neon.tech/nityaayu_prod?schema=public&sslmode=require"
export BACKUP_FILE="nityaayu_prod_$(date -u +%Y%m%dT%H%M%SZ).dump"

pg_dump --format=custom --no-owner --no-privileges --file="$BACKUP_FILE" "$DIRECT_DATABASE_URL"
sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"
```

### 7.2 Isolated Restore Verification Drill
Never test restores against the live `nityaayu_prod` database. Create a disposable branch or verification database (`nityaayu_restore_verify_tmp`) in Neon:
```bash
sha256sum -c "${BACKUP_FILE}.sha256"
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$ISOLATED_VERIFY_DATABASE_URL" "$BACKUP_FILE"
```

### 7.3 Cloud Run Zero-Downtime Revision Rollback
All 4 Prisma migrations are additive and forward-compatible. If a newly deployed Cloud Run container revision exhibits errors:
```bash
# 1. List deployed revisions
gcloud run revisions list --service=nityaayu-clinical-api --region=asia-south1

# 2. Immediately route 100% of traffic back to the previous known-good revision
gcloud run services update-traffic nityaayu-clinical-api \
  --region=asia-south1 \
  --to-revisions="<PREVIOUS_GOOD_REVISION_NAME>=100"

# 3. Verify health and readiness
curl -i https://api.nityaayu.co.in/api/v1/health/ready
```
