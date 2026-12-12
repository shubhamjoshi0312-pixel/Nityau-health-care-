# Medicine Delivery Backend Integration Notes

This companion note records the concrete integration points found during the follow-up read-only audit of `main` on 2026-12-08. It is planning guidance, not a code change.

## Existing backend conventions to preserve

1. Express app composition is in `backend/src/app.ts`. Marketplace routers are imported from `backend/src/modules/marketplace/marketplace.routes.ts` and mounted under:
   - `/api/v1/patient/marketplace`
   - `/api/v1/partner/marketplace`
   - `/api/v1/admin/marketplace`
   - `/api/v1/webhooks/marketplace`
   Dedicated medicine routes should be mounted explicitly in app composition; avoid adding broad route handlers to generic booking endpoints.
2. Marketplace route handlers use `authenticateToken`, `requireRole`, `AuthenticatedRequest`, `sendSuccess`, and pass a small actor object to `marketplaceService`. Reuse these conventions and keep role checks at the route boundary plus ownership checks in the service.
3. `marketplace.service.ts` uses Zod schemas from `marketplace.schemas.ts`, typed Prisma enums, `auditService`, AES-256-GCM field encryption helpers, and `runSerializableTransaction`. New medicine modules should follow established patterns rather than create a second transaction/audit framework.
4. The partner operational middleware in marketplace routes checks `PartnerProfile.verificationStatus === VERIFIED_APPROVED`. Medicine pharmacy and courier operations need category-specific checks as well; a generic approved profile alone is not sufficient.
5. Existing `PARTNER_USER_ROLES` includes PHARMACY and DELIVERY; `USER_ROLE_TO_PARTNER_CATEGORY` maps them to PHARMACY and DELIVERY_PARTNER. Keep the existing mapping, but ensure each medicine endpoint checks the exact expected category.
6. Existing `LockLevel` hierarchy in `marketplace.types.ts` currently ends at L18 and has explicit global ordering requirements. If the medicine workflow touches patient, partner, booking, payment or inventory rows in one transaction, define and document new lock levels after reviewing all affected paths. Never silently insert a lower-numbered lock after an existing higher-numbered acquisition.
7. Existing patient marketplace consent middleware is `assertActivePatientConsent`; determine whether medicine ordering requires a distinct consent purpose and version before implementation. Do not treat general booking consent as permission for GPS tracking or sharing clinical data with couriers.
8. Existing payment ledger and refund machinery is booking-centric. Before connecting MedicineOrder to money movement, decide whether a medicine order is a separate payable aggregate or a carefully modelled child of MarketplaceBooking. Do not create parallel balance, wallet, escrow or payout tables without financial review.

## Recommended module boundaries

- `backend/src/modules/medicine-orders/medicine-orders.routes.ts`: role-scoped patient/pharmacy/admin order endpoints.
- `backend/src/modules/medicine-orders/medicine-orders.service.ts`: state machine, patient ownership, pharmacy ownership, price approval, stock reservation and audit.
- `backend/src/modules/medicine-orders/medicine-orders.schemas.ts`: strict request validation and bounded strings/quantities.
- `backend/src/modules/delivery/delivery.routes.ts`: delivery-partner-only assignment inbox and status endpoints.
- `backend/src/modules/delivery/delivery.service.ts`: current-assignment authorization, monotonic delivery transitions and patient confirmation proof.
- Keep delivery DTOs minimal: no prescription payload, diagnosis, clinical notes, OTP plaintext/HMAC, or unrelated patient record fields.

These names are suggestions; first inspect the full existing module tree and test conventions before creating files.

## Hard implementation blockers to resolve before migration

- Confirm the authoritative pharmacy licence and pharmacist verification fields and who may approve them.
- Confirm whether pharmacy inventory is manually maintained by partners or imported from a reliable source; do not display availability as live if it is not.
- Confirm prescription handling, retention, access audit and deletion requirements.
- Confirm whether a compliant SMS/DLT OTP provider is configured; if not, the order can be tested with synthetic test-only OTP injection but must not be represented as production-ready.
- Confirm payment ownership and refund flow; current personal Razorpay account is not an approved platform gateway.
- Confirm patient address retention, courier contact masking, and whether any location tracking is actually needed.
- Review all existing Prisma relations and migration history before defining foreign keys. Use additive migrations only; test on a disposable local database first.

## Test-first implementation order

1. Unit-test pure state transition rules and role/ownership policy without database writes.
2. Add Prisma schema + migration only after data model review; validate generated client and migration against a disposable database.
3. Test inventory reservation under concurrent requests and idempotent order creation.
4. Test every route's role matrix and ensure courier DTOs contain no clinical/prescription/OTP secret fields.
5. Test patient-approved price changes, pharmacy rejection, cancellation, reassignment, expired/replayed/wrong OTP and audit events.
6. Wire website and Android UI only after API contract and automated backend tests pass.

## Current status

- Read-only audit complete for marketplace service, route module, shared role/lock types and Express app composition.
- No runtime implementation, schema edits, migration, or CI workflow was changed in this branch.
- The design PR remains a draft pending human review; do not merge it as a substitute for implementation.
