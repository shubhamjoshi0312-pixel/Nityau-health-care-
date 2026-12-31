# AUTH-SESSION-01 — Staging Browser Acceptance and Rollback Plan

Date: 2026-12-31
Status: PLAN ONLY — no DNS, Render, environment, code deployment, or database operation is authorized by this document.

## 1. Objective

Verify the candidate browser cookie-session implementation end to end on isolated staging before any production rollout. Preserve the native Android Bearer-token contract. Do not use real patient data, real payments, or production accounts.

## 2. Proposed staging topology

- Website: `staging.nityaayu.co.in` (proposed; not confirmed or configured).
- API: `api-staging.nityaayu.co.in` (proposed; not confirmed or configured).
- Website Render service: existing staging Static Site.
- API Render service: existing staging Backend Web Service.

The exact Render-provided CNAME targets must be copied from each service's Custom Domains screen after the domain is added. Do not guess targets or publish DNS records based on this plan. Confirm domain quota, ownership, DNS provider, and TLS status first.

## 3. Pre-change gate

Before any operational change, record and independently verify:

1. Current deployed website and backend commit SHAs and service IDs.
2. Auto-deploy remains disabled; candidate branch is not the deployed branch.
3. Current values are not needed for this plan; inspect only variable names and have an authorized operator securely verify the exact values.
4. DNS provider access and domain ownership are available.
5. Existing DNS records and TTLs are exported/snapshotted.
6. A rollback operator and maintenance window are identified.
7. A staging-only test user exists with synthetic data and no real clinical records.
8. API and website have working health checks and a known-good rollback commit.

Do not print secrets, cookie values, JWTs, UPI values, or personal data in logs or evidence.

## 4. Configuration change plan — not executed

After separate explicit approval:

1. Add the proposed website and API custom domains to the correct Render services.
2. Obtain the exact CNAME targets from Render; add only those DNS records at the authoritative DNS provider.
3. Wait for Render domain verification and TLS certificate issuance. Do not proceed while TLS is pending or invalid.
4. Configure the website API base URL to the staging API origin.
5. Configure backend allowed website origin and CORS origin to the exact staging website origin, including scheme and hostname; do not use wildcard origins.
6. Verify cookie Domain is host-only (omit Domain), Path is appropriate, Secure and HttpOnly are enabled for session/refresh cookies, and SameSite is selected based on actual site relationship and CSRF design. CSRF token cookie must be readable by the website only if the implementation requires it; never place access/refresh credentials in readable cookies.
7. Review trusted proxy configuration and forwarded-header handling; do not broaden trust beyond the known Render proxy topology.
8. Keep production origins and production service settings unchanged.

Do not set SameSite=Strict or Lax by assumption. Confirm the browser's same-site calculation for the actual custom domains and test the intended cross-origin fetch behavior.

## 5. Browser acceptance matrix

Use a clean browser profile and synthetic staging account. Capture pass/fail and sanitized evidence only.

| ID | Test | Expected result |
|---|---|---|
| B01 | Open staging website over HTTPS | Valid certificate; no mixed-content warnings |
| B02 | Browser login | Session/refresh cookies accepted; HttpOnly, Secure, host-only; no credential in JSON |
| B03 | Inspect browser storage | No access/refresh token in localStorage, sessionStorage, IndexedDB, or JS-readable cookies |
| B04 | Reload page | `/auth/me` restores the same authenticated synthetic user |
| B05 | Expire access session | Refresh rotates cookie and CSRF token once; user remains authenticated |
| B06 | Replay old refresh cookie | Rejected; old refresh credential cannot be reused |
| B07 | Missing/invalid CSRF on cookie mutation | Request rejected |
| B08 | Untrusted Origin / wrong scheme / wrong port | CORS and same-origin protections reject request |
| B09 | Logout | Server revokes refresh family and clears relevant cookies |
| B10 | Use browser Back/reload after logout | User remains signed out |
| B11 | Native Android login | Existing Bearer JSON contract remains compatible |
| B12 | Admin/support roles | Role permissions and PHI redaction remain enforced |
| B13 | Response headers | HSTS and required security headers verified on the actual website origin |
| B14 | Camera/microphone/geolocation | Permissions policy allows only intended consultation/location flows; unrelated pages remain restricted |
| B15 | Cross-browser smoke test | Supported Android Chrome and desktop Chrome/Firefox/Safari behavior recorded |

A failed test blocks the rollout. Do not weaken CSRF, CORS, cookie flags, or refresh replay protections to make a test pass.

## 6. Evidence and exit criteria

Record:
- UTC timestamp, browser/version, environment, candidate SHA, service deployment SHA.
- Test ID, expected result, actual result, PASS/FAIL, sanitized screenshot or redacted network evidence.
- Cookie attribute names only; never export cookie values.
- Sanitized response headers; remove Set-Cookie values and authorization headers.
- Server-side audit event IDs where useful, without personal data.

AUTH-SESSION-01 can be marked runtime-verified only when all B01–B15 applicable tests pass, Android compatibility passes, and the deployed security-header policy is confirmed. Candidate CI success alone is not runtime acceptance.

## 7. Rollback plan

Trigger rollback immediately if login loops, session leakage, unexpected cross-origin access, refresh replay succeeds, CSRF can be bypassed, Android login breaks, TLS fails, or patient/admin access is disrupted.

1. Stop further testing and disable access to the affected staging test account.
2. Restore the previous known-good website API base URL and backend origin/CORS configuration from the recorded pre-change snapshot.
3. Revert only the DNS records introduced for this staging change to their exact prior values; do not delete unrelated records. Allow for DNS TTL/cache propagation.
4. If a candidate deployment was separately authorized, redeploy the recorded known-good staging commits. Do not merge or rewrite PR #289 or PR #294.
5. Verify old staging health checks, login/logout behavior, Android contract, and security headers.
6. Revoke synthetic test sessions and rotate any staging-only test credentials if exposure is suspected.
7. Preserve sanitized logs and document the cause before retrying.

Do not roll back by editing migration history or deleting database tables. This plan requires no database migration. If a later separately approved change includes a migration, it must have its own backup, forward-fix, and rollback assessment.

## 8. Explicit exclusions

This plan does not authorize:
- DNS changes, Render custom-domain changes, TLS/configuration changes, environment-variable updates, deployments, merges, PR creation, or branch changes.
- Production changes of any kind.
- Live database migrations, privacy backfill, data scrubbing, or secret provisioning.
- Real patient data, payments, refunds, settlements, or payouts.

## 9. Current blocker

Render service metadata previously confirmed the two existing staging services and their environment-variable key names, but did not establish that either proposed custom domain is attached or that TLS is issued. The DNS provider and exact CNAME targets are not yet confirmed. Therefore the browser acceptance phase remains blocked until an authorized operator completes domain provisioning and configuration.

## 10. Update — 2026-12-31: website domain verified; backend custom domain deferred

Operator-provided Render screen evidence confirms:
- `staging.nityaayu.co.in`: Verified Status = Verified; Certificate Status = Certificate Issued.
- DNS is managed through GoDaddy.
- The operator does not authorize or want a Render plan upgrade at this time.

Therefore:
1. Treat the website custom domain as verified, based on the operator-provided dashboard status. This does not itself prove application runtime behavior.
2. Do not add or attempt to force `api-staging.nityaayu.co.in` if Render requests a paid plan or upgrade. No plan upgrade, paid add-on, or billing change is permitted.
3. Keep the existing backend `https://nityaayu-backend-staging.onrender.com` as the current API origin unless a no-cost alternative is independently verified.
4. The resulting website-to-API request is cross-site. A credentialed CORS configuration and `SameSite=None; Secure` cookies may still be blocked by browser third-party-cookie controls. This topology is not accepted as a reliable session-restore solution without real browser evidence across supported browsers.
5. Do not weaken CSRF, CORS, cookie, refresh-rotation, or replay protections to make the cross-site topology pass.
6. Before runtime acceptance, evaluate a genuinely free same-site/BFF alternative (for example, a free edge proxy only if its free limits, custom-domain requirements, data handling, and operational constraints are verified). Do not provision it or change DNS without separate approval.
7. The public web inspection attempt could not retrieve either staging website or backend health endpoint in this environment. No runtime health/header/browser result is claimed from that attempt.

### Current gate

- Website domain DNS/TLS: PASS based on operator-provided Render dashboard status.
- Backend custom domain: DEFERRED; no paid upgrade.
- Candidate CI: Backend CI and Website CI completed successfully on candidate commit `0601960f0007a05814150ad26d6b7dbe40b01aa9` (push event).
- Browser acceptance B01–B15: NOT RUN / NOT VERIFIED.
- AUTH-SESSION-01 runtime exit: BLOCKED pending a no-cost, reliable browser session topology and real browser tests.

## 11. Render Free-plan capability clarification — 2026-12-31

Official Render documentation reviewed after the previous update:
- Free web services support custom domains and managed TLS certificates.
- Hobby workspace includes two custom domains; additional custom domains are listed at USD 0.25/month each.
- Free web services spin down after 15 minutes without inbound traffic and typically take about one minute to spin back up.

References:
- https://render.com/docs/free
- https://render.com/docs/custom-domains

Interpretation:
- A backend custom domain does not inherently require upgrading the backend compute instance from Free.
- If the dashboard asks for a workspace-plan change or an additional-domain charge, do not accept it. First inspect the workspace's current custom-domain allocation and determine whether the limit is already consumed.
- This clarification does not authorize adding the backend domain, paying for an extra domain, changing DNS, or changing the workspace plan.
- Free backend cold-start behavior must be considered in browser acceptance; distinguish a cold-start delay from an authentication/session failure.
