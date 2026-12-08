See GitHub issue #55 for the required medicine-order, pharmacy, courier, admin, Maps, security, testing and release acceptance criteria. This file is the implementation checklist; it does not assert that the feature is complete.

Existing backend delivery-mode enum values are HOME_VISIT, CLINIC_OR_FACILITY, TELECONSULTATION, SAMPLE_PICKUP and MEDICINE_DELIVERY. Website contracts and selectors must use these exact values; do not use CLINIC_VISIT or SAMPLE_COLLECTION.

The current Maps widget is a map/location helper, not courier dispatch, route optimization or live tracking. Do not represent it as live tracking until a consented, active-delivery location pipeline exists.

Medicine delivery must be a separate order-to-pharmacy-to-courier workflow, not a generic MarketplaceBooking assigned to a pharmacy. Use additive migrations only after inspecting actual database key types and verifying a backup. Never expose a delivery OTP to the courier, never allow silent medicine substitutions, and never auto-trust UTR/screenshot submissions.

Before release: role/ownership and KYC enforcement, prescription review, idempotency/concurrency, OTP attempt limits, audit history, location minimization, cancellation/reassignment/dispute paths, backend+website builds and automated tests must all pass. No paid Maps billing, production migration, or production deployment without owner approval.