# AYUVDWAR Home-Care Patient-Controlled Shift Approval

Status: design contract only; not an implementation or migration.
Branch: `feat/home-care-patient-approval-contract`
Related issue: #253

## Goal

Replace SMS-based home-care shift attendance verification with explicit approval by the authenticated patient inside the AYUVDWAR app. The in-app approval inbox is the source of truth. Push and email, if later implemented, are informational delivery channels only and never authorize a state transition.

## Non-goals

- Do not change patient login or protected authentication/session files.
- Do not introduce SMS as a fallback.
- Do not assume verified email or a transactional email provider exists.
- Do not complete a shift merely because the staff member requests completion.
- Do not reinterpret existing care-task rows or infer mandatory tasks from category names.
- Do not run a staging/production migration, deploy, or merge as part of this design.

## Actors and authorization

- Assigned clinical staff may request START or END approval only for their own accepted assignment.
- Only the authenticated patient who owns the booking may read and approve/reject its pending request.
- Staff cannot approve their own request, view approval secrets, or act as the patient.
- Operations/Super Admin may investigate through audited administrative tooling, but must not silently impersonate patient approval.
- Finance roles receive no clinical notes, patient address, or task detail through this workflow.

Every request/action must verify booking ownership, assignment-to-booking linkage, assigned staff identity, assignment state, patient identity, action, expiry, and current attendance state on the server.

## State machine

Approval request states:
- `PENDING`
- `APPROVED`
- `REJECTED`
- `EXPIRED`
- `CANCELLED`

Actions:
- `START`
- `END`

Rules:
1. Only one live PENDING request per assignment/action. Re-requesting must not create parallel live requests; apply a cooldown and return the existing pending summary or a conflict.
2. Each request is bound to patient, booking, assignment, staff, action, and a short expiry.
3. Approval/rejection is a single-use, atomic state transition. Use a serializable transaction or equivalent compare-and-set guard. Concurrent decisions must produce exactly one winner.
4. On START approval, re-check accepted assignment, PENDING_START attendance, booking state and assignment ownership inside the transaction, then atomically move attendance/assignment/booking into the valid in-progress states.
5. On END request, do not issue an approval request while mandatory tasks remain incomplete or required clinical review is unresolved.
6. On END approval, re-check all end conditions inside the transaction, then atomically complete attendance/assignment/booking.
7. Reject, expiry, cancellation, reassignment, revoked assignment, or changed booking state must prevent transition.
8. Never return a challenge secret or raw bearer token to staff. If a challenge token is used internally, store only a keyed hash/HMAC and bind it to the patient session/action; prefer opaque request IDs plus authenticated patient actions.
9. Record actor, action, prior/new state, timestamps, request ID, booking/assignment IDs, and redacted reason in the audit log. Never log OTPs, bearer tokens, report contents, or clinical notes.
10. Push failure must not block the in-app request or approval. Push delivery/read receipts are not proof of consent.

## Versioned care-task completion policy

Current task data has no trustworthy mandatory/optional field, and historical categories are free text. Therefore:
- Do not infer requirement status from `VITAL_SIGNS`, `MEDICATION`, or any other category string.
- Introduce an explicit, versioned policy for newly created assignments/tasks, with explicit requirement values and clinical-review rules.
- Legacy tasks remain `LEGACY_REVIEW_REQUIRED` (or an equivalent explicit unresolved state) until an authorized clinical reviewer classifies them. Do not silently backfill them as complete or optional.
- A mandatory task may be completed normally, or marked skipped/deferred only with a reason and a separately authorized clinical review outcome.
- END approval is blocked while any required task is incomplete, any legacy task is unresolved, or any clinical review is pending.
- Record policy version and reviewer identity/time so later policy changes do not rewrite historical meaning.

## Patient API contract (proposed)

- `GET /api/v1/patient/home-care/bookings/:bookingId`: extend/add a patient-scoped read model with minimal assigned staff identity, service summary, attendance status, pending approval action, request expiry, and task completion summary. Do not expose internal hashes, staff private data, or unnecessary clinical notes.
- `GET /api/v1/patient/home-care/approvals`: list only pending requests for the authenticated patient.
- `POST /api/v1/patient/home-care/approvals/:requestId/approve`: authenticated patient action; no client-supplied patient ID.
- `POST /api/v1/patient/home-care/approvals/:requestId/reject`: authenticated patient action with bounded, optional reason code/text.
- Every endpoint must enforce patient ownership and emit audit events for denied cross-patient access.

## Staff API contract (proposed)

- `POST /api/v1/staff/home-care/assignments/:assignmentId/approvals/start`
- `POST /api/v1/staff/home-care/assignments/:assignmentId/approvals/end`
- `GET /api/v1/staff/home-care/assignments/:assignmentId/approvals/current`

Staff receives only request status, action, expiry, and safe patient-facing progress text. No secret/token and no ability to approve. Keep legacy OTP routes until every Android/web client and test has migrated; they remain fail-closed when SMS provider is disabled.

## Android experience

Staff:
- Replace OTP entry/request UI with “मरीज की मंज़ूरी माँगें”.
- Show “मरीज की मंज़ूरी का इंतज़ार है” with pending/approved/rejected/expired state.
- Do not show an OTP field or success before the backend confirms the transition.

Patient:
- Add a pending approval card in the patient home-care booking detail/inbox.
- Show staff name/role (minimum necessary), service, booking, requested action (shift start/end), and request time/expiry.
- Require explicit Approve or Reject action, with a clear consequence statement.
- Refresh server state after action; prevent duplicate taps and display server conflict/expiry responses safely.
- Do not use push notification taps as approval; open the authenticated in-app approval screen.

## Security and correctness test matrix

- Own patient can view and approve/reject own pending request.
- Another patient cannot list, read, approve, or reject the request (IDOR).
- Staff cannot approve; staff cannot request for another staff member's assignment.
- Wrong booking/assignment/patient/action binding is rejected.
- Expired, rejected, cancelled, reassigned, revoked, and replayed requests cannot transition state.
- Concurrent approve/reject and duplicate requests are atomic and idempotent/conflict-safe.
- START only transitions from valid accepted/PENDING_START state.
- END is blocked by incomplete mandatory tasks, unresolved legacy tasks, or pending clinical review.
- Authorized clinical review is required for skipped mandatory tasks.
- Push/email delivery failure does not block in-app approval; push alone cannot authorize.
- No SMS dispatch is attempted; disabled provider fails closed.
- Audit records are written with sensitive fields redacted.
- Existing bookings, assignments, attendance, and task rows remain readable and unchanged by schema rollout.
- Backend integration tests use disposable PostgreSQL; Android repository/UI contract tests cover both Hindi and English strings/state handling.

## Safe rollout sequence

1. Add additive schema and backend service/API behind a feature flag; keep legacy routes.
2. Add patient approval inbox/detail/action APIs with IDOR and concurrency tests.
3. Add Android patient and staff UI/repositories and migrate all contract tests.
4. Run full backend CI, Android unit/Robolectric/build tests, and disposable-DB migration tests.
5. Review migration/backfill plan for legacy tasks; no automatic mandatory/optional classification.
6. Enable only in staging after explicit owner approval; observe logs and audit outcomes.
7. Remove legacy OTP UI/routes only after client adoption is proven and separately reviewed.
8. Production migration/deployment requires explicit owner approval.

## Current verified blockers

- User schema/auth response has no verified email identity fields.
- No persistent notification inbox/device push token model was found in the audit.
- No real transactional email provider adapter was identified.
- Patient booking detail currently returns booking-only data.
- Home-care care tasks have no explicit required/optional or clinical-review policy.
- Android staff UI/repository and tests still call legacy OTP endpoints.
- Existing end-of-shift completion does not enforce care-task completion/review.

This document is an implementation contract, not evidence that the feature is built or enabled.
