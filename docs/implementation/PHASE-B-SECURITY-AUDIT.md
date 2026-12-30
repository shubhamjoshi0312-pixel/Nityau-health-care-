# AYUVDWAR Phase B — Security & Authentication Audit

**Working branch:** `implementation/ayuvdwar-phase-a-baseline`  
**Audit basis:** current working-branch source, Prisma schema, tests, staging Render service metadata, and read-only staging Neon aggregate queries.  
**Mode:** Audit only. No Phase B source fixes, database writes, deployments or setting changes have been performed.

## Executive status

Phase A's 25-migration candidate is verified on disposable PostgreSQL. Phase B audit confirms several security defects requiring a consolidated fix set before implementation.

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

### AUTH-SESSION-01 — Browser cookie refresh depends on same-origin API routing
**Severity: High / deployment verification pending**

- Browser API requests use `credentials: 'same-origin'`.
- Backend CORS intentionally does not allow credentialed cross-origin requests; cookies are SameSite=Strict.
- Render has a `VITE_API_BASE_URL` key on the staging website, but the safe Render environment listing returns key names only, not values. The website and backend are separate Render origins.
- If the configured API base is the separate backend origin, browser cookies will not be sent; in-memory access-token login may work until expiry, but page reload/refresh restoration will fail.
- PR #294 remains Draft/unmerged and the earlier Chrome cookie-storage diagnostic is unresolved.

**Disposition:** do not modify PR #294 or change cookie/CORS settings in this phase. Keep this item pending the existing browser diagnostic and exact deployment-origin verification.

### AUTH-JSON-01 — Browser login response includes the access token in JSON
**Severity: Medium**

- Auth register/login/refresh responses include `accessToken` in JSON even when browser cookies are also set.
- The website keeps the token in memory rather than localStorage, but it remains readable to page JavaScript and therefore to successful XSS.

**Fix direction:** once same-origin/cookie session restoration is verified, return cookie-only browser sessions while preserving the native Android token contract. Add browser/native response contract tests. Do not break the current web client before the session-restore path is proven.

### AUTH-RATE-01 — Authentication rate limiter is process-local
**Severity: Medium**

- `AuthRateLimiter` stores buckets in an in-memory Map.
- Limits reset on process restart and are not shared across multiple backend instances.

**Fix direction:** evaluate a zero-budget shared persistent limiter (PostgreSQL-backed atomic counters or an existing edge control) and test multi-instance behavior. Do not add paid infrastructure without separate approval.

### SEC-HEADERS-01 — Baseline headers exist, but CSP and HSTS are absent
**Severity: Medium**

- API sets nosniff, frame denial, referrer and permissions policies.
- No Content-Security-Policy or Strict-Transport-Security is configured in the inspected app middleware.

**Fix direction:** add a compatible admin-specific CSP after reviewing the served HTML/JS/CSS; add HSTS only for confirmed HTTPS hostnames. Do not apply a policy that blocks required patient video, camera, microphone or geolocation workflows.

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
