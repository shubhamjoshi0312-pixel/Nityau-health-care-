# AYUVDWAR Lab Home Sample Collection Lifecycle

## Scope and invariants

This workflow applies to home sample collection bookings and must remain linked to the existing marketplace booking, patient consent, lab partner, sample tracking record, and medical report. Existing patient records and historical bookings must remain readable.

### Required state sequence

1. `CONFIRMED` — booking is paid/verified and waiting for lab response.
2. `PARTNER_ACCEPTED` — lab accepts; collector assignment is recorded.
3. `COLLECTOR_EN_ROUTE` — assigned collector starts the visit; consent-based location sharing begins.
4. `COLLECTOR_ARRIVED` — collector marks arrival at the patient's pinned location.
5. `SAMPLE_COLLECTED` — patient confirms collection using a short-lived, rate-limited OTP. This OTP must not be reused as the final booking-completion OTP.
6. `RETURNING_TO_LAB` — collector marks return journey; location sharing remains active for this booking.
7. `RECEIVED_AT_LAB` — authorized lab receiver confirms physical handover. Record receiver and timestamp.
8. `PROCESSING` — lab starts testing only after receipt.
9. `TESTING_COMPLETED` — lab records completion of analysis.
10. `REPORT_READY` — report has been uploaded and is ready for authorized verification.
11. `REPORT_RELEASED` — verified report is made available to the patient; booking completion and settlement rules run only after all required conditions are met.

Exceptional terminal/side states: `RECOLLECTION_REQUIRED`, `REJECTED`, `CANCELLED`, and `LOCATION_SHARING_STOPPED` (the last is a tracking flag, not a clinical sample status).

## Location privacy and safety

- Store patient destination coordinates on the booking only after explicit patient consent.
- Store collector live coordinates in a separate short-lived location record keyed to the booking and assigned collector.
- Only the patient who owns the booking, the assigned collector, and explicitly authorized operations roles may read tracking data.
- Collector must grant browser/app location permission and explicitly start sharing for the active visit.
- Use HTTPS, validate coordinate ranges, rate-limit writes, reject stale/out-of-order updates, and retain only the minimum location history needed for the service/audit policy.
- Stop sharing on completion, cancellation, reassignment, or explicit collector stop; never expose a collector's location outside the assigned active booking.
- The patient must see last update time and a stale/offline indicator; do not present stale coordinates as live.

## OTP separation

- Collection OTP proves only that the sample was handed over by the patient.
- Existing booking completion OTP must not be issued or accepted at collection time.
- Lab receipt is a separate authenticated staff confirmation and does not require the patient to disclose another OTP.
- OTPs must be hashed, short-lived, attempt-limited, replay-protected, and audited.

## UI requirements

Patient: booking timeline, assigned collector identity/contact, map with live/stale state and ETA only when reliably calculated, collection OTP, sample handover status, lab receipt, processing, report release and PDF.

Collector: assigned jobs, directions, start route, arrived, collect sample/request OTP confirmation, return to lab, hand over sample, stop location sharing.

Lab desk: incoming bookings, assign collector, confirm sample receipt, start/complete testing, upload report, verify/release report.

## Release gates

- Enforce state transitions on the server, not only by hiding buttons in UI.
- Add authorization tests for patient/lab/collector cross-booking access.
- Add transition, OTP replay/expiry/lockout, duplicate request, stale GPS, cancellation and reassignment tests.
- Update website and Android clients together; keep old records backward-compatible.
- Run Prisma migration validation, backend tests, website typecheck/build/tests, Android unit/Robolectric/build tests, then staging smoke tests before deployment.
- Never deploy a partial lifecycle or enable location collection before the consent and access-control paths are complete.
