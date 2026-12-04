# NityaAyu Security Review — Production Release Gate

**Review date:** 2026-12-04  
**Scope:** Read-only review of the GitHub `main` branch and the current marketplace-price PR. This is a code-review snapshot, not a penetration test, compliance certification, or production approval.

## Controls observed in source

- Access-token verification checks token signature/expiry and the configured issuer/audience; the auth middleware also checks token revocation and active account state when the database is connected.
- Role-based route authorization is present. The repository includes a FINANCE_ADMIN clinical-data firewall and tests covering cross-account isolation and privacy boundaries.
- Browser Admin sessions use an HttpOnly session cookie, SameSite=Strict, CSRF double-submit checks, and Origin/Referer validation for cookie-authenticated state changes.
- Admin pages set a restrictive Content-Security-Policy, no-store caching, frame denial, and content-type/referrer security headers.
- Production/staging startup rejects missing/placeholder JWT secrets and invalid PostgreSQL URLs; TEST_HARNESS is rejected as a production SMS OTP provider.
- Initial SUPER_ADMIN bootstrap is disabled unless a sufficiently long server-side token is configured, checks the token in constant time, and locks after the first SUPER_ADMIN is created.
- Admin audit details have a sensitive-key sanitizer; account and clinical workflow tests cover multiple security invariants.

## Risks and release blockers still requiring work

1. **Distributed authentication throttling:** the current auth rate limiter stores counters in process memory. It protects a single running process, but counters are not shared across multiple server instances and reset on restart. Before horizontal scaling/public production, move throttling and lockout state to a shared durable store or managed edge/WAF and test multi-instance behavior.
2. **Admin account hardening:** the inspected browser login is mobile + password. Add and test mandatory MFA or an equivalent strong second factor for SUPER_ADMIN and privileged admin roles before real patient data is accessible. Add recovery procedures that do not weaken bootstrap controls.
3. **Operational verification:** no GitHub Actions run was returned for the current PR head. Run the complete backend tests, production build, Android unit/instrumentation tests, and release builds in a controlled CI environment; inspect failures rather than assuming prior phase test counts still apply.
4. **Dependency and supply-chain checks:** run dependency vulnerability review (including lockfile audit), secret scanning, static analysis, and license review. Review all findings and pin/upgrade dependencies deliberately.
5. **Production infrastructure:** deploy only behind HTTPS; configure strict TLS, trusted proxy hop count, secret manager, least-privilege database credentials, private database networking, firewall rules, and separate staging/production environments. Never use a committed `.env`.
6. **Backup and recovery:** configure encrypted automated backups, retention, point-in-time recovery where available, and perform a documented restore drill before storing patient records.
7. **Privacy and clinical governance:** verify consent versioning, patient access/correction/deletion workflows, retention/legal holds, access audit, breach response, grievance contact, provider verification, clinical escalation, and incident response with qualified reviewers.
8. **OTP and account recovery:** SMS OTP is currently explicitly disabled in the environment template. Do not enable patient production onboarding until an approved Indian SMS/DLT provider, template/entity registration, delivery monitoring, abuse controls, and recovery flow are configured and tested.
9. **Payment integrity:** keep payment gateway webhook signature verification, idempotency, reconciliation, refund and settlement controls under integration tests. Do not accept screenshots/UTR alone as proof of payment.
10. **Public website and app release:** this source review confirms an embedded Admin dashboard at `/admin`; it does not confirm a deployed public patient-facing website or live API. Verify the actual website entry point, DNS, HTTPS, privacy/terms pages, app API configuration, production signing key, and release distribution before launch.

## Required verification evidence

- Green CI run for backend tests/build and Android test/release build.
- Security test report for authentication, authorization, IDOR, CSRF, XSS, rate limits, session revocation, admin role boundaries, and patient-data access.
- Dependency/secret scan results reviewed and resolved.
- Successful encrypted backup restore drill.
- Production HTTPS/API health and readiness checks.
- Approved privacy/terms/grievance details and clinical governance sign-off.
- Verified provider credentials and service availability for the pilot area.

## Release decision

**Not approved for real patient data or public production yet.** The repository contains meaningful security controls, but code inspection alone cannot prove they are correctly configured in a deployed environment. Keep the pilot in synthetic/test data until every applicable release gate above has evidence.
