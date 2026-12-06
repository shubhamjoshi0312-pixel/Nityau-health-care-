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


## Additional request/resource-limit mitigation — 2026-12-06
- Added explicit Express JSON request-body limit of 100 KB in `backend/src/app.ts` (commit 5b05900a183375b1d12daf81c8f351106f4c11d1). This is a ceiling applied before route-level validation.
- Added patient profile collection limits before mapping/persistence in `backend/src/modules/patient/patient.schemas.ts` (commit 587e167ff2ad83194e465b8bef0905138327f56e): emergency contacts max 5; allergy records max 50; each important-medical-info category max 50.
- Added regression tests for over-limit profile collections and >100 KB JSON bodies in `backend/tests/patient-profile.test.ts` (latest test commit bf5d1de8cb271919fd79b4dbf4c4dd07eafd83c7).
- Source inspection found the two existing explicit Zod array schemas already have `.max(20)` and `.max(200)`; no unbounded `z.array(...)` schema was found in the inspected backend source. Patient profile collections previously used manual array mapping, so explicit caps were added there.
- These are defense-in-depth mitigations for resource consumption; they do NOT remove the dependency advisory from npm audit. The advisory is fixed only in Zod 4.6.6+; no patched Zod 3 release is listed. Current app uses Zod 3 and has at least one Zod 3-specific `z.boolean({ required_error, invalid_type_error })` call, so a Zod 4.6.7 migration must include API compatibility edits and regression testing.
- GitHub Actions run lookup did not yet return a CI run for the latest mitigation/test commit. Therefore these new tests and changes are committed but NOT YET CI-verified. Do not deploy them to Render staging until CI passes.
- Latest code commit: `bf5d1de8cb271919fd79b4dbf4c4dd07eafd83c7`. Render staging was not deployed; production was not touched.


## Follow-up correction — oversized body response
- The first oversized-body regression test exposed that the generic error handler would otherwise turn Express body-parser's 413 error into a generic 500.
- Added explicit safe handling for `entity.too.large` / HTTP 413 in `backend/src/common/middleware/error-handler.middleware.ts` (commit 9c47816b5d7ee936e215640d9d9d6cacd98377c5), returning HTTP 413 and a generic message without parser internals.
- The regression test expects HTTP 413 for a 110 KB JSON request.
- CI run lookup still returns no run for the mitigation commits. The current branch code changes and new tests are committed but awaiting automated execution. Do not deploy pending CI.


## CI verification correction — 2026-12-06 (latest staging branch)
- Backend CI run #90 for branch head `a348bfc1f5d3987fee2fe41e9de1ca7d4312df6b` completed successfully (run ID `47651576249`).
- The run executed dependency installation, npm audit reporting, disposable PostgreSQL migrations, backend tests, Prisma Client generation and TypeScript build; every workflow step completed successfully.
- Test summary: 102 tests, 102 passed, 0 failed. The new oversized-request 413 regression test passed.
- npm audit still reports exactly one HIGH direct dependency advisory: `zod@3.25.76`, affected range `<4.6.6`; npm reports the suggested patched version as `4.6.7` and marks it as a SemVer-major update. The audit step is report-only, so a green CI run does not mean the advisory is fixed.
- Zod migration is still pending. Do not run `npm audit fix --force`; first complete a deliberate Zod 4 compatibility migration, update package.json and package-lock.json together, then rerun tests/build/audit.
- This CI run verifies the staging branch source only. It does not mean the latest commits have been deployed to Render; Render deployment remains unchanged and production was not touched.


## Admin Dashboard expansion — 2026-12-06
- Added an authenticated Admin Dashboard tab for Privacy, DPDP and Data Rights in `backend/src/web/admin/admin-dashboard.assets.ts`.
- The new workspace displays patient account lifecycle requests, privacy grievances, and data-rights request history. SUPER_ADMIN and OPERATIONS_ADMIN are the only roles allowed by the UI and backend privacy overview service; FINANCE_ADMIN remains blocked by the clinical/privacy firewall.
- Added schema validation and `POST /api/v1/admin/privacy/grievances/:grievanceId/review` for audited grievance transitions to `IN_REVIEW` or `RESOLVED`. A resolved grievance cannot be reopened through this endpoint.
- Extended `GET /api/v1/admin/privacy/overview` to include data-rights request history.
- Account deactivation/deletion decisions require review notes; the UI adds an explicit confirmation before approval because permanent deletion can irreversibly anonymize identifiers.
- Added automated tests for data-rights visibility, grievance review, Finance Admin denial, resolved-grievance transition guard, and Admin Dashboard asset delivery/security headers.
- Backend CI run #97 (commit `6db5742581b731a5b9af8e5b2364260992dc1295`) passed: dependency installation, disposable PostgreSQL migrations, full backend tests, and TypeScript/Prisma build all succeeded. npm audit reported 0 vulnerabilities.
- Backend CI run #98 (commit `674cb20d156eef71dcc5c74c152e8eaabe2d455f`) also passed. The new Admin Web Dashboard asset smoke test passed; all CI steps including migrations, tests and build completed successfully; npm audit reported 0 vulnerabilities.
- Render backend staging and website staging were NOT deployed by this work. Production was not modified.

## Website-to-Admin routing status — verification still required
- The backend Admin Console is served by the Express backend at same-origin `/admin` and uses HttpOnly session cookies plus CSRF protection.
- The website's Navbar currently links to `ADMIN_CONSOLE_URL`, whose default is the relative path `/admin`. The Vite development server proxies `/admin` to the backend locally; that development proxy is not automatically present on a deployed Render Static Site.
- Current Render website service observed: `nityaayu-website-staging` (`srv-dca81s2vcj2c73dofh30`), static site, branch `main`, auto-deploy disabled, URL `https://nityaayu-website-staging.onrender.com`. Latest observed live deploy is commit `4e80af2f123747f4609233d355246acdfbce4e6c`.
- Current Render backend staging service is a separate web service at `https://nityaayu-backend-staging.onrender.com`; auto-deploy is disabled. No custom-domain or rewrite configuration was confirmed from the service details available to this audit.
- For the website Admin link to work while preserving same-origin cookie security, the deployed website needs a verified same-origin proxy/rewrite for `/admin/*` and `/api/v1/*` to the intended backend origin, or an explicitly configured Admin Console URL pointing at a backend custom domain. The API custom domain and DNS must be verified before using it.
- Direct external access to `https://nityaayu.co.in` could not be verified in this audit. Do not claim that the new Admin Dashboard is live at that domain yet.
- Next: verify the intended website/backend custom-domain routing and test the Admin login, navigation, every action and refresh flow through the actual website origin. Obtain explicit approval before changing Render routing, custom domains, service branches, or deploying.
