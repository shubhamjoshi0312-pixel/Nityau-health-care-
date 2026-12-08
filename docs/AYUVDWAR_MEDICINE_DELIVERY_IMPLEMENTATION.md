# AYUVDWAR Medicine Delivery & Location — Engineering Plan

Status: implementation baseline for issue #55. This document is not a claim that the workflow is implemented or production-ready.

## Existing platform facts

- Marketplace already has `PartnerCategory.PHARMACY` and `PartnerCategory.DELIVERY_PARTNER`.
- User roles already include `PHARMACY` and `DELIVERY`.
- `ServiceDeliveryMode.MEDICINE_DELIVERY` exists, but it is only a generic service delivery mode.
- Existing partner workspace and booking APIs operate on `MarketplaceBooking`; they do not model a pharmacy order being independently handed to a courier.
- Existing partner profile registration requires generic registration/license fields. Pharmacy and courier KYC need category-specific validation and review; do not treat a courier as a medical license holder.
- Google Maps widget can show a map and open external search/directions. It does not provide dispatch, route optimization, or live courier tracking.
- Do not expose patient completion OTP to a courier account.

## Target order lifecycle

`DRAFT -> SUBMITTED -> PHARMACY_REVIEW -> ACCEPTED -> PACKING -> READY_FOR_PICKUP -> DELIVERY_ASSIGNED -> COURIER_ACCEPTED -> PICKED_UP -> OUT_FOR_DELIVERY -> DELIVERED`

Controlled alternate transitions:
- pharmacy: `PHARMACY_REVIEW -> REJECTED`, `ACCEPTED/PACKING -> CANCELLED`
- courier: `DELIVERY_ASSIGNED -> ASSIGNMENT_DECLINED`; admin may reassign
- admin: `DELIVERY_ASSIGNED/COURIER_ACCEPTED -> REASSIGNMENT_REVIEW`
- patient: cancel only while policy allows; later cancellation requires support/refund review
- failed/undeliverable: `OUT_FOR_DELIVERY -> DELIVERY_FAILED -> REDELIVERY_PENDING | RETURN_TO_PHARMACY`
- final states are immutable except audited admin correction; never silently rewrite history.

Every transition must be server-authorized, conditional on the current state, transactional, idempotent, and recorded in an append-only event/audit record.

## Proposed data model (additive migration only)

1. `MedicineOrder`: text UUID-compatible ID convention matching existing schema; patient user and patient IDs; pharmacy profile; order reference; status; address snapshot; optional consented latitude/longitude; patient delivery instructions; price totals in paise; prescription review status; timestamps; idempotency key.
2. `MedicineOrderItem`: order, catalog/product code, item name snapshot, quantity, unit price paise, tax/discount snapshots, prescription-required flag, substitution approval state. No silent substitution.
3. `MedicineOrderDocument`: order, existing MedicalDocument reference or secure document link reference, document category, uploader and access policy. Never put public Drive URLs in courier payloads.
4. `MedicineDeliveryAssignment`: order, courier PartnerProfile, assigned by, assignment status, accepted/declined timestamps, pickup and delivery timestamps, attempt count. Unique active assignment must be enforced transactionally.
5. `MedicineDeliveryEvent`: order, assignment, actor user/role, event type, safe location snapshot only when explicitly consented, timestamp, metadata allowlist. No mutable audit history.
6. `MedicineDeliveryOtp`: order, salted/HMAC digest only, expiry, failed attempts, consumed timestamp. Plaintext OTP returned only to patient through the authorized patient view or notification path; never courier workspace or logs.
7. `MedicineOrderStatus` / assignment enums and corresponding indexes/check constraints.

Before schema work, inspect actual User/Patient/PartnerProfile key types, current audit writer, encryption helpers, transaction/lock conventions, and migration SQL conventions. Do not assume Prisma UUID fields are PostgreSQL UUID columns; this repository has existing text-key relationships.

## API surface to implement

Patient:
- `POST /api/v1/patient/medicine-orders` (idempotent create)
- `GET /api/v1/patient/medicine-orders`
- `GET /api/v1/patient/medicine-orders/:orderId`
- `POST /api/v1/patient/medicine-orders/:orderId/cancel`
- `POST /api/v1/patient/medicine-orders/:orderId/substitution-decision`

Pharmacy (approved PHARMACY role only):
- `GET /api/v1/pharmacy/medicine-orders`
- `POST /api/v1/pharmacy/medicine-orders/:orderId/review`
- `POST /api/v1/pharmacy/medicine-orders/:orderId/accept`
- `POST /api/v1/pharmacy/medicine-orders/:orderId/reject`
- `POST /api/v1/pharmacy/medicine-orders/:orderId/ready-for-pickup`

Courier (approved DELIVERY role + DELIVERY_PARTNER category only):
- `GET /api/v1/delivery/jobs` (only eligible assigned/offered jobs; no clinical notes or prescription files)
- `POST /api/v1/delivery/jobs/:orderId/respond`
- `POST /api/v1/delivery/jobs/:orderId/pickup`
- `POST /api/v1/delivery/jobs/:orderId/out-for-delivery`
- `POST /api/v1/delivery/jobs/:orderId/complete` (patient-entered OTP verification; courier submits OTP, but cannot retrieve it)
- `POST /api/v1/delivery/jobs/:orderId/failed-attempt`

Admin:
- pharmacy/courier KYC review, assignment/reassignment, dispute review and audit history under existing admin auth and least-privilege rules. FINANCE_ADMIN must not gain clinical-document access.

All endpoints require Zod strict schemas, ownership checks, role/category checks, verified/approved profile checks, rate limits for OTP, safe error messages and audit events. Do not expose patient clinical notes, prescription files, full home address or phone to couriers until an active assignment requires the minimum delivery details.

## Maps and location policy

- Keep address/manual pin entry usable when GPS is denied or unavailable.
- Request browser/device location only after an explicit user action and explain purpose.
- Persist coordinates only with explicit consent; validate ranges and avoid retaining precise coordinates after the delivery retention window.
- Customer sees pharmacy/order location and status. Courier location updates are active-delivery-only and explicitly disclosed; stop collection on completion/cancellation.
- Never claim live tracking from a static Google Maps embed.
- Google Maps browser key must be restricted by allowed website referrers and only necessary APIs. Keep it out of Git. Do not enable billable APIs or paid billing without owner approval. Use current free/OSM fallback where lawful and reliable.

## Required automated tests

- Role and ownership isolation across patient, pharmacy, courier, admin.
- Pending, rejected, suspended and wrong-category partners cannot operate.
- Prescription-required item cannot be dispatched before pharmacist review.
- Stock/price change and unavailable product handling; no unapproved substitution.
- Duplicate create/accept/pickup/complete requests and concurrent assignment attempts.
- Wrong, expired, reused OTP; brute-force/rate-limit; OTP never returned to courier.
- Cancel/reassign/failed-delivery/return paths and immutable event history.
- GPS denied, invalid coordinates, revoked consent, network interruption and stale location.
- Sensitive fields absent from courier responses and logs.
- Existing marketplace/payment/refund/settlement tests remain green.

## Release gates

1. Backend and website build/typecheck plus all tests pass.
2. Migration is additive and reviewed against the actual staging DB provider; backup and migration status are verified first.
3. Staging deployment is manual (auto-deploy is off); verify patient/pharmacy/courier/admin journeys with synthetic data only.
4. No live patient data until privacy/security and legal checks are complete.
5. No personal Razorpay account integration; no automatic UTR/screenshot payment trust.
6. Rename sweep to AYUVDWAR is a separate coordinated task across website, Android, admin, legal documents, emails, app metadata and assets. Keep the purchased domain unchanged unless owner decides otherwise. Proposed brand name is not legally cleared by this code change.
