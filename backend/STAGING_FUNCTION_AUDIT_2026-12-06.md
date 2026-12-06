# NityaAyu Staging Function Audit — 2026-12-06

## Scope and safety
- Repository: shubhamjoshi0312-pixel/Nityau-health-care-
- Branch: staging/render-free-backend
- Environment checked: Render staging backend + Neon branch nityaayu-staging-active
- Production branch was not modified.
- No real patient records or patient transactions were created during this audit.

## Verified from live infrastructure
- Render service nityaayu-backend-staging is configured for staging/render-free-backend.
- Latest observed backend deploy: 067024cbb82e875fffe0dd7342355eee2e1245e6 — "Add safe API error diagnostics to staging backend" — status LIVE.
- Runtime logs show the Node backend process started on 0.0.0.0:10000 with NODE_ENV=staging.
- Render environment contains the expected key names DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, OTP_HMAC_SECRET, SMS_OTP_PROVIDER, SMS_PROVIDER_MODE, WEB_APP_ORIGIN, CORS_ORIGINS, TRUST_PROXY_HOPS and ABDM_GATEWAY_ENV. Secret values were not read.
- Neon project nityaayu-staging (project id ancient-glitter-70866283), branch nityaayu-staging-active (br-weathered-smoke-azh1oh6h) is READY.
- Staging public schema has 29 tables, including User, Patient, PatientConsent, HomeCareBooking, StaffAvailability, HomeCareAssignment, MarketplaceBooking, PartnerProfile, PaymentLedgerEntry, RefundRequest and ServiceDisputeTicket.
- Prisma migration history shows four unique migrations applied: phase8b backend foundation, phase10e concurrency indexes, cp4 home-care unique index, and cp45 marketplace. The two failed cp45 attempts are recorded as rolled back; the final cp45 attempt is applied.
- The latest Render deploy is LIVE and runtime startup logs are present.

## Code paths present (not equivalent to production acceptance)
- Authentication: register, login, current-session, logout and password-change routes exist with rate limiting and token authentication.
- Patient: patient-scoped profile, profile completion and consent routes exist; patient router applies authentication and PATIENT role checks.
- Home care: patient booking, booking listing/cancellation, staff availability and related assignment/attendance/care-task services are present.
- Marketplace: partner profile, service catalog, availability, booking, admin and webhook routers/services are present. Operational partner routes enforce owner approval.
- Privacy: public, patient and admin privacy/DPDP routes are mounted.
- Admin: protected admin API and same-origin admin web dashboard are mounted.
- Automated test files exist for auth middleware, patient profile, home care, staff, privacy/DPDP, admin operations/dashboard, marketplace and PostgreSQL concurrency.

## Not yet verified end-to-end
- Public HTTP GET /api/v1/health and /api/v1/health/ready from an external client. The Render service is live, but request-log/metrics evidence for these checks was not available in this audit.
- Real OTP delivery/verification through the configured SMS provider.
- Patient registration/login/session lifecycle against staging database.
- Patient profile and consent persistence through the deployed API.
- End-to-end home-care request → staff assignment → attendance OTP → care-task completion.
- End-to-end partner KYC approval → service approval → availability → patient booking → partner response.
- Payment gateway webhook signature, idempotency, refunds, settlement and payout with provider sandbox credentials.
- Actual email/SMS notifications, file/report upload and download, and Android app against the deployed staging API.
- Current complete backend test-suite result for this exact deployed commit. Existing test files and a live deployment do not prove every test passed.

## Patient-safety release gate
Do not enable real patient booking, real clinical care, live payments or real patient-data collection until:
1. External liveness and database-readiness checks return expected success.
2. The complete backend test suite passes on the exact release commit.
3. Synthetic-data end-to-end tests pass for auth, consent, booking, assignment, cancellation, privacy rights and admin role separation.
4. OTP, payment, webhook and notification providers are verified in sandbox/test mode.
5. Backup/restore, access control, audit logs, incident contact and patient-facing support/escalation paths are verified.
6. Android/web clients are tested against staging without bypassing authentication, consent or session protections.

## Next work
1. Verify the two health endpoints and review fresh runtime/request logs.
2. Run the complete backend test suite against an isolated staging/test database.
3. Execute synthetic-data end-to-end tests by patient, partner and admin role.
4. Fix and re-test any failing path before enabling real users.


## Patient-facing service gaps found during source search
These items appear in service cards, partner categories or booking-mode enums, but a complete operational workflow was not established by the source inspection:
- Doctor video/teleconsultation: TELECONSULTATION is a supported service mode; no video-call/session provider integration was verified.
- Lab and home sample collection: LAB/PHLEBOTOMIST partner roles and SAMPLE_COLLECTION mode exist; test catalogue, sample barcode/chain-of-custody, lab processing and report delivery were not verified.
- Pharmacy and medicine delivery: PHARMACY role and MEDICINE_DELIVERY mode exist; prescription validation, medicine catalogue, dispensing and delivery proof were not verified.
- Medical equipment and hospital support: informational service cards are present; dedicated inventory, availability, equipment booking and hospital admission workflows were not verified.
- The legacy static patient portal contains copy stating that booking and service availability will be connected later. Do not assume that this older portal is equivalent to the newer React marketplace pages.


## Follow-up work performed
- Added `.github/workflows/backend-ci.yml` on the staging branch. It installs the locked backend dependencies, runs `npm test`, then runs `npm run build` on pushes and pull requests targeting this staging branch.
- The GitHub connector did not return a workflow run for the workflow commit at the time of this check. Therefore CI has been configured but its first execution/result is still pending; no test-pass claim is made.
- Render staging service configuration uses `/api/v1/health/ready` as its deployment health-check path. The latest deployment is LIVE, which is evidence Render accepted the readiness health check at deployment time. This is not a substitute for a fresh external request or a full patient workflow test.
- Render app logs show successful process starts. No request-log entries were available in the queried period, so real patient/API traffic has not been verified.


## CI verification update — 2026-12-06
- Backend CI run #81 (commit fd79259462d0c2cbebcfe0f8f855a06b4e4b9290) completed successfully: 100 tests passed, 0 failed; disposable PostgreSQL migrations applied; Prisma Client generation and TypeScript build succeeded.
- Backend CI run #82 (commit a020271e8619093026b991b1ee4835c3c7a3b62f) also completed successfully with the same test, migration and build stages.
- CI uses an ephemeral PostgreSQL service/database only. No staging or production patient records were used.
- This supersedes the earlier note that the first CI execution was pending.

## Dependency security finding
- CI npm audit identified one HIGH-severity direct dependency advisory for `zod`.
- Locked version: `zod@3.25.76`; package.json currently allows only the Zod 3 line (`^3.23.8`).
- GitHub Advisory Database entry GHSA-mrhx-c7xc-m3w5 / CVE-2023-54404 describes memory-exhaustion denial of service when validating oversized arrays without a length constraint; affected range is versions below 4.6.6 and patched versions start at 4.6.6. See https://github.com/advisories/GHSA-mrhx-c7xc-m3w5.
- Source search found the backend's explicit Zod array schemas in privacy and marketplace inputs bounded with maximum lengths (20 and 200 respectively). This reduces exposure in those inspected paths, but does not make the vulnerable dependency version patched or prove all paths safe.
- No automatic `npm audit fix --force` was run. The suggested fix is a major upgrade to Zod 4.6.7; backend schemas currently use Zod 3-era APIs (including legacy validation option signatures). A compatibility migration and full regression test are required before changing the lockfile. Treat this HIGH finding as OPEN; do not represent the dependency as fixed.

## Immediate remaining validation
1. Migrate Zod safely to a patched release (or document a reviewed temporary mitigation), then rerun CI and audit.
2. Run synthetic-data end-to-end tests against the staging API for patient registration/login, consent persistence, booking, cancellation and role separation. Existing CI unit/integration tests are not deployed-API E2E evidence.
3. Verify live staging health/readiness from an external client and validate OTP delivery in provider test mode.
4. Keep real patient data, live bookings and live payments disabled until the patient-safety release gate above is satisfied.
