# AYUVDWAR Website & Patient Portal Audit

Audit date: 2026-12-08
Scope: read-only inspection of `main` website React portal and connected marketplace API contracts. This is a code-level audit, not a live browser/device QA run.

## Confirmed strengths

- Website uses an in-memory access token; `website/src/api/client.ts` explicitly avoids localStorage, sessionStorage and IndexedDB for access-token persistence.
- API requests use an AbortController timeout and same-origin credentials.
- Marketplace UTR submissions carry an idempotency key.
- Backend marketplace payment creation stores manual UTR submissions with `verificationStatus: PENDING` and `gatewaySignatureVerified: false`; the submitted UTR is not treated as proof of payment.
- Backend booking sanitizer explicitly decrypts completion OTP only when `options.isPatientOwner` is true. Partner completion responses pass `isPatientOwner: false`, so the patient OTP is not returned in the partner response.
- Website pages and API types expose booking, partner workspace, home-care and medical-record workflows; actual availability still depends on a configured backend and verified partner data.

## Findings requiring product/QA attention

### W-01 — Browser back/forward navigation is not route-aware
`website/src/App.tsx` keeps the active page in React state. Its `popstate` handler resets to HOME (or AUTH) rather than restoring the previous in-app route. The inspected navigation handler does not write route state to browser history. This can make browser Back lose the user's current workflow or return to Home instead of the previous form. Fix by adopting a small tested history-aware route helper or router; preserve auth guards and scroll behavior. Add browser Back/Forward tests for booking, profile and partner pages.

### W-02 — Location data leaves the browser for external map providers
`GoogleMapLocationWidget.tsx` requests browser GPS only after a button action, then sends coordinates to OpenStreetMap Nominatim reverse geocoding. Map embeds and directions open Google Maps with the address/query. The UI must clearly explain this external sharing before GPS capture or map navigation, avoid sending medical notes or patient identity, and provide a manual-address alternative. Confirm Nominatim usage policy/rate limits before production traffic. This is a map search/directions utility, not a live dispatch or verified provider directory.

### W-03 — Do not treat generic service-completion OTP as medicine-delivery proof
Current generic marketplace flow intentionally displays a completion OTP to the patient after a partner marks a service completed; the patient can provide it to the provider for verification. This is a service-completion handshake, not a pharmacy/courier delivery lifecycle. Medicine delivery needs a distinct challenge and API contract. Courier must never receive OTP plaintext or its hash; patient presents it at the doorstep and the server verifies it. Do not reuse generic `confirm-otp` routes for courier proof.

### W-04 — Payment language must continue to show pending verification
The website labels the submitted channel as `MANUAL_UTR_VERIFIED`, but backend creates the ledger entry with `PENDING` verification and `gatewaySignatureVerified=false`. The patient UI should emphasize “UTR submitted — awaiting admin verification”, never “payment verified” merely because the UTR was entered. Preserve idempotency and never trust screenshots or UTR text as automatic payment evidence.

### W-05 — Website routing and real API integration need end-to-end tests
The website route table is manually maintained in `App.tsx`, and pages call separate patient/partner/marketplace APIs. Build success alone does not prove the deployed API base URL, CORS origin, authentication refresh/logout, consent gates, role access, and booking lifecycle all work together. Before release, run patient and partner browser tests against staging using synthetic accounts and non-real patient data.

## Release verification checklist

- [ ] Test browser Back/Forward on all in-app routes and mobile browser navigation.
- [ ] Test GPS denied, timeout, unsupported browser, reverse-geocoding failure and manual address fallback.
- [ ] Verify external-location disclosure is visible before any GPS/map sharing.
- [ ] Test UTR submit, duplicate submit, admin reject and admin verify; patient must see pending until verified.
- [ ] Confirm patient completion OTP is visible only to the booking owner and absent from partner/admin API responses.
- [ ] Confirm no prescription, diagnosis, clinical notes or OTP secrets are sent to delivery partners.
- [ ] Run bilingual mobile/desktop smoke tests, keyboard/accessibility checks, API outage handling and logout/session-expiry tests.
- [ ] Verify deployed website and backend point to the intended staging environment; do not enable production payment or real patient data before release gates.

## Current scope boundary

No website runtime source, backend source, Prisma schema, migration, environment variable, hosting configuration, or production data was changed during this audit. Findings above are code-review observations; browser/device QA and live staging verification remain outstanding.
