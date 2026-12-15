# AYUVDWAR Lab & Patient Workflow — Final Requirements

Status: implementation specification / acceptance criteria. This document does not claim these features are already implemented or deployed.

Scope is limited to the patient laboratory journey and laboratory partner portal. Do not expand this change into doctor, pharmacy, home-care, or general site redesign work.

## Product decisions

- At the start of a lab booking, the patient must choose one of two modes:
  1. Visit the laboratory: `CLINIC_OR_FACILITY`.
  2. Home sample collection: `SAMPLE_PICKUP`.
- The selected mode filters the services, labs, slots, fees, and payment instructions. Do not show unrelated delivery modes in the lab journey.
- Laboratory visit is cash-at-lab (COD). Do not show UPI or online payment for this mode.
- Home collection shows a location picker, explicit permission to share precise location, a mandatory full manual address, and optional arrival instructions.
- The patient sees and accepts the complete price before submitting a booking. A quoted amount is immutable after booking; any change requires renewed patient consent.
- AYUVDWAR lab commission is 5% (500 basis points) on the test price only.
- The distance/travel fee is a separate pass-through component and has 0% AYUVDWAR commission.
- Suggested travel formula: max(₹30, one-way verified road distance in km × ₹10). This is equivalent to ₹5/km each way, with a ₹30 minimum. The rate must be configurable, versioned, and visible before booking.
- Road distance must come from a route/distance provider, not straight-line GPS distance. Never fabricate a route distance. A lab must have verified map coordinates before home collection distance pricing can be offered. If a route cannot be calculated, do not silently estimate or create a misleading quote.
- Keep existing patient, partner, booking, medical-record, and payment data. Use additive migrations; never reset or delete production/staging data.

## Patient lab journey

### Discovery and choice
- First ask “Where would you like to get tested?” with only Lab Visit and Home Sample Collection.
- Search by test name in Hindi or English, category, and optionally lab name.
- Show only verified, publicly listed, accepting laboratories with an active approved test, valid license, compatible delivery mode, and a future available slot.
- Show lab name, verified status, address, map, phone/contact option, opening/available slots, test price, preparation instructions, and expected report turnaround time when supplied and verified.
- Allow comparison by price, distance, and available time without unsupported quality claims.
- Reviews can only be submitted by patients with a completed booking; disclose that ratings are based on verified bookings.

### Lab visit booking
- Patient selects lab, tests, date, and slot.
- Show lab address/map, arrival instructions, test preparation, itemized amount, and cash-at-lab payment policy.
- No UPI intent, UTR submission, or online payment prompt for lab-visit bookings.
- Booking must not expire after the existing online-payment timeout merely because no online payment was made.
- Lab accepts/rejects the booking. Rejection requires a reason and patient notification.
- On arrival, lab can verify booking using a booking number or QR code.
- Lab staff records cash received against the booking; record amount, time, staff identity, and receipt number. Patient sees receipt and payment status.
- Cash entry must be auditable and protected against duplicate posting or unauthorized edits.

### Home sample collection booking
- Patient selects a lab and home-collection-capable test.
- Offer map pin/location selection and current location as an optional convenience; do not require location permission to proceed if the patient enters a valid manual address.
- Require a complete manual address and optional landmark/instructions.
- Ask explicit, separate consent to share precise location with the assigned lab/collector for this booking.
- Calculate one-way road distance from the verified lab coordinates to the patient-selected location using a configured routing provider.
- Show distance, rate, minimum fee, travel fee, test fee, and total before confirmation.
- Store a server-calculated, immutable quote snapshot including route provider, route distance, rate/config version, and fee. Do not trust a client-supplied price or distance.
- If no route provider is configured, no lab coordinates exist, or route calculation fails, do not invent a price. Explain that home collection distance pricing is temporarily unavailable and offer lab visit instead.
- Assign/identify the authorized collector; show name and verified contact details when assignment exists.
- Track accepted, collector assigned, en route (when supported), sample collected, received by lab, processing, verified report, and report released.
- Record sample handoff/custody events and QR/barcode identifier where operationally supported.
- Any additional charge, changed route/fee, or reschedule affecting price requires patient approval before proceeding.

## Test master catalogue and lab service controls
- Maintain a centrally managed test master catalogue with Hindi/English names, categories, specimen, preparation/fasting guidance, expected turnaround time, and required clinical notes where applicable.
- Labs select only tests they can actually perform or transparently identify an approved referral/outsource arrangement.
- Labs set their own test prices and service capacity.
- Price changes are versioned and audited; existing bookings retain their original quote.
- Each lab test has an approval state, active/inactive state, compatible mode, duration, slots, and daily capacity.
- Slot creation must prevent overlapping over-capacity bookings, respect blocked days/holidays, and prevent booking in the past.
- When a lab is closed, not accepting bookings, its license expires, a test is inactive, or capacity is exhausted, affected options must not be bookable.
- Do not imply accreditation/certification unless verified documents and expiry are checked.

## Report and medical-record handling
- Reports must be linked to the correct patient, booking, lab, and test.
- Upload is limited to authorized lab users.
- Verify patient/booking identity before release.
- Record uploader, verifier, timestamps, version, and correction reason.
- A corrected report creates a new version; preserve prior versions and audit trail.
- Patient receives notification when a verified report is released.
- Patient can securely view/download PDF; no public, guessable, or indefinite report links.
- Record report view/download/share access.
- Sharing with a doctor or another provider requires separate, purpose-specific patient consent and expiry/revocation.
- Provide a report query/correction workflow. The app must not diagnose or reinterpret laboratory results.
- Critical-result escalation follows the laboratory's documented clinical SOP and qualified professional review; do not create automated diagnosis or unsupported medical advice.

## Commission, cash, travel, refunds, and statements
- Separate test price, existing partner service/home fee (if applicable), distance travel fee, gross total, platform commission, partner payable, cash collected, refunds, and outstanding balance.
- For lab bookings, commission is 500 bps on test price only. Travel fee has 0 bps platform commission.
- Do not silently repurpose existing `homeVisitFeePaise` as a distance fee; model travel fee as a separate booking component.
- Define the travel-fee recipient (lab, collector, or split) before settlement implementation and show the recipient/allocation to the lab and admin.
- Lab visit cash collection and home-collection payment methods must be explicit. Do not assume cash-at-lab applies to home collection.
- Reconcile cash recorded by the lab against booking amount and any patient receipt.
- Refund rules distinguish before collection, after collection, sample rejected, lab cancellation, patient cancellation, and report delay. Show eligibility and amount before submission.
- Refunds, commission reversals, and partner settlement adjustments must be ledger-backed and idempotent.
- Provide per-booking and monthly lab statements with gross test revenue, platform commission, travel component, cash/online receipts, refunds, payable, and payout status.
- Preserve existing financial ledger semantics; do not force cash receipts into a UTR-only payment record.

## Laboratory partner portal
- Keep the four agreed primary tabs: Bookings, Services, Time Slots, Earnings & Payout.
- Use a hamburger menu for secondary navigation and mobile-friendly single-column layout.
- Show a clear Accepting Bookings ON/OFF switch.
- Use plain laboratory language, not raw technical enum names.
- Bookings tab: separate lab visits and home collections; filters for new/today/upcoming/completed/cancelled; accept/reject with reason; booking QR/ID; patient contact/address only as needed for that booking; sample and report status.
- Services tab: choose from master catalogue, set price, mode availability, preparation instructions, report turnaround time, and daily capacity; show approval status and price history.
- Time Slots tab: create/edit/block slots, holidays, daily capacity, and service-specific availability; never allow overbooking.
- Earnings & Payout tab: itemized booking earnings, 5% commission on test fee only, travel-fee allocation, cash receipts, refunds, payable, payout requests, and history.
- Staff accounts are optional and least-privilege; staff must not access unrelated patient records, payouts, or admin controls.
- The lab portal must not expose super-admin controls.

## Admin controls limited to lab/patient operations
- Verify lab identity, registration/license, issuing authority, expiry, address, map coordinates, and permitted services.
- Approve/suspend/unlist labs and services with reason and audit log.
- Review test master catalogue changes.
- Configure and version travel rates and route-provider settings.
- Configure lab commission at 500 bps on test price; prevent travel-fee commission.
- Review bookings, cash receipts, payment exceptions, refunds, disputes, report corrections, and access logs.
- Show operational dashboard: new/accepted bookings, pending collections, samples in transit, pending reports, overdue reports, cash not reconciled, complaints, refunds, and commission.
- Patient-facing and lab-facing navigation must remain separate. Do not show admin login or partner portal in patient navigation.

## Notifications and support
- Booking created/accepted/rejected, reminder, collector assignment, collection, lab receipt, report delay, report release, payment receipt, refund, and complaint status notifications.
- SMS/app notification delivery status should be observable; do not claim a notification was sent if the provider rejected it.
- Patient and lab can raise support tickets with category, description, attachments where supported, ticket number, owner, status, and resolution notes.
- Cancellation/reschedule rules and fees must be visible before confirmation.

## Security, privacy, and reliability
- Separate patient consent for service delivery, medical-record processing, and precise location sharing.
- Least-privilege patient/lab/staff/admin access.
- Encrypt sensitive address/clinical data at rest and in transit.
- Avoid exposing full patient address to unrelated partners or after the booking no longer requires it.
- Audit changes to prices, bookings, payment, report versions, consent, access, refunds, and admin decisions.
- Prevent duplicate booking submissions, duplicate cash receipts, duplicate UTRs, and replayed operations with idempotency keys.
- Rate-limit authentication and sensitive operations.
- Backups must be restored in a tested recovery exercise.
- Use synthetic test patients and payment data only in automated/staging tests. Never test with real patient data or real payments.

## Implementation and release gates

Implement in small, reviewable changes:
1. Backend data model and migration for payment method, COD lifecycle, separate travel fee quote, route quote snapshot, and cash receipt audit.
2. Server-side booking validation, pricing, 5% test-only commission, COD non-expiry, payment/settlement/refund handling.
3. Lab patient UI: initial two-mode choice, mode-specific catalogue, map/manual address, price breakdown, consent, booking and tracking.
4. Lab partner portal: four tabs and operational workflow.
5. Report upload/version/release and patient medical record access.
6. Notifications, support, audit, and operational dashboard.
7. Tests, staging deployment, end-to-end acceptance, then production release only after explicit review.

Required tests include:
- Lab visit never displays UPI and does not expire for unpaid online payment.
- Home collection requires address and consent when sharing precise location; location denial still permits manual address.
- Travel fee uses server-side road distance, minimum ₹30, ₹5/km each way; no route means no invented quote.
- 5% commission applies only to test price; travel component commission is exactly zero.
- Client cannot tamper with amount, distance, lab, service, or slot.
- Existing bookings retain their original price and commission snapshot.
- Duplicate submissions/cash receipt attempts are idempotent.
- Lab cannot see another lab's booking or unrelated patient medical records.
- Patient cannot see partner/admin portal routes.
- Lab accepts/rejects, records cash, tracks sample, uploads/verifies/releases report, and patient can view/download it.
- Refund and settlement arithmetic balances in paise.
- Existing records remain intact after additive migration and rollback plan is documented.

## Non-goals for this work
- Do not implement doctor, pharmacy, delivery, home-care, advertising, subscriptions, or unrelated branding work in this lab/patient feature branch.
- Do not deploy untested schema or payment changes directly to production.
- Do not claim a feature is complete until code, migration, automated tests, staging deployment, and end-to-end verification pass.

## Baseline code audit (2026-12-15)

The following are verified observations from the current feature branch source, not implementation claims:

- `ServiceDeliveryMode` already includes `CLINIC_OR_FACILITY` and `SAMPLE_PICKUP`; the lab journey can use these existing modes without introducing a competing lab-only mode enum.
- `createMarketplaceBookingSchema` currently accepts partner, service, slot, optional patient address, and clinical notes only. It does not accept a patient-selected lab mode, precise-location consent, or a route quote. The server derives `deliveryMode` from the service catalogue.
- `createMarketplaceBooking` currently creates every marketplace booking with `bookingStatus=PENDING_PAYMENT`, `paymentStatus=UNPAID`, and a 15-minute `paymentExpiresAt`. This is incompatible with cash-at-lab until the backend lifecycle is changed.
- Existing patient payment submission accepts manual UPI/bank UTR only. `PaymentLedgerEntry.externalReferenceUtr` is unique and required; a cash receipt must therefore be a separate auditable record, not a fabricated UTR or a fake online payment.
- Existing price calculation uses `homeVisitFeePaise` and `homeVisitFeeCommissionBps` for several delivery modes. The new route-based travel fee must not be mixed into that existing field or alter other service categories.
- Existing booking API does not accept or return a server-authoritative route quote. A client-side distance or fee must never be trusted for financial calculation.

### Required compatibility approach

- Preserve existing booking behavior for non-lab categories unless a separately tested change explicitly covers them.
- Apply COD behavior only when the authenticated partner is a verified LAB and the service/mode combination is an approved lab visit.
- Add a dedicated payment-method marker and dedicated cash-receipt ledger with immutable receipt number, amount in paise, booking ID, collector staff/user ID, received timestamp, and audit actor. Receipt creation must be transactional and idempotent.
- For a COD lab visit, do not create a fake UTR ledger entry and do not start the online-payment expiry timer. The booking remains visible as cash due until the authorized lab user records the exact receipt; only then may the payment state become paid/verified.
- Add route-fee quote fields separately from legacy home-visit fee fields. The server must recompute/validate the route quote and persist its immutable snapshot.
- Keep the travel-fee beneficiary/allocation as an explicit financial-policy decision. A recommended operating model is that the lab is accountable for the travel fee and any collector compensation internally, but this must be confirmed before partner settlement code allocates money.

### Additional client and access-path audit (2026-12-15)

- The same marketplace booking flow exists in the Android app, including `BackendMarketplaceRepository.kt` and `PatientMarketplaceSection.kt`. A backend-only COD change would leave Android showing stale payment states or payment prompts.
- The website API wrapper is in `website/src/api/marketplace.api.ts`; the dedicated booking UI is in `website/src/pages/DedicatedBookingPage.tsx`. The mobile and website clients must consume the same server-returned payment method, quoted totals, and booking lifecycle rather than independently deciding whether UPI is allowed.
- The backend marketplace router currently exposes patient booking creation and manual UTR submission, partner booking response, and admin payment verification. There is no lab cash-receipt route in the current router.
- The existing partner acceptance operation accepts only `CONFIRMED` bookings. COD creation therefore needs a deliberate state transition that allows a lab to accept a cash-due booking without treating it as an online payment or marking it paid.
- A separate cash-receipt feature must be represented in the in-memory test database adapter as well as Prisma schema/migration; otherwise the production model and automated test behavior will diverge.

### Cross-client release gate

Do not call lab-visit COD complete until all of these agree:
1. Backend returns a lab-visit cash-at-lab payment method and a cash-due state.
2. Patient website and Android both hide UPI/UTR entry for that booking.
3. Lab portal can accept the booking and record cash against the exact amount, with an immutable receipt and idempotency.
4. Patient website and Android both display the same receipt/payment state.
5. The online-payment expiry worker cannot expire cash-at-lab bookings.
6. Existing non-lab UPI/UTR flows and historical booking defaults remain unchanged.
