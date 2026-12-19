# AYUVDWAR Medicine Order & Delivery — Implementation Design

Status: design/audit only. No schema, migration, runtime route, payment, or deployment change is included in this document.

## 1. Verified baseline (main branch audit, 2026-12-08)

- `ServiceDeliveryMode.MEDICINE_DELIVERY` exists.
- `PartnerCategory.PHARMACY` and `PartnerCategory.DELIVERY_PARTNER` exist.
- `PartnerProfile` carries partner verification, service city/pincode/radius, and encrypted registration/licence fields.
- `PartnerServiceCatalog` is a general service catalogue, not a medicine SKU/stock catalogue.
- `MarketplaceBooking` and its payment/refund/settlement ledgers implement general marketplace bookings.
- `backend/src/modules/marketplace/marketplace.routes.ts` exposes generic patient bookings and partner booking response/start/complete/OTP routes.
- No dedicated `MedicineOrder`, `MedicineOrderItem`, inventory/stock reservation, `DeliveryAssignment`, courier pickup event, or delivery-specific OTP workflow was found in the audited Prisma schema/routes.
- Existing generic booking completion OTP must not be reused as courier proof without an explicit security and lifecycle design.

This confirms that the generic medicine-delivery mode is not yet a complete pharmacy-to-courier service.

## 2. Proposed bounded domain model (additive only)

Names are proposals; validate naming and relation cardinality against the full schema before coding.

### MedicineOrder
- id, publicOrderReference (unique), patientUserId, pharmacyPartnerProfileId
- orderStatus, paymentStatus reference/association, currency (INR), itemSubtotalPaise, deliveryFeePaise, totalAmountPaise
- delivery address snapshot (encrypted or field-level protected), optional coordinates only after explicit location consent
- prescription review status and reviewer metadata; never store a prescription URL as a public field
- idempotencyKey (unique), createdAt, updatedAt, cancelledAt, cancellationReason
- relation to order items, delivery assignment history, audit events and (after financial design review) existing payment/refund ledger references

### MedicineOrderItem
- orderId, pharmacy-owned SKU/product reference, display name snapshot, quantity, unit price snapshot, line total
- prescriptionRequired, approved quantity, pharmacist review outcome
- stock is not considered reserved until an atomic stock reservation succeeds
- no silent substitution: changed product/strength/brand/quantity requires explicit patient approval and a new price confirmation

### PharmacyInventoryItem (or equivalent)
- pharmacyPartnerProfileId, SKU, product/strength/form, availableQuantity, reservedQuantity, active flag, updatedAt
- unique pharmacy + SKU; non-negative quantity invariants
- stock mutation and reservation must use transaction + conditional update to prevent overselling

### DeliveryAssignment
- orderId, deliveryPartnerProfileId, assignmentStatus, offeredAt, acceptedAt, pickedUpAt, outForDeliveryAt, deliveredAt, cancelledAt
- assignment generation/reassignment reason and actor; unique active assignment enforced with an additive PostgreSQL partial unique index
- no courier access to prescription images, diagnosis, unrelated medical records, or patient OTP secret/hash

### DeliveryOtpChallenge
- orderId, purpose, otpHmac, expiresAt, failedAttempts, lockedUntil, consumedAt
- OTP plaintext is shown only to the patient through a trusted channel; never returned by courier APIs or logs
- HMAC secret held only in backend environment; rate-limited, short expiry, one-time use

### DeliveryStatusEvent
- orderId, actorUserId, actorRole, eventType, safe metadata, createdAt
- append-only application behavior; audit trail must record assignment, pickup, status, OTP verification, cancellation and admin override

## 3. State machine

Patient order:
`DRAFT → SUBMITTED → PHARMACY_REVIEW → AWAITING_PATIENT_APPROVAL (only if price/item changed) → ACCEPTED → PACKED → READY_FOR_PICKUP → OUT_FOR_DELIVERY → DELIVERED`

Terminal/exception states:
`REJECTED`, `CANCELLED_BY_PATIENT`, `CANCELLED_BY_PHARMACY`, `CANCELLED_BY_ADMIN`, `DELIVERY_FAILED`, `DISPUTED`, `REFUND_PENDING`, `REFUNDED`.

Rules:
- A prescription-required item cannot move to PACKED until pharmacist review is approved.
- A price or item substitution change pauses the order for explicit patient approval.
- Courier can accept only an eligible, verified assignment and can mark pickup only after pharmacy marks READY_FOR_PICKUP.
- Courier status updates are monotonic and authorized for the current assignment only.
- DELIVERED requires server-side successful patient OTP verification (or a separately audited, tightly controlled admin exception).
- Cancellation/refund must use existing ledger workflows; never silently mutate payment ledger state.
- Every state transition is validated server-side inside a transaction and is idempotent.

## 4. Proposed API surface

Patient:
- POST /api/v1/patient/medicine-orders (Idempotency-Key required)
- GET /api/v1/patient/medicine-orders
- GET /api/v1/patient/medicine-orders/:orderId
- POST /api/v1/patient/medicine-orders/:orderId/approve-changes
- POST /api/v1/patient/medicine-orders/:orderId/cancel
- POST /api/v1/patient/medicine-orders/:orderId/delivery-otp/request
- POST /api/v1/patient/medicine-orders/:orderId/delivery-otp/verify (patient-facing fallback only; courier must never submit or read the secret)

Pharmacy:
- GET /api/v1/partner/medicine-orders/inbox
- POST /api/v1/partner/medicine-orders/:orderId/review
- POST /api/v1/partner/medicine-orders/:orderId/accept
- POST /api/v1/partner/medicine-orders/:orderId/reject
- POST /api/v1/partner/medicine-orders/:orderId/pack
- POST /api/v1/partner/medicine-orders/:orderId/ready-for-pickup

Courier:
- GET /api/v1/delivery/assignments/available
- GET /api/v1/delivery/assignments
- POST /api/v1/delivery/assignments/:assignmentId/respond
- POST /api/v1/delivery/assignments/:assignmentId/pickup
- POST /api/v1/delivery/assignments/:assignmentId/out-for-delivery
- POST /api/v1/delivery/assignments/:assignmentId/complete (OTP verification endpoint must accept only patient-provided proof; avoid exposing OTP to courier client)

Admin:
- GET /api/v1/admin/medicine-orders
- POST /api/v1/admin/medicine-orders/:orderId/assign-delivery
- POST /api/v1/admin/medicine-orders/:orderId/reassign-delivery
- POST /api/v1/admin/medicine-orders/:orderId/resolve-exception

All routes require explicit role checks, ownership checks, verified pharmacy/courier status, schema validation, safe response projections and audit events. Route naming is provisional until existing API conventions are reviewed.

## 5. Privacy, safety and security invariants

- Pharmacy license and pharmacist qualification verification is a hard dispatch gate; delivery partner KYC/approval is a hard assignment gate.
- Do not let the courier access prescription content, clinical notes, patient records, or OTP values. Courier receives only minimum delivery name/contact/address instructions required for the active job.
- GPS is optional. Preserve manually entered address when permission is denied. Collect precise coordinates only with explicit purpose-specific consent, and retain only as long as operationally required.
- No continuous background tracking by default. If active-delivery tracking is later approved, disclose it clearly and stop collection when the job ends.
- Enforce rate limits, OTP attempt caps, replay protection, request idempotency, transactional stock reservation, conditional state transitions and concurrency tests.
- Do not implement automatic substitution.
- Do not integrate personal Razorpay credentials, treat UTR/screenshots as automatic verification, or create wallet/escrow semantics.
- Do not expose payment or clinical data to courier roles. FINANCE_ADMIN remains blocked from clinical data.

## 6. Build sequence and acceptance gates

1. Confirm product/licence requirements and pharmacy data ownership; review full existing Prisma relations and payment ledger before schema design.
2. Finalize schema + additive migration with indexes/check constraints; validate migration on disposable local database and backup/rollback rehearsal. Never reset a shared or production database.
3. Implement domain services and validation with transaction boundaries and concurrency guards.
4. Implement patient, pharmacy, courier and admin APIs with least-privilege response DTOs.
5. Add tests: role matrix, ownership isolation, prescription gating, stock race/oversell, duplicate idempotency key, price-change approval, expired/wrong/replayed OTP, OTP lockout, reassignment race, cancellation/refund, GPS denied, network retry, data minimization and audit immutability.
6. Add web and Android screens only after API contract is stable; keep feature unavailable when required provider verification or SMS delivery is not configured.
7. Verify CI, synthetic-data staging, backups and operational support. No production migration or deployment without owner approval.

## 7. Explicit non-goals in this design commit

- No code implementation or schema migration.
- No payment gateway activation, live SMS/DLT activation, Maps billing, paid hosting, or other paid resource.
- No production deployment, DNS changes, or real patient data.
- No claim that AYUVDWAR brand is trademark-cleared.
