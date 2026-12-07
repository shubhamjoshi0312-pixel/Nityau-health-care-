# Patient Portal Functional Audit

Audit date: 2026-12-07
Target branch: patient-portal-functional-repair
Scope: source-code inspection only. No Android/backend tests were executed in this environment and no live services were exercised.

## Confirmed from inspected source

- Patient portal navigation includes Home, Medicines, Emergency, Family, and Records tabs.
- Patient service cards route doctor, laboratory, home sample collection, nursing, GDA, critical care, ICU, pharmacy, hospital, and delivery categories into the partner marketplace.
- Marketplace booking creation requires an active server-authenticated patient session and partner marketplace consent.
- Marketplace catalog filtering excludes partners that are not approved/verified or are not accepting bookings.
- Booking history, UTR submission, payment-pending-verification messaging, and patient completion confirmation are implemented in the Android marketplace UI.
- Android repository sends UTR records to the backend and explicitly does not mark them paid on submission.
- Backend routes include patient booking list/create/detail, reschedule, cancel, payment submission, completion confirmation, refund requests, disputes, and payment webhook handling.
- Existing test files include Android marketplace integration tests and backend marketplace workflow tests, including partner approval, booking/commission calculations, slot concurrency, webhook signature/replay/deduplication, and late-payment handling.

## Gaps / not verified

1. **Doctor video consultation:** a repository-wide path scan did not find a dedicated video/RTC/call implementation. A real video consultation cannot be marked implemented based on the inspected source.
2. **Patient booking controls:** inspected PatientMarketplaceSection booking cards show payment status/UTR and completion confirmation, but do not expose patient-facing cancel, reschedule, refund, or dispute controls, even though backend/repository methods exist.
3. **Sample collection to lab report:** category routing and generic marketplace booking exist; an end-to-end sample collection workflow (collector assignment, pickup OTP/barcode, lab processing, verified report upload, patient report access) has not been established by this audit.
4. **Medicine stock and delivery:** pharmacy/delivery categories exist; inventory reservation, prescription validation, stock decrement, delivery assignment, and proof-of-delivery were not verified.
5. **GPS/location tracking:** no live GPS tracking workflow was verified. A typed service address is not equivalent to live location tracking.
6. **Payment gateway:** manual UTR is a verification workflow, not an active online payment gateway. No live gateway payment was tested. Do not connect a personal Razorpay account or initiate paid transactions.
7. **Receipts/refunds:** backend refund endpoints exist, but patient UI visibility and a downloadable/issued receipt lifecycle were not verified.
8. **Runtime verification:** the code was read from GitHub; no Gradle build, Android instrumentation test, backend test suite, live database, or device test was run in this environment.

## Required next implementation and test sequence

- Add patient-facing booking detail actions (cancel/reschedule/refund/dispute) with server-side eligibility, confirmation dialogs, loading/error states, idempotency, and tests.
- Define a safe, supportable doctor video provider and implement authenticated, consent-aware session creation/join/expiry; do not fake a call with a static link.
- Specify and implement sample pickup → lab accession/barcode → processing → clinician-verified report → patient access, with role checks and audit events.
- Implement prescription review and pharmacy stock/order/delivery state transitions with concurrency-safe inventory and delivery proof.
- Decide and implement a location-consent model; support address/pin first, and only add live tracking when permissions, retention, and partner access are properly controlled.
- Keep manual UTR pending until finance verification; integrate a business-owned gateway only after formal business setup and explicit approval.
- Add receipt generation and refund/dispute status visibility.
- Run Android unit/instrumentation tests and backend tests against an isolated test database; record actual command output before marking any item PASS.

## Safety boundary

Do not use real patient data, live payments, or real partner bookings for testing. Use synthetic test accounts and isolated test infrastructure. Do not weaken authentication, session ownership, consent, or role checks to make a workflow appear functional.