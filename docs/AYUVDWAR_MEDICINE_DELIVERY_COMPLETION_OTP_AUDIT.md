# AYUVDWAR Medicine Delivery Completion and OTP Safety Audit

**Audit date:** 2026-12-08  
**Scope:** Read-only source inspection of the website My Bookings UI, marketplace API routes/schemas/service, and Prisma marketplace booking model.  
**Status:** Design gap documented; no runtime code, database schema, migration, environment, deployment, or production data changed.

## Executive finding

The existing marketplace completion flow is a **general service-completion mechanism**, not a dedicated medicine-delivery proof-of-delivery workflow. The Prisma model has a `MEDICINE_DELIVERY` delivery mode, but completion still uses the same `MarketplaceBooking` OTP fields, status transitions, confirmation endpoint, and settlement hold as other marketplace services.

Do not describe a generic marketplace completion OTP as proof that a medicine package was physically handed to the intended patient. Do not launch pharmacy-to-courier delivery on this mechanism alone.

## Verified source findings

### M-OTP-01 — Generic completion logic is not scoped by delivery mode

- `MarketplaceBooking` stores generic `completionOtpHmac`, `completionOtpCiphertext`, expiry, failed-attempt and lockout fields.
- `partnerMarkServiceCompleted` creates the same six-digit OTP and moves any eligible marketplace booking from `IN_PROGRESS` to `SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION`.
- The inspected method does not branch on `deliveryMode` before generating the OTP.
- The same `confirmServiceCompletion` method is used by patient and partner routes.

**Impact:** Medicine delivery currently has no separate delivery challenge, package/assignment identity, handover event, or delivery-specific verification state in this path.

**Required direction:** Introduce a dedicated delivery assignment and delivery challenge lifecycle. Bind the challenge to the order, assignment, intended recipient, expiry, and one-time use. Record delivery events and actor identity. Keep medicine order lifecycle separate from generic service completion.

### M-OTP-02 — Patient direct confirmation is intentionally supported

- `patientConfirmCompletionSchema` accepts `PATIENT_APP_DIRECT`, `PARTNER_OTP_CHALLENGE`, and `OTP_VERIFIED`; the channel defaults to `PATIENT_APP_DIRECT`.
- Website My Bookings permits patient confirmation with an empty OTP and sends `PATIENT_APP_DIRECT`.
- Backend permits the booking owner to complete via direct patient-app confirmation; partner confirmation requires an OTP.
- On successful confirmation the generic OTP material is cleared and settlement enters `HELD_DISPUTE_WINDOW`.

**Impact:** This can be a deliberate confirmation path for attended healthcare services, but it is not evidence of a doorstep medicine handover. The UI must not imply otherwise.

**Required direction:** Define a separate medicine-delivery completion policy. Decide whether recipient OTP is mandatory, what accessible alternatives are allowed, and how failed/undeliverable handovers are handled. A patient self-confirmation option must be explicitly labelled as a patient attestation, not courier-verified delivery.

### M-OTP-03 — Patient-only OTP disclosure is present, but it is still a generic secret

- The sanitizer decrypts the active completion OTP only when the viewer is the authenticated patient owner.
- The partner completion response is sanitized with `isPatientOwner: false`.
- The patient portal displays the generic completion OTP and instructs the patient to share/submit it only after the provider completes the service.

**Positive control:** The inspected partner response does not disclose the OTP plaintext.

**Remaining gap:** The same patient-visible secret is not a medicine-specific delivery challenge. A future courier workflow must never return the OTP plaintext/hash to the courier app/API; the patient should present it at handover and the server should verify it against the assigned delivery.

### M-OTP-04 — Existing route and status names are generic

- Patient route: `POST /bookings/:bookingId/confirm-completion`.
- Partner route: `POST /bookings/:bookingId/confirm-otp`.
- Both call `confirmServiceCompletion`.
- Generic statuses include `SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION` and `COMPLETED`.

**Required direction:** Add explicit medicine order and delivery assignment routes/statuses instead of overloading the generic booking routes.

## Implementation prerequisites before medicine delivery is represented as ready

1. Define ownership and relations among `MedicineOrder`, `MedicineOrderItem`, pharmacy inventory/reservation, `DeliveryAssignment`, and delivery status events.
2. Define pharmacy review, prescription validation where legally required, substitutions and price-change approval, packing, pickup, out-for-delivery, delivered, failed, cancelled, disputed and refund states.
3. Bind one-time delivery OTP challenges to a specific order and current assignment; add expiry, rate limits, replay prevention, reassignment invalidation, and auditable verification.
4. Enforce least-privilege DTOs: courier receives only delivery-required details; no prescription, clinical notes, medical records, or OTP secret.
5. Define patient/recipient identity and accessible handover alternatives without silently treating a patient self-attestation as courier proof.
6. Keep payment verification truthful: manual UTR remains pending until an authorized finance reviewer verifies it. Do not use personal Razorpay or screenshots as proof.
7. Add transaction/concurrency, authorization, IDOR, privacy, failure/reassignment, OTP lockout/replay and refund tests before connecting website or Android UI.
8. Verify pharmacy licence and courier KYC/approval before public listing or assignment.

## Scope and limitations

This is source-code inspection, not a live staging test. It does not establish whether any pharmacy or courier is onboarded, licensed, operational, or available. It does not certify legal compliance or prove physical delivery. The existing generic healthcare service-completion flow is not being removed by this audit.

## Files inspected

- `website/src/pages/MyBookingsPage.tsx`
- `website/src/api/types.ts`
- `backend/src/modules/marketplace/marketplace.schemas.ts`
- `backend/src/modules/marketplace/marketplace.routes.ts`
- `backend/src/modules/marketplace/marketplace.service.ts`
- `backend/prisma/schema.prisma`
