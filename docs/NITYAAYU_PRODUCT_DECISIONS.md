# NityaAyu — Agreed Product Decisions (Working Specification)

Status: planning baseline; not all items below are implemented or approved for production.

## Brand and experience
- Brand direction: original, calm, premium, patient-friendly identity; deep emerald/jade, warm ivory, restrained brushed/champagne gold.
- Keep three coordinated logo forms: primary brand mark, flat UI mark, and compact app icon.
- Avoid copying other brands, harsh glow, flashing, or unnecessary motion. Use readable Hindi/English typography, accessible contrast, and reduced-motion support.
- Chosen tagline for consideration: **“जहाँ ज़रूरत आपकी, वहाँ स्वास्थ्य सेवा हमारी।”**
- Do not replace existing app/site logos until the final artwork is approved and trademark/design clearance is checked. No claim of global uniqueness or legal clearance.

## Nursing and home-care marketplace
- Nursing staff may maintain a profile with identity, qualifications, nursing-council registration where applicable, experience, specialties, languages, service area, availability, and supporting certificates.
- Separate registered nurses/ANM from GDA/patient-care attendants; never present an attendant as a nurse.
- Staff can propose their own fixed price per approved service before a booking is placed.
- A patient's confirmed booking must retain an immutable server-side price snapshot. The provider must not increase the agreed service price after booking.
- Proposed rule: a provider can update a service price no more than once per India calendar day; this requires validation against the intended service categories before release.
- Advanced procedures (catheter insertion/change, NG/Ryle's tube insertion/change, tracheostomy care, ICU-level care) must remain disabled until role-specific qualifications, clinician orders, protocols, infection control, supervision, and escalation arrangements are verified.
- AI document scanning is only a screening aid (OCR, completeness, mismatch/tampering flags); it cannot authenticate a certificate by itself. Human/admin verification and issuing-body/registration checks are required before approval.
- Nursing platform fee discussed: proposed 10% of the service fee, subject to contract, tax, and legal review. Any travel allowance is separate and passed through to the staff; no platform commission on that allowance.
- Travel allowance should be calculated by the app using the approved road route from the staff's verified current/declared service starting point to the patient's address and back, at a centrally governed per-km rate. Show the amount before booking and lock it with the booking. Do not let staff add arbitrary travel or extra charges.
- No off-app extra payments. Show the complete confirmed amount and a complaint route to the patient and staff.

## Partner pharmacy
- Pharmacy partner can manage medicine catalog, generic/salt, strength, manufacturer, pack, MRP/sale price, batch, expiry, available stock, out-of-stock status, and order fulfilment status.
- Only appropriately licensed pharmacies and registered pharmacists may fulfil medicine orders. Prescription-only medicine rules, invoice, batch/expiry checks, storage, and applicable online-sale requirements must be followed.
- Partner edits must be auditable; medicine identity/salt/strength must not be silently changed for an existing catalog item.

## Diagnostic laboratory
- Lab partner can manage available tests/packages, prices, home sample collection, service areas, collection slots, expected report turnaround, sample/report status, delay reason, and authorized report upload.
- Patient reports are sensitive health data: use access controls, consent, audit trails, and secure storage. Only authorized lab personnel may issue/upload reports.

## Doctors and clinical boundaries
- Doctor controls consultation fee and availability; show fee before booking.
- Do not pay or collect referral commissions for directing patients to doctors or diagnostic tests. Use only lawful, transparent software/administrative service arrangements where appropriate.
- Government-employed doctors must not be onboarded for paid private consultations until their applicable service rules and written permissions are verified.
- No AI diagnosis/prescribing. RMP makes clinical decisions; telemedicine is used only when appropriate, with in-person/emergency referral when needed.
- Government health facilities and free government options should remain visible where useful.

## Pricing, payment, and platform revenue
- Nursing fee example discussed: provider's service fee with a proposed 10% platform fee; this is a proposal, not yet a production setting.
- Travel allowance is separately calculated and paid to the provider without platform commission.
- Pharmacy/lab revenue should initially use transparent fixed software/administration plans only for real services delivered, not hidden per-prescription or per-referral commissions.
- All displayed fees, platform charges, taxes, travel allowance, cancellation/no-show rules, refunds, and settlement amounts must be disclosed before confirmation.
- Keep immutable booking snapshots and auditable partner settlement/payment ledgers. Never retroactively change old bookings when catalog prices or commission settings change.
- No payment provider, paid hosting, or other paid resource is to be activated without the owner's explicit approval.

## Booking trust and cancellation protection
- Verify patient mobile number; show provider identity, service fee, travel allowance, and final total before booking.
- Define cancellation before dispatch, after dispatch, arrival/no-show, provider cancellation, and emergency exceptions in a published policy.
- No-show/cancellation charges must be reasonable, disclosed in advance, based on actual travel/cost rules, and provide a dispute/waiver path. Do not automatically label a patient fraudulent for a single missed visit.

## Admin governance
- One initial SUPER_ADMIN only; no public admin self-registration.
- SUPER_ADMIN creates/invites Operations, Finance, Clinical, and Support users with least-privilege roles.
- Finance role must not access clinical records beyond the minimum required for payment operations.
- Admin actions, price changes, approvals, suspensions, refunds, and account changes must be audit logged.
- Partner profiles, licenses, service catalog entries, certificates, and high-risk services require human approval before going live.

## Admin login — current backend implementation
- The backend exposes `POST /api/v1/admin/bootstrap` for one-time creation of the first SUPER_ADMIN. It requires a server-side `ADMIN_BOOTSTRAP_TOKEN` of at least 32 characters and the `X-Admin-Bootstrap-Token` request header. It is permanently unavailable after a SUPER_ADMIN already exists.
- Bootstrap request body fields: `mobile` (10-digit Indian mobile), `password` (at least 8 characters with letters and numbers), and `fullName`.
- After bootstrap, sign in through `POST /api/v1/auth/login` using that mobile number and password. The login response includes the access token and user role. Admin API routes require the appropriate role.
- Only SUPER_ADMIN can create managed admin/staff accounts via `POST /api/v1/admin/users`.
- Never put the bootstrap token, password, JWT secret, or real credentials in GitHub, screenshots, chat, or a committed `.env` file. Configure secrets only in the trusted server environment.
- The repository includes a same-origin browser Admin Operations dashboard served by the backend at `/admin` (with `/admin/styles.css` and `/admin/app.js`). It includes an initial login screen and implemented operations views for overview, home-care booking queue/dispatch, user directory, audit logs, and marketplace operations. This is an embedded backend-served dashboard, not a separate `admin/` folder. It is not a live public URL until the backend is securely deployed behind HTTPS and production configuration is completed. Confirm every screen's backend integration and role permissions in tests before production use.

## Release conditions
- Do not use real patient data until production authentication, authorization, consent, privacy, audit logging, secure hosting, backups/restore, incident response, and clinical governance are verified.
- Pilot launch must show only services and providers actually verified and available in the patient's service area.
- This document is a working specification; implementation, tests, legal review, and owner's final brand approval are still required.
