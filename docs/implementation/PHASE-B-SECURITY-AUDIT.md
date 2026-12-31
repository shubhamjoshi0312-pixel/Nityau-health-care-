# AYUVDWAR Phase B — Security & Authentication Audit

**Working branch:** `implementation/ayuvdwar-phase-a-baseline`  
**Audit basis:** current working-branch source, Prisma schema, tests, staging Render service metadata, and read-only staging Neon aggregate queries.  
**Mode:** Audit only. No Phase B source fixes, database writes, deployments or setting changes have been performed.

## Executive status

The Phase A 27-migration candidate and Prisma schema baseline were verified on disposable PostgreSQL. This document contains the initial Phase B audit; see the current-branch revalidation below because several findings were fixed during Phase A and one frontend mismatch remains.

## Confirmed findings

### SEC-04 — Support Admin receives decrypted patient address and clinical notes
**Severity: High**

- `sanitizeBooking()` suppresses sensitive fields only for `FINANCE_ADMIN`; every other role receives decrypted `patientAddress` and `clinicalNotes`.
- `SUPPORT_ADMIN` is included in the marketplace admin overview route's admin roles.
- Website admin capability logic sets `canViewClinicalDetails` to true for every role except Finance, which includes Support Admin.
- This is a backend response leak, not merely a display-only issue.

**Fix direction:** field-level allow-list in the backend sanitizer, with Support Admin denied both fields; make the frontend capability match the backend. Preserve currently required access for other roles until the Admin field-level policy is formally finalized. Add backend DTO tests for every admin role.

### SEC-06 — Privacy workflow PII is stored in generic AuditLog details
**Severity: High**

- Privacy account lifecycle requests, data-rights requests and grievance tickets are persisted as full JSON payloads in `AuditLog.detailsJson`.
- These writes bypass `AuditService` sanitization.
- The generic `/admin/audit-logs` endpoint allows `CLINICAL_ADMIN` and returns sanitized `detailsJson`, but the deny-list does not include grievance fields such as subject, description, preferredContactMobile, reason and review notes.
- The privacy workflow's own overview is restricted to Operations/Super Admin, but generic audit-log access bypasses that boundary.
- Audit sanitizers also fail to recurse into arrays, allowing nested sensitive objects to pass through.

**Staging-only read-only evidence:** one `PrivacyAccountRequest` audit record, zero `PrivacyDataRightsRequest` records, zero `PrivacyGrievanceTicket` records; the one existing payload is valid JSON. No dispute tickets currently exist. Production data was not inspected.

**Fix direction:** move privacy workflow payloads to a dedicated, access-controlled encrypted store; retain only non-PII event metadata in AuditLog; backfill existing resource records and redact old AuditLog payloads; make audit sanitization recursive for arrays and objects. Test patient, privacy-admin and Clinical Admin access separately. Production backfill requires a separate preflight and deployment authorization.

### SEC-02 — Refund idempotency replay is not bound to requester or normalized payload
**Severity: Medium**

- Existing idempotency lookup checks booking association and current caller authorization.
- It does not require the replaying user to match `requestedByUserId`.
- It does not compare amount, allocation mode, reason or explicit split inputs with the original request.
- Explicit split values are not persisted in the request row, so they cannot be compared from existing columns.
- Existing tests cover unauthorized and cross-booking replay, but not same-booking changed-payload replay or another authorized admin replaying a different admin's key.

**Fix direction:** persist a canonical request fingerprint; bind it to booking, original requester and all normalized request fields; reject mismatched replay with 409; on concurrent unique-key collision, refetch and return the original only if requester and fingerprint match. Add same-key/same-payload, changed-payload, cross-requester and concurrent replay tests.

### SEC-03 — Dispute resolution has no active-state or duplicate-resolution guard
**Severity: High**

- `adminResolveDisputeTicket()` fetches a ticket and unconditionally updates it to the requested resolution status.
- It does not require current status to be OPEN or UNDER_ADMIN_REVIEW.
- It permits repeated resolution and can repeat settlement/booking side effects.
- No resolution audit event is written by this method.

**Fix direction:** enforce an atomic conditional transition from OPEN/UNDER_ADMIN_REVIEW only; return 409 for already-resolved tickets; record a metadata-only audit event; add concurrent duplicate-resolution and terminal-state regression tests.

### DB-01 — No database uniqueness constraint for one active dispute per booking
**Severity: High**

- `createServiceDisputeTicket()` does not check for an existing active dispute.
- `ServiceDisputeTicket` has ordinary booking/status indexes but no partial unique index for active states.
- Application transaction serialization does not prevent a second ticket because the method does not reject an already-disputed booking.

**Fix direction:** add a forward-only PostgreSQL partial unique index on bookingId for OPEN and UNDER_ADMIN_REVIEW states; check existing active ticket in the service and map unique conflicts to 409. Staging currently has zero dispute rows, but production must be checked before applying the index.

### AUDIT-ARRAY-01 — Audit redaction does not recurse into arrays
**Severity: Medium**

- Both admin audit-detail sanitization and the general AuditService recurse into nested objects but pass arrays through unchanged.
- Sensitive keys inside array elements can bypass the existing deny-list.

**Fix direction:** implement one recursive sanitizer for primitives, objects and arrays; add nested-array and mixed-depth tests. Keep resource-type-specific privacy redaction even after the general sanitizer is fixed.

### AUTH-SESSION-01 — Deployed website does not restore browser sessions after reload
**Severity: High / root cause confirmed in deployed source; deployment topology still needs runtime proof**

**Read-only Render configuration and deployed-source evidence collected 2026-12-31:**
- Render staging website service `nityaayu-website-staging` is a Static Site on branch `feat/ayuvdwar-homepage-e2e`, with build command `cd website && npm ci && npm run build`, publish path `website/dist`, and auto-deploy off. Its latest live deploy is `f58ff9baa0d9d395542983f3114c0346b867875c`.
- Render staging backend `nityaayu-backend-staging` is a separate Web Service on branch `verify/commission-effective-window-staging`, with auto-deploy off. Its latest live deploy is `e0898b7d2f97e87a536b34cf10e0708758dae5c7`.
- The website service has a `VITE_API_BASE_URL` environment-variable key. The safe Render environment inventory returns key names only, not values; the actual configured API base URL was not exposed.
- In deployed website commit `f58ff9ba`, `website/src/api/client.ts` attaches the access token from volatile JavaScript memory as a Bearer token and sends fetch requests with `credentials: 'omit'`. `website/src/api/auth.api.ts` places the login/register access token only in memory. `AuthContext` calls `/auth/me` on startup, but a full page reload clears that memory token. With `credentials: 'omit'`, the browser does not send or accept the backend's session cookies for those requests. This confirms the deployed-source cause of reload session loss.
- The deployed backend supports both Bearer tokens and the HttpOnly session cookie in `authenticateToken`; its login/register routes set cookies. The deployed website's explicit `credentials: 'omit'` therefore prevents the cookie path from restoring the website session.
- Candidate implementation branch uses `credentials: 'same-origin'` and a rotating HttpOnly refresh-cookie flow. Its `.env.example` explicitly requires a same-origin `/api/v1/*` reverse-proxy/rewrite in staging/production. The Render service metadata does not expose a configured rewrite, and the repository root `render.yaml` defines only the backend service. Do not assume a same-origin proxy exists.
- Render's current official hybrid deployment guidance explicitly says a Static Site is a passive CDN bundle and "never proxies traffic"; the browser calls the separate API's public URL directly. Render's static-site rewrite rules serve content from another path/URL but are intended for static content and SPA routing, not as a backend reverse proxy. Therefore the candidate's same-origin `/api/v1` proxy assumption is incompatible with the existing Render Static Site + separate API topology unless the frontend is moved behind a server-side web-service/BFF proxy.
- Render's documented hybrid pattern is a static frontend calling a public API URL, with CORS configured on the API. For cookie authentication, a viable deployment direction is a same-site custom-domain pair such as `nityaayu.co.in` and `api.nityaayu.co.in`, exact-origin credentialed CORS, `credentials: 'include'`, host-only Secure HttpOnly session/refresh cookies, strict SameSite policy where the two origins are same-site, and a CSRF-token retrieval endpoint. Keep the refresh-token rotation lifecycle; PR #294's current access-token-only cookie is insufficient. This is an architecture proposal, not an applied configuration.
- PR #294 (`fix/web-cookie-session-restore`, head `390f29c1d75197a980329777b35c285cb0f10307`) is a different cross-origin credentialed-CORS design: it adds `Access-Control-Allow-Credentials` and `/auth/csrf`, and the browser client uses `credentials: 'include'`. However, that PR does not implement a rotating refresh-cookie endpoint; its session cookie contains the access JWT and expires with `JWT_ACCESS_EXPIRES_IN`. It is not a complete long-lived session restoration design.
- The staging website/backend URLs were not reachable through the available external page fetch or runtime shell, and no Chrome DevTools session was available. The actual `VITE_API_BASE_URL`, configured Render static-site rewrite rules, browser Set-Cookie acceptance, and deployed response headers remain unverified.

**Architecture direction after Render topology review:** use a deliberate cross-origin API design for the current Static Site + API service topology. Prefer a same-site custom-domain pair (for example, `nityaayu.co.in` + `api.nityaayu.co.in`) rather than depending on a same-origin proxy that Render Static Sites do not provide. Implement exact-origin credentialed CORS, `credentials: 'include'`, host-only Secure HttpOnly access/refresh cookies, a readable CSRF proof endpoint, and rotating refresh-token lifecycle. Preserve strict SameSite only when the actual frontend/API domains are same-site; verify this in real Chrome. An alternative is to replace the static hosting topology with a server-side web-service/BFF that can proxy API requests, but that is a separate hosting architecture change.

Do not mix these designs. The staging pair currently uses separate `*.onrender.com` hosts and the production site is `https://nityaayu.co.in`; actual cookie SameSite behavior, API custom-domain availability, CORS headers and browser cookie acceptance still require runtime verification.

**Required browser acceptance test:** from the actual staging website origin, perform login, confirm browser accepted the HttpOnly session and refresh cookies with expected Domain/Path/Secure/SameSite/expiry, reload and restore via `/auth/me`, allow the access JWT to expire and verify refresh rotation, perform a CSRF-protected mutation, then logout and verify cookie revocation/clearing. Repeat origin checks for the intended production domain. Preserve the Android Bearer-token contract in all cases.

**Disposition:** root cause in deployed frontend code is confirmed; safe replacement architecture and live browser verification remain pending. Keep PR #294 Draft/unmerged; do not change CORS/cookie settings, merge, or deploy as part of this audit.

**Additional implementation-plan findings (candidate source audit, 2026-12-31):**
- Candidate `backend/src/app.ts` does not set `Access-Control-Allow-Credentials: true`; credentialed browser fetches will fail until exact-origin CORS explicitly enables credentials.
- Candidate `verifySameOriginHeader()` compares host rather than the full scheme/host/port origin and returns true if Origin and Referer are both absent. Cookie-authenticated browser mutations and refresh/logout fallback must require a present, exact allowlisted origin and fail closed. Keep native Bearer behavior unchanged.
- Candidate website reads the CSRF cookie using `document.cookie`. In a cross-origin API design, website JavaScript cannot read the API host's cookie. Add a credentialed, no-store `GET /auth/csrf` endpoint that returns only the CSRF value to an exact allowlisted website Origin; never expose refresh credentials.
- Keep API cookies host-only on the API custom domain; do not set a broad `.nityaayu.co.in` Domain. Retain Secure + HttpOnly on session/refresh, non-HttpOnly CSRF, and test SameSite=Strict on same-site subdomains. Cookie clearing attributes must exactly match issuance attributes.
- Browser register/login/change-password/refresh must return no access token in JSON; native Android Bearer responses must continue returning it. Test both contracts explicitly.
- Preserve refresh rotation, replay detection, single-flight refresh, bounded retry, transient-error session preservation, and refresh-family logout revocation.

**Implementation work package (not started):**
1. Verify/provision a same-site API custom domain under `nityaayu.co.in`, TLS, DNS and explicit staging/production origins. Render Static Site rewrite rules are not a backend reverse proxy.
2. Implement exact-origin credentialed CORS, strict preflight handling, `Vary: Origin`, and allow only the required headers. Never use wildcard origins with credentials.
3. Harden Origin/Referer + CSRF validation; add CSRF bootstrap endpoint with no-store response and credentialed CORS.
4. Centralize host-only cookie attributes and matching clear operations; retain secure refresh-token lifecycle.
5. Separate browser/native auth response contracts; remove browser JSON token dependency without changing Android.
6. Change website API/auth calls to `credentials: 'include'`; obtain CSRF through API endpoint; preserve single-flight refresh and safe retry/logout semantics.
7. Add backend unit/integration tests, website auth tests, PostgreSQL refresh-rotation/replay tests, and Android compatibility tests.
8. Verify in Chrome on real staging custom domains: login, accepted cookies, reload `/auth/me`, expiry refresh, CSRF mutation, replay rejection, logout revocation/clearing. Repeat origin checks before production release.

**Exit criteria:** all tests pass; browser reload restores session; refresh rotates once and replay is rejected; CSRF/untrusted origins are rejected; logout revokes family and clears cookies; Android Bearer contract remains intact; actual staging/production origin tests pass. AUTH-SESSION-01 and AUTH-JSON-01 remain OPEN until these are proven.

### AUTH-JSON-01 — Browser authentication responses expose access tokens in JSON
**Severity: Medium / candidate behavior confirmed; browser/native contract tests pending**

**Read-only source audit on candidate branch `implementation/ayuvdwar-phase-a-baseline`:**
- `POST /auth/register`, `POST /auth/login`, and `POST /auth/change-password` call `sendSuccess(res, result, ...)`; the auth service result includes `accessToken`. The route's `isBrowserSessionRequest()` condition only decides whether to issue a rotating refresh cookie; it does not remove the token from the JSON response.
- `POST /auth/refresh` also returns `accessToken` in JSON after setting the HttpOnly session and refresh cookies.
- The website currently places the returned token in volatile JavaScript memory and attaches it as a Bearer header. It does not persist it in localStorage/sessionStorage, but any successful XSS executing in the page can still read it.
- Existing backend security tests exercise token-bearing responses without a browser Origin and use the token as a Bearer credential. The inspected tests do not assert that browser-origin register/login/change-password/refresh responses omit the token, nor do they assert the native Android response continues to include it.
- The route's browser detection is based on the presence of `Origin` or `Sec-Fetch-Site`. It must be covered by explicit same-origin browser, configured browser-origin, and native/no-browser-header contract tests.

**Fix direction:** after AUTH-SESSION-01 has a verified transport architecture, return cookie-only responses to browser requests and preserve the existing JSON Bearer-token contract for Android/native clients. Browser code must stop depending on a JSON access token and authenticate with the verified cookie flow. Add response-shape tests for register, login, refresh and password-change, plus native compatibility tests. Do not change the response contract before browser session restoration is proven.

### AUTH-RATE-01 — Authentication rate limiter is process-local
**Severity: Medium**

<badge color="success">Candidate implementation CI verified</badge>

- Replaced the process-local Map with PostgreSQL-backed rolling-window attempt rows in `AuthRateLimitAttempt`.
- Each attempt stores only HMAC-SHA256 pseudonyms of the IP/route/mobile key; raw IP addresses and mobile numbers are not persisted. The keyed hash uses the already-provisioned `JWT_ACCESS_SECRET`, consistently shared across backend instances.
- Specific and IP aggregate limits are checked and consumed in one PostgreSQL Serializable transaction.
- Serialization conflicts receive up to five bounded retries with jitter to avoid lockstep collisions across instances.
- Bootstrap retains its IP-only aggregate policy; other protected routes retain per-mobile and IP aggregate limits.
- The limiter fails closed with 503 if PostgreSQL protection is unavailable.
- Opportunistic cleanup runs no more than once per 30 seconds per process and deletes at most 1,000 expired rows per pass.

**CI evidence**
- Backend CI #1203 — run `52893957274`, commit `502f8c2d6a18890319fef5bf2e12964d70634119`: disposable PostgreSQL migrations, Prisma Client generation, full backend automated tests including AUTH-RATE-01 PostgreSQL tests, key-namespace collision regression, and TypeScript/backend build all passed.
- Final retry/backoff revision: Backend CI run `52894705780`, commit `67aa24df00834e32943e6deab5c08906e732d5a8` passed. Its log confirms both PostgreSQL AUTH-RATE-01 tests passed, including two-client concurrent enforcement and rolling-window expiry; full suite reported 179 passed, 0 failed, followed by a successful backend build.
- PostgreSQL test used two independent Prisma clients and verified concurrent limit enforcement (one request allowed, one rejected), persistence across a fresh limiter instance, distinct mobile keys within the IP aggregate allowance, and rolling-window expiry.
- Migration baseline #37 — run `52892489659`: fresh install and upgrade simulation passed with 29 successful migrations and no schema drift.

**Operational cutover remains pending:** no staging/production migration, backfill, deployment, or merge was performed. Apply the forward migration only through a separately approved staging release process; keep this candidate on the implementation branch until that operational verification is authorized.

### SEC-HEADERS-01 — Static-site and HSTS response headers remain unverified
**Severity: Medium**

**Read-only runtime/configuration evidence collected 2026-12-31:**
- Render service metadata identifies the staging website as a static site on branch `feat/ayuvdwar-homepage-e2e`; latest live deploy commit is `f58ff9baa0d9d395542983f3114c0346b867875c`. Auto-deploy is off.
- The staging backend is on branch `verify/commission-effective-window-staging`; latest live deploy commit is `e0898b7d2f97e87a536b34cf10e0708758dae5c7`. Auto-deploy is off.
- The deployed backend global middleware sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. No global CSP or HSTS is present in that middleware.
- The backend Admin dashboard has a separate CSP: `default-src 'self'`, same-origin scripts/styles/connect/fonts, `img-src 'self' data:`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, and `form-action 'self'`. Its HTML loads only same-origin Admin CSS and JS.
- The website is a Render Static Site. The repository's `render.yaml` does not define that static site or its header rules. Render documents static-site response headers as Dashboard-managed under Settings > Headers or as a Blueprint `headers` field; the read-only service metadata response does not expose the configured header rules.
- Staging website, backend Admin and backend readiness URLs were not accessible through the available external page fetch, so no actual deployed response header values could be confirmed. HSTS may exist at the Render edge; absence from app middleware is not proof that the live response lacks it.
- Website source dependencies that affect a future CSP include Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), Google Maps iframe content (`www.google.com`) and Nominatim reverse geocoding (`nominatim.openstreetmap.org`). The static service has `VITE_API_BASE_URL` and `VITE_ADMIN_CONSOLE_URL` variables, but their values were not read; exact API `connect-src` cannot yet be finalised.
- Do not apply the backend's restrictive `Permissions-Policy` to the patient static-site document: camera, microphone and geolocation are required by future consultation/location flows. The existing backend policy applies to backend responses, not the separately hosted patient document.

**Fix direction:** obtain the Render Dashboard Settings > Headers read-only inventory and verify actual `curl -I` response headers for the staging website and backend. Then prepare a source/asset-specific CSP and HSTS proposal; do not change settings, add headers, or deploy until the real API origin and all required third-party origins are confirmed.

## Controls verified and to preserve

- **SEC-05 consent revocation:** provider shared-record list and download both recheck the patient's current CARE_RECORD_PROCESSING consent, share revocation and expiry before returning records. Preserve these checks and regression tests.
- **Refresh-token security:** refresh credentials are stored as HMAC digests, rotated once, replay revokes the family, concurrent rotation is tested, and password change/account deactivation revoke sessions.
- **CSRF and cookies:** refresh cookies are HttpOnly, Secure in staging/production, SameSite=Strict and path-scoped; refresh requires CSRF proof and same-origin validation. CORS uses an exact origin allow-list with no wildcard or credentialed cross-origin mode.
- **Login OTP:** the login contract is mobile + password; no SMS OTP login field/route was found. Keep service-completion OTP separate.
- **KYC documents:** privileged credential-document access remains restricted to Super Admin in the inspected routes.

## Deferred / policy-dependent

- Exact Admin field-level access beyond the confirmed Support Admin denial is not yet approved. Do not broaden PHI access.
- Active LiveKit token revocation on consent withdrawal cannot yet be verified because the deployed LiveKit token lifecycle is not integrated; audit it during Video Consultation.
- Production database mapping and production privacy-record counts are not verified. No production migration or backfill is authorized.
- Existing PR #289 and PR #294 remain Draft/unmerged.

## Phase B implementation order after audit sign-off

1. SEC-04 role-based PHI response minimization.
2. SEC-02 refund idempotency fingerprint and replay handling.
3. SEC-03 + DB-01 dispute state transition, partial unique index and concurrency tests.
4. SEC-06 dedicated encrypted privacy workflow storage, backfill/redaction and audit-log isolation.
5. AUDIT-ARRAY-01 recursive redaction.
6. SEC-HEADERS-01 compatible CSP/HSTS.
7. AUTH-RATE-01 shared rate limiting.
8. Revisit AUTH-SESSION-01 and AUTH-JSON-01 only after the paused PR #294 browser diagnostic.

Every fix must include backend, database, admin/website/Android contract impact as applicable, regression and concurrency tests, disposable PostgreSQL verification, and exact evidence. No live migration, merge, deployment, setting change, real refund or payout is included in this authorization.


## Current-branch revalidation after Phase A — 2026-12-31

**Source code baseline audited:** `3c617fcedcbc324e17474634df42f97e125c0440` (the latest code commit; subsequent commits on this branch are documentation-only).  
**Current branch head at audit update:** `24c235f5389111f66c4a7635efab839629bf2229` (documentation update; latest verified code commit `502f8c2d6a18890319fef5bf2e12964d70634119`).  
**Phase A evidence:** Migration Baseline #32 and Backend CI #1181 both completed successfully on the code baseline; 27-migration fresh install and 15-to-27 upgrade simulation passed, Prisma drift SQL was empty, backend tests and TypeScript build passed.

### Revalidated findings and corrected status

| Finding | Current status | Evidence / remaining work |
|---|---|---|
| SEC-04 — Support Admin PHI response | **CI-VERIFIED IN CANDIDATE** | Backend `sanitizeBooking()` excludes decrypted address and clinical notes for FINANCE_ADMIN and SUPPORT_ADMIN. Embedded dashboard JavaScript capability was aligned with the backend and TypeScript helper. Asset-level regression tests cover the served `/admin/app.js` and capability helper. No deployment. |
| SEC-02 — Refund idempotency replay | **FIXED IN CANDIDATE** | `RefundRequest.requestFingerprint` is added by forward migration `20261230000000_refund_request_payload_fingerprint`. Service fingerprint binds booking, requester, amount, allocation mode, explicit split values and reason. Replay requires the same requester and fingerprint. Tests cover same-payload replay, changed-payload replay, cross-requester and cross-booking attempts. |
| SEC-03 — Dispute resolution guard | **FIXED IN CANDIDATE** | Resolution checks active state and uses conditional `updateMany` from OPEN/UNDER_ADMIN_REVIEW; a second resolution returns 409. Metadata-only resolution audit event is recorded. Marketplace test covers duplicate resolution rejection. |
| DB-01 — One active dispute per booking | **FIXED IN CANDIDATE** | Forward migration `20261230010000_one_active_dispute_per_booking` creates partial unique index `ServiceDisputeTicket_one_active_per_booking_key` for OPEN/UNDER_ADMIN_REVIEW. Service pre-checks active ticket and maps unique conflict to 409. Tests cover duplicate and concurrent creation; disposable PostgreSQL confirms the index exists. |
| SEC-06 — Privacy workflow PII in AuditLog | **IMPLEMENTED AND CI-VERIFIED ON CANDIDATE — LIVE CUTOVER PENDING** | New writes for account lifecycle, data-rights and grievances use `PrivacyRequestRecord` with AES-256-GCM application-layer payload encryption and an independent `PRIVACY_DATA_ENCRYPTION_KEY`. AuditLog receives metadata only. Generic audit API masks legacy privacy resource payloads. A dry-run-first legacy backfill script is included. Schema migration, generated Prisma Client, 176 backend tests, PostgreSQL integration and TypeScript build pass on the exact candidate commit. The disposable schema drift SQL is empty. No dry-run or apply has been run against staging/production; provision the independent key, review a read-only dry run and complete a separately approved backfill before live cutover. |
| AUDIT-ARRAY-01 — Recursive audit redaction | **CI-VERIFIED IN CANDIDATE** | Shared `sanitizeAuditPayload()` recursively traverses nested objects and arrays for write-time and read-time audit redaction. Mixed-depth array regression tests passed in Backend CI #1192 (run `52882707492`). |
| AUTH-JSON-01 — Access token in browser JSON | **OPEN — MEDIUM** | Current register/login/refresh route handlers set session cookies but still pass the complete auth result, including `accessToken`, into `sendSuccess`. Preserve native Android token response; browser response should become cookie-only only after session restore is proven. |
| AUTH-RATE-01 — Shared authentication rate limit | **CI-VERIFIED IN CANDIDATE — LIVE CUTOVER PENDING** | PostgreSQL-backed `AuthRateLimitAttempt` rows, HMAC-pseudonymized keys, Serializable transactions with jittered bounded retries, fail-closed storage errors, bounded cleanup. Backend CI #1203 (run `52893957274`) passed in-memory and two-independent-client PostgreSQL tests, rolling-window expiry and build. No live migration/deployment. |
| SEC-HEADERS-01 — CSP/HSTS | **PARTIALLY VERIFIED — MEDIUM** | Admin response has strict CSP and frame protections. Global API headers include nosniff, frame denial, Referrer-Policy and Permissions-Policy. HSTS and deployed patient static-site headers remain unverified; do not add CSP/HSTS or alter media/location permissions until actual deployed headers and asset origins are confirmed. |
| AUTH-SESSION-01 — Browser refresh/cookie origin | **PENDING — HIGH / DEPLOYMENT VERIFICATION** | The original same-origin routing and cookie-storage diagnostic remains unresolved; PR #294 remains Draft/unmerged. Do not change CORS, cookie policy, API base, PR #294 or deployment configuration in this audit. Verify actual origin routing and browser cookie behavior before changing the JSON token contract. |

### Controls reconfirmed in current source

- Marketplace Support Admin API response excludes patient address and clinical notes; regression assertions exist in `phase11-partner-marketplace.test.ts`.
- Refund replay tests cover exact replay, changed payload, different requester and cross-booking replay.
- Dispute tests cover duplicate resolution, duplicate active dispute and concurrent active-dispute creation.
- The Phase A disposable migration workflow verifies the partial unique index in fresh and upgraded databases.
- Audit sanitizers still do not recursively traverse arrays; privacy workflow records still use direct AuditLog payload storage.
- Browser auth routes still return accessToken in JSON despite setting cookies; native Android compatibility remains an explicit constraint.

### Revised Phase B implementation order — candidate fixes and remaining verification

1. **SEC-06:** design and implement dedicated encrypted privacy request storage; define role access; plan safe historical backfill/redaction. Production backfill remains separately gated.
2. **AUDIT-ARRAY-01:** consolidate recursive redaction for objects and arrays; cover all audit-log response paths.
3. **SEC-04 residual:** align the embedded Admin dashboard Support Admin capability with the backend and TypeScript helper; add asset-level and API regression tests.
4. **SEC-HEADERS-01:** derive CSP/HSTS from actual served origins/assets and required media/location permissions; test admin and patient workflows.
5. **AUTH-RATE-01:** candidate implementation and CI verification complete; live cutover remains separately gated.
6. **AUTH-SESSION-01:** resume the existing PR #294 browser diagnostic only; do not alter its branch/PR or deployment settings without a separate approved change plan.
7. **AUTH-JSON-01:** after session restore is proven, split browser cookie-only and native Android token response contracts; add client contract tests.

SEC-02, SEC-03 and DB-01 are not to be reimplemented. Keep their regression tests and migration protections. Existing PR #289 and PR #294 remain Draft/unmerged. No source fix, live database write, migration, merge, deployment, settings change, real refund or payout was performed during this revalidation. The Phase B audit findings are now consolidated; implementation can proceed in the revised order on the implementation branch, one security system at a time, with full tests and disposable PostgreSQL evidence.


## SEC-06 implementation checkpoint — 2026-12-31

Candidate implementation changes are on this branch only and are not yet verified:

- Added dedicated `PrivacyRequestRecord` model and additive migration `20261231000000_privacy_request_encrypted_store`.
- Account lifecycle, data-rights and grievance request payloads are now written as AES-256-GCM encrypted JSON to that table. The key is independent from JWT and marketplace field-encryption secrets; staging/production fail closed if `PRIVACY_DATA_ENCRYPTION_KEY` is missing, weak, placeholder, or reused.
- Generic AuditLog entries contain only request type, status, event, and reference ID. Legacy privacy AuditLog payload details are masked by the generic admin audit endpoint.
- Patient and admin privacy reads support encrypted records plus backward-compatible legacy reads during backfill.
- Added `backend/scripts/backfill-privacy-audit.mjs`. It defaults to dry-run; `--apply` is explicit. It encrypts each valid legacy payload and only then clears the PII from that legacy AuditLog row in the same database transaction. Malformed rows are not scrubbed and are reported for manual review.
- Added initial regression assertions for encrypted grievance, data-rights and account request payloads and legacy audit masking.
- The disposable migration workflow is updated for 28 migrations and checks that `PrivacyRequestRecord` exists.

**Not done:** No backfill command has been run. No key has been provisioned in Render/Neon. No live database migration, production/staging data mutation, deployment, merge or PR creation has occurred. The finding remains **verification pending** until CI, PostgreSQL tests, schema drift, and backfill dry-run behavior are verified.


### SEC-06 final candidate verification — 2026-12-31

**Exact verified branch head:** `e95af9aea5e22ad4c5f08f0517ad9534513bdfd8`.

- [Backend CI #1187](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52881428180): success.
  - Prisma migration to disposable CI PostgreSQL: success.
  - Prisma Client generation: success.
  - Backfill utility syntax check (`node --check`): included in the test command and passed.
  - Backend tests: **176 passed, 0 failed, 0 cancelled**.
  - TypeScript/backend build: success.
- [Migration Baseline #36](https://github.com/shubhamjoshi0312-pixel/Nityau-health-care-/actions/runs/52881428167): success.
  - Fresh install and 15-file deployed baseline upgrade to current 28-migration candidate: success.
  - Migration ledger: 28 successful rows in both disposable databases; no unfinished or failed rows.
  - Fresh and upgraded schema comparison: identical.
  - Prisma migration-to-schema drift SQL: empty (only the empty-migration comment).
  - Artifact: `ayuvdwar-phase-a-schema-evidence`, ID `18295297635`.

**SEC-06 candidate implementation status:** code, tests and disposable database gates PASS.

**Live cutover status:** BLOCKED / NOT RUN. `PRIVACY_DATA_ENCRYPTION_KEY` has not been provisioned in Render/Neon. No staging/production migration, legacy-data dry-run, backfill, AuditLog scrubbing, deployment or secret configuration change has occurred. Before any live rollout: provision the independent key through the approved secret process; take and verify a database backup; apply the additive migration through a separately approved release; run the backfill utility without `--apply` and review counts; only after explicit authorization run `--apply`; verify no legacy privacy rows retain non-null PII payloads and reconcile encrypted record counts. Never log or export plaintext payloads. Keep malformed legacy rows untouched for manual review.

Do not rotate `PRIVACY_DATA_ENCRYPTION_KEY` without a planned decrypt/re-encrypt procedure and verified backup. Do not merge, deploy, or apply this migration to a live database as part of this candidate-only work.


## AUDIT-ARRAY-01 implementation checkpoint — 2026-12-31

- Introduced `backend/src/common/utils/audit-redaction.util.ts` as the single shared sanitizer.
- Replaced the duplicate write-time and read-time recursive-object-only sanitizers with the shared utility.
- The sanitizer now traverses arbitrarily nested arrays and objects, uses the union of the former forbidden-key sets, preserves non-sensitive values, converts Date values to ISO strings, and omits circular or excessive-depth values rather than recursing indefinitely.
- Expanded Phase 12 regression coverage for nested arrays at AuditService write time and raw legacy-like nested-array payloads at the Admin Audit API read boundary.
- Candidate source commit: `4235a5b6a697219ba571f480448af6c3bd276ed1`. Import-order cleanup follows in the next commit.
- No deployment, merge, live DB changes, or production/staging operations were performed. Finding remains verification pending until CI succeeds.


## AUTH-SESSION-01 / AUTH-JSON-01 candidate implementation checkpoint — 2026-12-31

This checkpoint supersedes the earlier pending-only descriptions of AUTH-SESSION-01 and AUTH-JSON-01 above. Candidate changes remain on `implementation/ayuvdwar-phase-a-baseline` only.

### Implemented in candidate source

- Backend CORS now accepts only canonical exact origins from `WEB_APP_ORIGIN`, enables credentials only for those origins, handles preflight explicitly, and varies responses by Origin.
- `verifySameOriginHeader` compares full normalized origins (scheme, host and port), ignores untrusted forwarded-host values, rejects opaque/malformed origins, and fails closed when both Origin and Referer are absent.
- Added `GET /api/v1/auth/csrf`: requires an allowlisted browser Origin, issues a host-only readable CSRF cookie, returns the CSRF token, and sends no-store headers.
- Browser register/login/change-password responses omit accessToken and return only the CSRF token needed by the browser. Browser refresh rotates the refresh cookie and returns the refreshed CSRF token but never the access token or refresh credential.
- Native requests without browser-origin signals retain the JSON accessToken Bearer contract.
- Website API requests use `credentials: include`, obtain CSRF tokens through the API bootstrap endpoint rather than reading an API-host cookie, keep the CSRF token in volatile memory, and use the rotated CSRF token when retrying a request after refresh.
- Refresh response classification now accepts the cookie-only browser contract and requires a valid rotated CSRF token.
- Regression tests were updated to send explicit same-origin headers for cookie-authenticated mutations; refresh tests assert that browser JSON does not expose accessToken; CSRF/CORS and missing-origin/exact-port tests were added.

### CI evidence and remaining verification

- Backend CI run **52903028731**, tested commit `7f42ae3d4ff34b9dfb4424c1caebc0b20b8af98d`: success.
  - Disposable PostgreSQL migrations: success.
  - Prisma Client generation: success.
  - Backend automated tests: **180 passed, 0 failed**.
  - TypeScript/backend build: success.
- A subsequent small CORS-cache correctness change (`Vary: Origin` on both allowed and denied responses) and its assertions are newer than that successful run; the newest commit still requires CI verification.
- Website-specific CI was not run: the existing Website CI workflow is restricted to the `staging/render-free-backend` branch and no PR was created. The website TypeScript/Vite build remains pending.
- Actual browser verification remains blocked until an API custom domain under the AYUVDWAR website domain is provisioned with TLS and the exact website origin and API base URL are configured. No DNS, Render, environment variable, TLS, or live cookie settings were changed.
- Required runtime acceptance remains: browser login; cookie attributes and acceptance; reload restores `/auth/me`; expired access token rotates refresh once; replay is rejected; CSRF and untrusted origins fail; logout revokes and clears cookies; Android Bearer response remains unchanged.

**Status:** backend candidate implementation substantially in place; latest post-CI changes pending rerun; website build and real-domain browser acceptance pending. No merge, PR creation, deployment, live migration, secret change, real payment, refund, or payout was performed.


## Browser session candidate — website and backend CI checkpoint, 2026-12-31

This is the latest CI checkpoint for the candidate implementation. It supersedes the earlier note that the Website build had not run.

- Candidate tested commit: `d37acc1fa02409d2381550c6dbc7e1d8986108d8`.
- Website CI **#1059**, run `52903809594`: success.
  - Website unit tests: success.
  - TypeScript type-check and Vite production build: success.
- Backend CI **#1241**, run `52903809656`: success.
  - Disposable PostgreSQL migrations: success.
  - Prisma Client generation: success.
  - Backend tests: **180 passed, 0 failed**.
  - Backend TypeScript/build: success.
- Website CI was enabled on this isolated implementation branch by adding it to the workflow branch filters; the existing staging branch trigger remains unchanged.
- Two earlier website build attempts exposed a stale TypeScript declaration for `classifyRefreshResponse`. The declaration was corrected to `csrfToken`; the temporary unsafe cast was removed. The successful run above includes the corrected declaration and typed refresh result.
- No live Render, DNS, TLS, environment-variable, database, or production configuration was changed.

### Remaining AUTH-SESSION-01 acceptance gates

1. Confirm and provision the intended API custom domain under the website's registrable domain, with TLS. Current Render metadata did not establish that this domain is attached.
2. Configure the exact staging and production website origins and the API base URL through separately authorized deployment configuration.
3. In a real browser, verify login cookies and attributes, reload restoring `/auth/me`, access-token expiry and refresh rotation, refresh replay rejection, CSRF/untrusted-origin rejection, logout revocation/cookie clearing, and Android Bearer compatibility.
4. Verify deployed website security headers (including HSTS and camera/microphone/geolocation policy) independently of API headers.

**Status:** Candidate backend and website code pass their CI suites. AUTH-SESSION-01 is not runtime-verified and Phase B is not complete until the real-domain browser acceptance gates pass. No PR was created; no merge, deployment, live migration, credential/secret change, payment, refund, or payout was performed.
