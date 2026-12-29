# AYUVDWAR Live Doctor Consultation — Repository Audit & Implementation Plan

## Scope
Add real-time doctor audio/video consultation to the existing AYUVDWAR web and Android applications without replacing authentication, patient records, partner profiles, lab workflows, pharmacy workflows, or the existing payment ledger.

Non-negotiable product constraints:
- No SMS OTP and no WhatsApp API for consultation alerts or workflow.
- Use existing authenticated users and role-based access.
- In-app inbox + FCM + Web Push + authenticated WebSocket delivery.
- Doctor verification must be admin-approved before public listing.
- All payment, timeout, refund, completion, and prescription state changes are server-authoritative.
- Hindi-first UI with English/Hinglish-ready translation keys.

## Repository facts verified on 2026-12-19
- Repository: `shubhamjoshi0312-pixel/Nityau-health-care-`
- Default branch: `main`
- Backend: Express + TypeScript + Prisma 5.22 + PostgreSQL.
- Existing user roles include `DOCTOR`, `PATIENT`, `SUPER_ADMIN`, `FINANCE_ADMIN`, `OPERATIONS_ADMIN`, and `CLINICAL_ADMIN`.
- Existing `PartnerProfile` already stores partner category, encrypted registration number, hashed/masked license number, authority, qualification, verification status, public-listing state, schedule, payout accounts, commission overrides and marketplace relations. Prefer extending/reusing this profile for doctors; do not create a duplicate doctor identity.
- Existing `Patient` records are linked to `User`.
- Existing `PatientNotification` is a persistent, deduplicated Hindi/English in-app notification inbox.
- Existing marketplace models include commission configuration, payment ledger, webhook receipts, refunds, partner settlement ledger, payout requests and disputes. These should be reused where their existing foreign-key semantics fit; do not force a consultation into `MarketplaceBooking` because that model requires a service catalog and availability slot.
- Existing private medical-record module and Google Drive storage integration should be reused for consultation attachments and finalized prescription PDFs after checking its ownership/share APIs.
- Backend currently mounts auth, patient, admin, marketplace, privacy and medical-record routers in `backend/src/app.ts`.
- The backend API currently keeps `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. The website is deployed as a separate static site, so the document-serving host's response headers—not the API response header—must be checked before browser RTC is enabled. Keep API permissions closed; later allow camera/microphone only on the trusted website origin/path using the static host's header configuration.
- Existing LiveKit Cloud project: `AYUVDWAR Video Consultation`, project ID `p_1b41b5sg1al`, URL `wss://ayuvdwar-video-consultation-mw4ni2w8.livekit.cloud`.
- LiveKit project has `disableTokenEndpoint=true`, `enableAutoCreate=true`, analytics enabled, no webhook destinations, `userDataRegion=us`, no pinned media regions, and user-data recording enabled. The backend must issue participant tokens; never enable a public sandbox token endpoint. Review recording/analytics settings and regional latency/data obligations before production. Do not assume the user-data region is the same as the media SFU route.
- Backend dependencies currently do not include LiveKit server SDK, Socket.IO, FCM Admin, or a payment gateway SDK. No consultation routes or consultation/prescription models were found in the inspected schema/modules.

## Architecture decisions
1. Keep `User`, `Patient`, and `PartnerProfile` as the identity foundation.
2. Add a doctor-consultation domain module with separate consultation lifecycle and financial records.
3. Reuse `PartnerProfile` for doctor verification and payout identity; add a doctor-specific settings/availability relation rather than duplicating registration credentials.
4. Keep consultations separate from `MarketplaceBooking` to avoid false catalog/slot dependencies.
5. Reuse the existing partner payout account and payout request process where practical by adding a consultation-settlement relation, after confirming the existing payout service can safely aggregate multiple settlement sources.
6. Use a dedicated immutable consultation financial ledger with integer paise, idempotency keys, provider references, and auditable state transitions. Do not describe an internal balance as a regulated escrow account.
7. Payment design must support the provider's actual authorization/capture/void/refund capabilities. If authorization is not supported, capture and refund must be modelled explicitly; never represent an uncollected amount as held funds.
8. Use a durable outbox for notification fan-out. FCM/Web Push/WebSocket are delivery channels; the database is the source of truth.
9. Use LiveKit room tokens minted only by the backend after authorization and acceptance. Room names must be unguessable; tokens short-lived and participant-scoped.
10. Consultation completion must require server-recorded participant/session evidence plus doctor completion, with explicit handling for very short failed calls. A client-side timer alone cannot trigger settlement.
11. Prescription voice transcription is a draft-assistance tool only. The doctor reviews, corrects, and finalizes the prescription.
12. Use verified catalog IDs for lab orders and structured medicine items for pharmacy queues. Patient confirms each downstream order independently.

## LiveKit blockers / pre-production actions
- Add server-side LiveKit SDK and token minting service; keep API secret only in backend secret store.
- Configure and verify a signed LiveKit webhook receiver for room/participant lifecycle events.
- Test Android and browser connectivity on weak 4G, including TURN fallback and audio-only downgrade.
- Review project analytics and user-data recording against consultation privacy policy.
- Measure end-to-end call quality from Rajasthan; project metadata currently reports user-data region US and no pinned regions.
- Do not change the project's region or recording settings without an explicit migration/retention review.

## Implementation sequence
### Milestone A — additive schema foundation
- Add consultation status/mode enums.
- Add doctor consultation settings and live availability fields/records related to existing PartnerProfile.
- Add Consultation, ConsultationEvent, ConsultationPayment, ConsultationFinancialEntry, Prescription, PrescriptionItem, FollowUpAccess, and OutboxEvent models.
- Add relations to existing Patient, PartnerProfile, User, and existing payout request only where referential semantics are verified.
- Create an additive Prisma migration with indexes and constraints; no destructive changes or production migration.

### Milestone B — backend lifecycle
- Doctor discovery and availability endpoints.
- Atomic doctor lock/accept logic and heartbeat expiry.
- Payment provider adapter and verified webhooks.
- 120-second timeout worker with idempotent authorization void/refund.
- LiveKit token endpoint and signed webhook receiver.
- Consultation event history and notification outbox.
- Admin verification and operational review endpoints.

### Milestone C — prescription and ecosystem
- Draft transcription API and doctor review/finalize workflow.
- Secure prescription PDF generation/storage.
- Prescription-to-lab-cart mapping against approved catalog IDs.
- Prescription-to-pharmacy request with prescription validation and patient confirmation.
- Follow-up messaging with a doctor-defined 3–7 day expiry.

### Milestone D — web and Android
- Hindi-first patient discovery and emergency warning.
- Doctor online/busy/offline toggle, incoming-call screen and earnings.
- Patient call screen with audio-only fallback, network state and secure document sharing.
- FCM/Web Push/in-app notification recovery.
- Same lifecycle/status labels and permissions on Android and web.

### Milestone E — quality gates
- Prisma schema validation and migration deploy on staging only.
- Backend unit/integration tests for race conditions, idempotency, timeout/refund, webhook replay and RBAC.
- Web typecheck/build and Android build/test.
- End-to-end calls on two physical devices, background/foreground push, network interruption and reconnect.
- Financial reconciliation tests for commission, refund, payout and failed payout.
- Privacy, consent, audit and access-control tests.
- Production release only after staging sign-off.

## Explicitly unresolved before production
- Payment provider and its marketplace authorization/capture/split-settlement capabilities.
- Whether consultation payment should be gateway-authorized or captured immediately.
- FCM project/server credentials and Web Push VAPID configuration availability.
- Actual doctor registration verification process and admin authority.
- Regional latency and data-retention acceptance for the existing LiveKit project.
- Whether existing payout services can aggregate the new consultation settlement records without changing current lab/pharmacy payouts.

## Safety
No production secrets, credentials, medical records, real patient data, or production database changes belong in this branch. No feature should be advertised as live until both Android and website pass the release gates.


## Ring timeout contract (December 2026)

The consultation intent expiry and the live doctor ring deadline are separate fields.
- `expiresAt` is the unpaid booking-intent deadline.
- `ringExpiresAt` is the deadline for a doctor to answer a paid/verified ringing request.
- The trusted payment-confirmation transition must set `status = RINGING` and
  `ringExpiresAt = now + 120 seconds` in the same database transaction.
- The doctor inbox performs an idempotent lazy timeout for expired ring requests:
  `RINGING -> DOCTOR_NO_ANSWER`, writes a consultation event and outbox notification,
  and restores call acceptance only if the doctor's heartbeat remains fresh.
- A scheduled worker is still required for timely timeout when the doctor never opens
  the inbox. Until that worker and trusted payment confirmation are implemented, this
  fallback is not a guaranteed real-time timeout and no paid consultation should be
  advertised as fully operational.


## Verified continuation audit — 2026-12-20

### Media token least-privilege correction
- The consultation token now restricts publishing sources by the persisted consultation mode:
  - `AUDIO`: microphone only.
  - `VIDEO`: camera and microphone.
- `canPublishData` remains explicitly false and the token remains short-lived.
- Automated unit coverage asserts the exact source allow-list for both modes.
- This is a server-side permission boundary; client-side hiding of a camera button is not a security control.

### Release blockers confirmed in repository
- Website `package.json` does not yet include `livekit-client`; no browser call screen can be considered implemented.
- Android SDK dependency and manifest declarations exist, but a user-consented runtime permission flow and actual room UI/track lifecycle still need implementation and device testing.
- The consultation request endpoint currently creates a `PAYMENT_PENDING` intent and explicitly does not initiate payment or doctor ringing. A verified payment adapter, UTR/manual Finance workflow (if selected for this product), authoritative authorization/capture state transition, reconciliation and refund/void handling are not implemented in this consultation module.
- The doctor ring transition must never be enabled by client input or a submitted UTR alone. It must follow server-side Finance/provider verification and an atomic ledger/event/outbox transaction.
- Outbox delivery code currently writes patient in-app inbox notifications. No deployed scheduled worker or confirmed doctor-side delivery channel is present; therefore delivery is not yet continuously active.
- LiveKit webhook/token foundations do not equal a complete call experience. Browser/Android connection, participant track subscription, reconnect, call-end UX, consent and two-device QA remain release gates.

### Current verification boundary
- Website CI passed on commit `412344d016a3b2bd93523f6b2449ea77361d028b`.
- Backend CI was running automated tests at the last check; final conclusion not yet available.
- Android workflow was pending with no job created at the last check; APK build is not verified for this commit.
- Keep this PR Draft and do not deploy or apply its migrations until the release gates and explicit approval are satisfied.

## Payment gate hardening — 2026-12-20

- LiveKit room-token authorization now requires a related consultation payment row in `CAPTURED` state. `AUTHORIZED` alone is insufficient; pending, failed, voided, refunded, or absent payment records fail closed.
- The token route explicitly selects related payment statuses from the database before evaluating room access.
- Regression coverage verifies that both the patient and assigned doctor are denied for every non-captured payment state, even when consultation status is otherwise `ACCEPTED`.
- This is a defensive access gate only. No consultation UTR submission, Finance verification route, payment destination, or payment-to-ringing transition is active. The live consultation payment workflow remains blocked until the official collection destination and audited verification flow are configured.
- Android CI for the previous commit remained queued/pending with no job payload or artifact available; the latest commits require fresh CI verification.


## Consultation payment integration audit — 2026-12-20

A follow-up review compared the consultation payment schema with the existing Marketplace manual-UTR workflow:

- `ConsultationPayment` currently has provider references and idempotency, but no manual UTR, submitter identity, Finance verifier identity, verification timestamp, or rejection reason fields. No consultation-specific UTR submission or Finance verification endpoint is implemented.
- Marketplace `PaymentLedgerEntry.externalReferenceUtr` is unique within that table, but a unique constraint on a separate consultation table would not prevent the same UTR being submitted once in each table. A shared UTR registry (or another database-enforced cross-workflow uniqueness design) is required before enabling both workflows.
- Marketplace's `submitBookingPayment` currently fails closed outside `NODE_ENV=test` until an official AYUVDWAR collection destination is configured. Its Finance verification logic is therefore an architectural reference, not a live collection path that consultation can safely reuse today.
- Consultation booking intentionally remains `PAYMENT_PENDING` with `paymentInitiated: false`; it must not ring a doctor. The room-token guard remains fail-closed and requires a server-recorded `CAPTURED` consultation payment.
- Do not add a payment destination, accept UTRs, transition consultations to `RINGING`, or mark payments captured until the official collection destination and cross-workflow duplicate-UTR design are approved and covered by transactional tests.

Required implementation sequence before enabling collection: establish the approved collection destination; implement database-enforced global UTR uniqueness; record patient submitter and Finance verifier audit identity; atomically validate amount/currency/consultation and handle duplicate/replay/late-payment races; write balanced 5% commission and doctor-earning ledger entries; enqueue in-app notifications; and test rejection, expiry, cancellation, refund, and idempotent verification. No SMS notifications are part of this workflow.


## Release-gate revalidation — 2026-12-20

- Revalidated the current PR branch head and the doctor acceptance route. The backend defines `DOCTOR_LIVE_CONSULTATION_ACCEPTANCE_ENABLED = false`; the accept handler returns a service-unavailable response before any state transition while this gate is false. Decline remains separately available.
- This server-side gate is authoritative; hiding or disabling an Accept control in a client is not sufficient on its own.
- The consultation payment model still has no manual UTR claim, patient submitter audit, Finance verifier audit, verification timestamp, or rejection reason. The Marketplace UTR unique constraint is table-local and does not create cross-workflow uniqueness.
- The current Marketplace submission method returns HTTP 503 in non-test runtimes until an official AYUVDWAR collection destination is configured. Do not bypass this guard or substitute a partner payout VPA.
- Current PR head at revalidation: `8c186cccb4a7b87f89c1b6d531418346b2649d47`. Backend and Website PR checks passed (runs `50612609110` and `50612609099`). Android run `50612609094` was still executing unit/Robolectric tests; no APK success is claimed until the workflow completes.
- No schema migration, deployment, merge, payment activation, or LiveKit acceptance enablement was performed during this audit.

### Safe next implementation boundary

Before adding a shared UTR table, inspect and reconcile existing Marketplace UTR values in the target database, including whitespace/case normalization and any collisions. Then design a single normalized claim table with a unique normalized UTR and explicit workflow/payment identity, amount/currency, submitter, reviewer, verification state, and audit timestamps. Migrate/backfill must be collision-aware and transactional; do not silently discard or auto-merge conflicting historical claims. Link both Marketplace and Consultation payment records to that registry, then update both submission/verification paths and their concurrency/idempotency tests together. Until that end-to-end change is ready, keep both collection paths fail-closed.


### Shared manual payment reference normalization — 2026-12-20

- Added `backend/src/common/utils/payment-reference.util.ts` as the shared normalization policy for manual payment references.
- Marketplace payment schema now uses the shared normalizer and shared validation expression.
- The existing Marketplace contract is **6–64 characters** from the alphabet A–Z, 0–9, underscore, and hyphen; it is not strictly alphanumeric. This clarifies an earlier shorthand description in the audit notes.
- Added unit tests for whitespace/case normalization, accepted characters, and invalid lengths/characters.
- This is a validation consistency improvement only. It does **not** create a global UTR registry, add doctor UTR submission, or enable consultation payments. The registry and transactional claim/release/verification flow remain release blockers.

### Global manual UTR registry contract — 2026-12-20

The shared registry must be the serialization point for every manually submitted collection reference across AYUVDWAR payment workflows. This section is a design contract; it does not claim the registry is implemented.

- **Claim identity:** store the canonical reference produced by `normalizeManualPaymentReference` in a column with a database `UNIQUE` constraint. Keep the original submitted value only if operational audit requires it; never use the unnormalized value as the uniqueness key.
- **Workflow binding:** each claim must identify exactly one owning payment row: either a Marketplace `PaymentLedgerEntry` or a doctor `ConsultationPayment`. Enforce one-to-one ownership with unique nullable foreign keys and a database check that exactly one owner FK is non-null. Add explicit relation names on Prisma `User`, `PaymentLedgerEntry`, and `ConsultationPayment` models.
- **Claim fields:** normalized reference, workflow discriminator, exact amount in paise, currency (INR for current manual UPI collection), submitter User FK, status (PENDING / VERIFIED / REJECTED), Finance reviewer User FK, submitted/reviewed timestamps, and rejection reason. Do not store bank account credentials or payment destination secrets in this table.
- **Reservation lifecycle:** create the claim in the same serializable transaction as its payment row and booking/consultation state change. A PENDING, VERIFIED, or REJECTED claim remains reserved. Rejected references must not become reusable: a duplicate receipt cannot be resubmitted to another booking or consultation.
- **Marketplace eligibility:** backfill only rows where `entryType = COLLECTION_CREDIT` AND `channelType = MANUAL_UTR_VERIFIED`. Exclude `GATEWAY_WEBHOOK`, `ADMIN_VERIFIED_TRANSFER`, and `REFUND_DEBIT`; their external references are not patient-submitted UTR claims.
- **Backfill safety:** preflight the canonicalized values from eligible legacy rows. If two rows normalize to the same value, or a normalized value violates the shared format, abort the migration with a clear exception before inserting any claims. Never select an arbitrary winner, delete a payment row, or auto-merge claims. Insert the historical verification status and submitter/reviewer/timestamp/rejection fields from the source ledger row.
- **Transactional enforcement:** both Marketplace and Consultation submit paths must insert the registry claim and payment row in one serializable transaction. A unique-constraint conflict maps to HTTP 409. Finance verification/rejection must update both the payment row and claim, including reviewer identity and timestamp, in the same transaction. Preserve existing authorization checks and audit-log writes.
- **Concurrency/idempotency:** an idempotent replay for the same workflow/payment returns the original payment result only when the idempotency key belongs to the same actor and same payment intent. A different payment attempting the same canonical reference must fail even under concurrent submissions. Rejection does not release the claim.
- **Release tests:** cover cross-workflow duplicate references, same-workflow duplicates, concurrent insert races, canonicalization collisions during backfill, invalid legacy references, rejection reservation, transaction rollback, wrong amount/currency, wrong consultation owner, unauthorized Finance reviewer, idempotent replay, and claim/payment state divergence. Exercise both the real Prisma/Postgres transaction behavior and the in-memory test adapter; the adapter must model uniqueness and rollback rather than silently accepting duplicate claims.
- **Activation remains blocked:** this contract does not configure an official collection VPA, enable Marketplace UTR submissions outside test, enable doctor acceptance, mark consultation payments captured, or authorize deployment/migration. Those gates stay closed until the complete implementation and a reviewed migration are ready.

### Shared UTR registry implementation progress — 2026-12-20

The following foundation and Marketplace-side integration have now been committed on the Draft PR branch:

- Added Prisma enums and `ManualPaymentReferenceClaim`, with one-to-one nullable payment-owner relations, submitter/reviewer User relations, amount/currency, workflow, status, timestamps, rejection reason, and a unique canonical reference.
- Added migration `backend/prisma/migrations/20261220010000_shared_manual_payment_reference_registry/migration.sql`. It backfills only manual Marketplace collection credits, maps legacy verification/audit fields, and aborts on invalid canonical values or duplicate normalized legacy references. The migration has **not** been applied to any database.
- Marketplace patient submission now creates the payment ledger entry and global claim in the same serializable transaction. Non-manual patient-supplied channels are rejected. The existing production collection-destination guard remains unchanged.
- Marketplace Finance VERIFY/REJECT now updates the payment row and corresponding claim, including reviewer identity/time and rejection reason, in the same transaction. Rejected claims remain reserved.
- Added the delegate to the shared DatabaseClient interface/proxy and extended the in-memory adapter with global normalized-reference uniqueness, owner/format/amount checks, and transaction snapshot rollback.
- Added adapter tests for cross-workflow uniqueness, rejected-reference reservation, and rollback; extended Marketplace integration coverage for claim lifecycle and cross-workflow collision rollback.

Still incomplete and release-blocking:

- No doctor-consultation manual UTR submission endpoint or Finance verification path exists yet; `ConsultationPayment` is not yet wired to claim creation/verification.
- PostgreSQL integration tests for concurrent cross-workflow insert races and migration backfill/abort behavior remain required.
- Verify all migration SQL against a clean ephemeral PostgreSQL database before considering the migration ready.
- CI must pass on the latest PR head before treating this implementation slice as verified.
- Do not apply the migration, deploy, merge, enable payment collection, or enable doctor acceptance. The official AYUVDWAR collection destination and end-to-end consultation payment lifecycle remain separate release gates.
### CI and staging APK verification — 2026-12-20

On PR head `d174d16d88ee690fcde879359cac7a451a71820b`, the Website, Backend, and Android PR verification workflows all completed successfully.

- Website: dependency install, TypeScript typecheck, and production build passed.
- Backend: locked dependency install, Prisma schema validation, Prisma Client generation, production compile, and automated tests passed.
- Android: unit and Robolectric tests passed; staging-connected debug APK assembly and artifact upload passed.
- GitHub Actions artifact `AYUVDWAR-staging-connected-debug-APK` (artifact ID `17370398941`) contains `app-debug.apk`; archive size 48,691,780 bytes; SHA-256 of extracted APK: `24f0cb1eb033d015621ab8a1f94185ca4e34b66cc5dbc2732ecdfe25e4193e5f`.
- This is an installable staging debug build, not a production-signed release APK. The GitHub artifact expires on 2026-12-27.

These checks validate code/build behavior only. They do not apply either Prisma migration, validate migration SQL against PostgreSQL, configure the official collection destination, enable manual doctor consultation payments, enable doctor acceptance, deploy, or merge the PR.

## Prescription API foundation — 2026-12-30

The current Draft PR now adds consultation-scoped prescription APIs on the existing
`DoctorConsultation` / `ConsultationPrescription` schema:

- Doctor endpoint: `PUT /api/v1/doctors/me/consultations/:consultationId/prescription`.
  It requires the authenticated, verified assigned doctor and a `COMPLETED` consultation.
  It supports a draft and a one-time finalization with structured MEDICINE, LAB_TEST,
  and INSTRUCTION items. Inputs are bounded and strict; finalized prescriptions are
  immutable through this endpoint.
- Patient endpoint: `GET /api/v1/doctors/consultations/:consultationId/prescription`.
  It returns only a finalized prescription belonging to the authenticated patient and
  only after the consultation is completed. Drafts and other patients' records are not
  exposed.
- Finalization writes a consultation event and a deduplicated outbox event in the same
  transaction. The outbox payload contains identifiers only, not diagnosis or medicine
  details.
- Added API access tests for unauthenticated and wrong-role patient prescription reads.

This does **not** yet generate a signed PDF, integrate a verified pharmacy or lab order,
validate catalogue items against a live approved catalogue, or deliver the outbox event
through a continuously running worker. No patient-facing prescription UI is connected
yet. Do not describe pharmacy/lab fulfilment as available.

The code has not yet passed CI on the new commit at the time of this note. Keep the PR
Draft/unmerged and do not deploy or apply its migrations.


### Patient prescription inbox follow-up

The prescription flow now also includes:

- `GET /api/v1/doctors/me/prescriptions`: authenticated patient-only inbox; server derives the patient profile from the session and returns at most 50 finalized prescriptions belonging to completed consultations, newest first.
- Android repository method parses this response without accepting a caller-supplied patient ID.
- Patient portal shows the prescription inbox only for a verified server-authenticated patient session; guest/local demo sessions do not see the protected section.
- The UI labels medicine, lab-test, and instruction items and displays dosage, route, frequency, duration, advice, and follow-up instructions when present.
- Added unauthenticated and wrong-role access tests for the inbox endpoint.

This is an in-app text view only. A signed/exportable prescription document, pharmacist/lab order fulfilment, catalogue validation, and end-to-end notification delivery remain unimplemented. The current CI must pass before this work is considered verified.
