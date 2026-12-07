# Patient Portal Functional Audit

Audit date: 2026-12-07
Target branch: patient-portal-functional-repair
Scope: source-code inspection plus read-only Render configuration/event/log inspection. No Android/backend tests were executed in this environment and no live patient workflow was exercised.

## Confirmed from inspected source

- Patient portal navigation includes Home, Medicines, Emergency, Family, and Records tabs.
- Patient service cards route doctor, laboratory, home sample collection, nursing, GDA, critical care, ICU, pharmacy, hospital, and delivery categories into the partner marketplace.
- Marketplace booking creation requires an active server-authenticated patient session and partner marketplace consent.
- Marketplace catalog filtering excludes partners that are not approved/verified or are not accepting bookings.
- Booking history, UTR submission, payment-pending-verification messaging, patient completion confirmation, patient cancellation, refund request submission, and rescheduling controls are present in the Android marketplace UI. These changes are source-inspected only and are not runtime-verified.
- Android repository sends UTR records to the backend and explicitly does not mark them paid on submission.
- Android marketplace repository now calls the authenticated reschedule endpoint with the backend's idempotency key, target slot, and reason fields; an integration test was added.
- Patient rescheduling UI only offers returned, unblocked, available slots for the same partner and service. Backend reschedule validation also rejects a slot belonging to a different service.
- Patient refund requests are limited in the UI to verified payments with no prior refund; the request is submitted for admin review and does not claim an instant refund.
- CARE_RECORD_PROCESSING consent grant flows in PatientPortalScreen and HomeCareAndServerSyncSection now require a successful server consent response before marking consent server-verified or starting profile synchronization.
- Backend routes include patient booking list/create/detail, reschedule, cancel, payment submission, completion confirmation, refund requests, disputes, and payment webhook handling.
- Existing test files include Android marketplace integration tests and backend marketplace workflow tests, including partner approval, booking/commission calculations, slot concurrency, webhook signature/replay/deduplication, and late-payment handling.

## Additional patient utility findings (2026-12-07)

- Medicine reminders and personal emergency contacts are persisted in the on-device Room database; this source review did not find server synchronization for these records. Do not describe them as available across devices or centrally backed up.
- Medicine reminders schedule Android alarms and expose snooze/taken/delete actions. The alarm receiver now re-arms the next daily occurrence from the latest Room record after an alert, clears a one-time snooze before returning to the regular daily time, and does not re-arm a reminder marked taken, disabled, or deleted. This code change has not yet been build- or runtime-tested. The current alarm scheduler computes a single next trigger; a complete recurring daily-dose lifecycle (including next-day schedule after a dose is marked taken, reboot recovery, and server backup/sync) is not verified. Do not claim reliable recurring medication adherence until this is designed and tested.
- SOS uses Android ACTION_DIAL for 108, 102, 112, 14416, and saved contacts, so the user confirms the call in the dialer. It is not an automatic emergency call, dispatch service, or GPS/live-location share.


- Emergency SOS screen uses Android's safe dial intent for 108, 102, 112, 14416, and saved personal contacts; it does not place calls automatically. Personal contacts are stored locally in the patient-scoped Room DAO. Contact creation now requires a nonblank name and a 10-digit Indian mobile number beginning 6–9; the save action stays disabled until valid. This is source-inspected, not device-tested.
- Medicine reminders are stored locally in Room and scheduled through Android AlarmManager. Exact-alarm access and notification permission are checked with graceful fallback messaging; snooze, mark-taken, reset, delete, and daily re-arming paths are present. Delivery timing still depends on Android permissions/OEM behavior and has not been device-tested.

## Medical records and documents (source inspection, 2026-12-07)

- The Records tab currently shows an honest ABHA/ABDM “Not Connected” status and a clinical-records empty state. It does not currently provide patient document upload, edit, delete, download, or verified report viewing controls.
- No patient medical-document Room entity/DAO or a patient-facing upload/storage workflow was located in the inspected Android source search. Do not tell patients they can save or retrieve prescriptions, lab PDFs, or scans in this tab yet.
- Safe implementation needs an authenticated server API, patient ownership checks, consent/purpose enforcement, file type/size validation, malware scanning, private object storage, encryption, audit trail, and controlled download authorization. Until these exist, do not add an unprotected local file picker or imply that records are backed up.

## Gaps / not verified

1. **Doctor video consultation:** a repository-wide path scan did not find a dedicated video/RTC/call implementation. A real video consultation cannot be marked implemented based on the inspected source.
2. **Patient booking controls:** cancel, reschedule, and refund-request controls are now present for eligible booking/payment states. Patient-facing dispute submission and a complete dispute-status workflow are still not verified. Cancellation/rescheduling/refund actions have not been run against a test backend.
3. **Sample collection to lab report:** category routing and generic marketplace booking exist; an end-to-end sample collection workflow (collector assignment, pickup OTP/barcode, lab processing, verified report upload, patient report access) has not been established by this audit.
4. **Medicine stock and delivery:** pharmacy/delivery categories exist; inventory reservation, prescription validation, stock decrement, delivery assignment, and proof-of-delivery were not verified.
5. **GPS/location tracking:** no live GPS tracking workflow was verified. A typed service address is not equivalent to live location tracking.
6. **Payment gateway:** manual UTR is a verification workflow, not an active online payment gateway. No live gateway payment was tested. Do not connect a personal Razorpay account or initiate paid transactions.
7. **Receipts/refunds:** backend refund endpoints exist, but patient UI visibility and a downloadable/issued receipt lifecycle were not verified.
8. **Runtime verification:** the code was read from GitHub; no Gradle build, Android instrumentation test, backend test suite, live database, or device test was run in this environment.

## Required next implementation and test sequence

- Add patient-facing dispute submission/status controls and continue testing cancel/reschedule/refund eligibility, idempotency, loading/error states, and server responses.
- Define a safe, supportable doctor video provider and implement authenticated, consent-aware session creation/join/expiry; do not fake a call with a static link.
- Specify and implement sample pickup → lab accession/barcode → processing → clinician-verified report → patient access, with role checks and audit events.
- Implement prescription review and pharmacy stock/order/delivery state transitions with concurrency-safe inventory and delivery proof.
- Decide and implement a location-consent model; support address/pin first, and only add live tracking when permissions, retention, and partner access are properly controlled.
- Keep manual UTR pending until finance verification; integrate a business-owned gateway only after formal business setup and explicit approval.
- Add receipt generation and refund/dispute status visibility.
- Run Android unit/instrumentation tests and backend tests against an isolated test database; record actual command output before marking any item PASS.

## Safety boundary

Do not use real patient data, live payments, or real partner bookings for testing. Use synthetic test accounts and isolated test infrastructure. Do not weaken authentication, session ownership, consent, or role checks to make a workflow appear functional.

## Follow-up source changes (2026-12-07)

- Added patient reschedule UI and an authenticated repository integration test.
- Tightened backend reschedule slot validation so a target slot must belong to the same partner and either the same service or be partner-wide (null service catalog association).
- Corrected CARE_RECORD_PROCESSING consent grant handling in both patient profile sync entry points: local server-verified consent is recorded only after the backend confirms the grant; failed/unauthorized consent requests stop profile synchronization.
- No test run, Android build, or live backend verification was available after these edits.
- Tightened HOME_CARE_CLINICAL_DELIVERY consent handling: the patient UI blocks new bookings locally immediately on withdrawal, reports server confirmation separately, and keeps bookings blocked if the server withdrawal fails; unauthorized responses trigger session-expiry handling.


## Super Admin website and hosting audit (2026-12-07)

- The Super Admin console is served by the Express backend at `/admin`; its HTML, CSS, and client JavaScript are bundled in `backend/src/web/admin/`. It is not the React patient website.
- The Admin overview previously used one `Promise.all` for health, bookings, users, audit logs, and marketplace overview. A single failing module rejected the entire group, cleared the overview cards, and left the dashboard looking empty even when other modules were healthy.
- Updated `admin-dashboard.assets.ts` so each role-authorized dashboard module loads independently with `Promise.allSettled`. Working modules can now render if another module fails; unavailable metrics are labelled “Unavailable”, booking failures get a local message, and a warning identifies failed sections. This preserves the existing role capability checks and same-origin cookie/CSRF API client.
- Added a 45-second timeout to Admin API requests using `AbortController`, with a clear timeout error and timer cleanup. This prevents a single stalled request from leaving an Admin screen loading indefinitely. The timeout is configurable per request in the client helper; no auth or CSRF behavior was changed.
- Render read-only inspection found the backend service is on the Free plan, deployed from branch `staging/render-free-backend`, with automatic deploy disabled. Render event logs show repeated backend process starts during the last 24 hours. Free-plan idle suspension/wake-up is a plausible cause of the first-request delay; the logs do not prove the precise delay seen by the user.
- Render read-only inspection found the static website service is deployed from `main`, while the backend service is deployed from `staging/render-free-backend`. The working feature branch `patient-portal-functional-repair` is therefore not what either live service is currently configured to deploy. Do not change service branches or deploy the feature branch until the pending code changes have been tested and the release contents reviewed.
- Render request logs and metrics returned no usable request/latency samples for the inspected 24-hour window, so no exact page response time or failing endpoint could be confirmed.
- No Render plan upgrade, service setting change, environment variable change, DNS change, deployment, or live data operation was performed.
- Validation status: the overview change is committed to the feature branch, but GitHub Actions returned no workflow run for that commit. No backend test suite, TypeScript build, browser test, or live Admin login test has yet been run.


- Admin dispute queue audit found the UI listed open disputes but rendered a read-only “Case detail view required” placeholder even though a protected backend resolution endpoint and strict resolution schema already existed.
- Added an explicit Admin “Resolve Dispute” action on the feature branch. It requires one of the server-supported outcomes, 5–800 characters of resolution notes, and a final confirmation before POSTing to the existing endpoint. On success it reloads the queue; on failure it leaves the row available for retry. Backend role enforcement and audit behavior remain authoritative.
- Added static dashboard-response assertions for the new dispute action and payload. These assertions have not been executed; do not treat the UI as runtime-verified until the backend test suite and browser workflow pass.


- Admin marketplace role/API cross-check: partner verification endpoint is SUPER_ADMIN-only; service approval, finance endpoints and dispute resolution use backend admin guards, with the UI separately hiding finance controls from non-finance roles and partner approval from non-owner roles.
- Added a client-side guard so the partner approval button only proceeds for profiles in PENDING_ADMIN_REVIEW, requires explicit confirmation that identity/licence/authority/location documents were reviewed, and disables during submission. The backend remains the authoritative permission and state-transition check.
- Corrected the Admin dispute section help text, which still claimed resolution controls were unavailable after the new audited resolution action had been added.
- Added static response assertions for partner approval safeguards and removal of the obsolete dispute warning. Tests have not been run.


- Finance payout-account review audit found approval had a confirmation but rejection did not capture a reason, and neither action guarded the pending state or disabled both actions during submission.
- Added a pending-state check for both verify/reject, mandatory 5+ character rejection reason, mutual button disabling during request, and restoration on API failure. The rejection reason is sent to the existing backend verification endpoint; the service schema and runtime behavior still need tests to confirm this field is accepted.
- Added static assertions for these safeguards. No finance transaction or live payout was initiated.


- Follow-up schema compatibility check caught that the payout-account rejection reason added in the Admin UI was not yet accepted by the strict backend Zod schema. Extended the schema to require a 5–500 character reason for REJECTED, forbid a reason for VERIFIED, and included the reason in the existing audit event details. This aligns the UI payload with backend validation and audit trail; test execution is still pending.


## Finance API authorization and settlement semantics (2026-12-07)

- Inspected the service-layer methods, not only route middleware. Payment UTR verification, refund processing, payout settlement, and payout-account verification explicitly allow only SUPER_ADMIN or FINANCE_ADMIN. Dispute resolution explicitly excludes FINANCE_ADMIN and allows SUPER_ADMIN, OPERATIONS_ADMIN, CLINICAL_ADMIN, and SUPPORT_ADMIN. Partner activation is SUPER_ADMIN-only; service catalog approval is limited to SUPER_ADMIN, CLINICAL_ADMIN, and OPERATIONS_ADMIN.
- This confirms the finance/clinical separation for these inspected mutation methods at the service layer; UI hiding is not the only control. This is a source review, not an executed authorization test.
- Important operational limitation: refund processing updates refund, booking, settlement/reserve/recovery ledgers and audit records. The inspected method does not itself call a bank/payment provider to transfer money. “Refund completed” in this workflow must not be represented to a patient as proof that money reached their bank without a separate verified transfer/reconciliation step.
- Important operational limitation: payout settlement marks the payout and its settlement ledgers as SETTLED after requiring a bank reference UTR for non-zero payouts. The inspected method records the reference and state; it does not itself initiate or verify a bank transfer. An authorized Finance Admin must verify the actual bank transfer before recording settlement.
- Payout-account verification is an administrative verification status and masked account record; it is not a penny-test or bank-account ownership verification integration.
- No live bank transfer, refund, gateway call, or patient transaction was performed. Backend tests/build and browser workflow remain unrun.


- Updated the Admin Finance UI wording so the refund action is labelled as recording a verified refund transfer, and the payout action explicitly states it records a transfer only (it does not send money). Payout confirmation now asks the operator to independently match the exact UTR against the bank/provider statement; success text does not imply NityaAyu initiated a transfer.
- Added static dashboard assertions for these labels and safeguards. These assertions are committed but have not been executed; no browser, backend, or bank integration test has run.


- Refund rejection reason gap fixed: REJECT_REFUND now requires a reason of at least 5 characters at schema validation, the service stores it in the audit event (MARKETPLACE_REFUND_PROCESSED, action REJECT_REFUND) without overwriting the patient's original refund reason, and the Admin prompt enforces the same minimum. Static dashboard assertions added. Tests/build/runtime remain unexecuted.


### Refund rejection reason validation (2026-12-07)
- Added a marketplace schema regression test covering missing, too-short, and valid Admin rejection reasons (minimum 5 characters).
- The service rejection branch records the Admin-entered reason in the audit event and does not overwrite the patient's original `RefundRequest.reason`.
- This is a source-level test addition only; the backend test suite has not been executed in this environment.


### Payout settlement UI duplicate-submit guard (2026-12-07)
- The Admin payout settlement action now rechecks that the payout is still `REQUESTED` or `APPROVED_PROCESSING` before proceeding.
- The action disables itself while the settlement request is in flight and re-enables on API failure, reducing accidental duplicate submissions. Backend status/transaction guards remain authoritative.
- Added static source assertions; not executed in this environment.


### Admin user status action duplicate-submit guard (2026-12-07)
- Admin user activation/deactivation now requires a known boolean status and disables the action while the status API request is pending; it re-enables on failure.
- Server-side authorization remains authoritative. Added static source assertions; not executed in this environment.


### Patient medical-record storage/API capability check (2026-12-07)
- Re-inspected the Records tab implementation in `app/src/main/java/com/example/ui/screens/PatientPortalScreen.kt`. It currently renders an honest ABHA/ABDM-not-connected state, an empty clinical-records state, and the patient privacy-rights section. It does not expose a patient upload, edit, delete, download, or verified-report viewing workflow.
- Inspected `backend/src/modules/patient/patient.routes.ts`, `backend/src/modules/patient/patient.service.ts`, `backend/src/app.ts`, and `backend/prisma/schema.prisma` on the feature branch. The patient module exposes profile and consent operations; no medical-document upload/download route or dedicated clinical-document model was found in the inspected source. Schema keyword review found no document, clinical-record, prescription, lab-report, attachment, or file model.
- Searched the repository's indexed source for common object-storage/upload integration markers (S3 client, presigned URL, Multer upload handlers, document URL, and medical-record terms); no implemented storage/upload integration was located. This is a source inspection, not proof that no external/manual process exists.
- Conclusion: do not add a mobile-only file picker or claim that records are backed up. A real records workflow remains blocked on a designed authenticated backend and private storage integration, including patient ownership checks, active purpose-specific consent, file signature/type/size validation, malware scanning where available, encryption, audit logging, and short-lived authorized downloads. ABHA/ABDM linkage is a separate integration and must not be implied by local uploads.
- No patient files were uploaded, no real patient data was accessed, and no build/test/runtime verification was performed.


### Doctor teleconsultation and sample-collection workflow check (2026-12-07)
- Doctor marketplace catalog supports a `TELECONSULTATION` delivery-mode value, and the website booking page offers “video or phone consultation” as a selectable service. However, repository source search found no WebRTC implementation or identified video-call provider integration (no WebRTC markers or common provider SDK references surfaced). The marketplace booking lifecycle is a booking/partner accept/start/complete workflow; no consultation room, call token, call join/leave, connection-state, or clinical consultation-note workflow was found in the inspected routes and UI. Therefore video consultation must not be advertised as a working in-app video call; at most the catalog can represent a teleconsultation service request.
- Sample pickup is represented as a marketplace service delivery mode, and the booking flow can quote a home-visit fee for sample pickup. The generic marketplace lifecycle supports partner accept/start, partner marks service complete, and patient confirms completion using a six-digit OTP (with a 30-minute OTP expiry and lockout after repeated failed attempts). This is generic service completion, not a sample-to-lab workflow.
- No dedicated sample/specimen record, collection checklist, barcode/QR accession, chain-of-custody events, lab receipt/processing/result verification, report file upload, or patient lab-report delivery workflow was located in the inspected Prisma schema, marketplace routes/service, or patient/partner UI. The generic completion OTP must not be described as a sample barcode or lab receipt confirmation.
- Next implementation prerequisites: define separate clinical consultation and specimen/report domain models and state machines; enforce patient/partner/lab ownership and purpose-specific consent; add audited and idempotent APIs; integrate a secure video provider with short-lived participant tokens and no public room IDs; build specimen identifiers and custody timestamps; and provide private verified-report storage/download authorization. Do not introduce real patient records, real sample processing, or live consultations until these controls and operational partners are in place.
- Source inspection only; no video call, sample pickup, barcode, lab report, backend test, mobile build, or browser workflow was executed.
