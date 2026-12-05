# Patient Website API Integration Notes

This document records routes verified in the backend source on branch `feature/legal-policy-review-dec-2026`. It is an integration reference, not proof that a production API is deployed or reachable.

## Verified route map

All routes below are mounted by `backend/src/app.ts`.

| Purpose | Method | Path | Access |
|---|---|---|---|
| Register patient account | POST | `/api/v1/auth/register` | Public, rate-limited; registration schema restricts self-registration to PATIENT |
| Login | POST | `/api/v1/auth/login` | Public, rate-limited |
| Current session | GET | `/api/v1/auth/me` | Authenticated |
| Logout | POST | `/api/v1/auth/logout` | Authenticated |
| Read patient profile | GET | `/api/v1/patient/profile` | Authenticated PATIENT |
| Update patient profile | PATCH | `/api/v1/patient/profile` | Authenticated PATIENT |
| Read profile completion | GET | `/api/v1/patient/profile/completion` | Authenticated PATIENT |
| Read consents | GET | `/api/v1/patient/consents` | Authenticated PATIENT |
| Save consent | PUT | `/api/v1/patient/consents` | Authenticated PATIENT |
| Marketplace catalog | GET | `/api/v1/patient/marketplace/catalog` | **Authentication required**; query supports partnerCategory/category, city, pincode, deliveryMode |
| Marketplace consent | POST | `/api/v1/patient/marketplace/consent` | Authenticated PATIENT |
| Create marketplace booking | POST | `/api/v1/patient/marketplace/bookings` | Authenticated PATIENT |
| List marketplace bookings | GET | `/api/v1/patient/marketplace/bookings` | Authenticated PATIENT |
| Get marketplace booking | GET | `/api/v1/patient/marketplace/bookings/:bookingId` | Authenticated; service-level ownership check must be retained |
| Reschedule booking | POST | `/api/v1/patient/marketplace/bookings/:bookingId/reschedule` | Authenticated |
| Cancel booking | POST | `/api/v1/patient/marketplace/bookings/:bookingId/cancel` | Authenticated |
| Submit payment reference | POST | `/api/v1/patient/marketplace/bookings/:bookingId/payments` | PATIENT or finance/super admin; not a payment gateway |
| Confirm completion | POST | `/api/v1/patient/marketplace/bookings/:bookingId/confirm-completion` | Authenticated PATIENT |

Home-care patient routes are also present:
- `POST /api/v1/patient/home-care/bookings`
- `GET /api/v1/patient/home-care/bookings`
- `GET /api/v1/patient/home-care/bookings/:bookingId`
- `POST /api/v1/patient/home-care/bookings/:bookingId/cancel`

## Verified payload constraints

- Registration accepts `mobile` (10-digit Indian mobile), `password` (8–128 characters, at least one letter and one number), and `fullName` (2–120 characters). Optional role may only be `PATIENT`. The schema is strict.
- Login accepts `mobile` and `password`.
- Marketplace booking creation requires `idempotencyKey` (6–128 chars), `partnerProfileId` UUID, `serviceCatalogId` UUID, and `availabilitySlotId` UUID. Optional fields: `patientAddress` (5–500 chars) and `clinicalNotes` (up to 1000 chars).
- Rescheduling requires `rescheduleIdempotencyKey`, `newAvailabilitySlotId` UUID, and a reason.
- Cancellation requires `cancellationReason`.
- A payment-reference submission requires an idempotency key, amount in paise, and a UTR/reference string. It is a ledger submission workflow, **not** confirmation of a payment gateway transaction.

## Web-session security requirements

- Login and registration set an HttpOnly `nityaayu_session` cookie scoped to `/api/v1`, plus a readable `nityaayu_csrf` cookie.
- Cookie-authenticated state-changing requests must follow the backend's CSRF double-submit and same-origin checks. Send the CSRF cookie value in `X-CSRF-Token`; verify the current middleware behavior before implementing the client.
- Production/staging cookies enforce `Secure`; production website and API must use HTTPS.
- Never store patient passwords, access tokens, clinical notes, addresses, or booking data in localStorage or analytics.

## Integration gates (do not bypass)

1. Confirm the exact deployed API origin, HTTPS, CORS/origin policy, and cookie behavior before enabling browser authentication.
2. Verify the auth and CSRF middleware end-to-end in a staging environment using a test account.
3. Verify that catalog results contain only approved/publicly listed partners and services before rendering them.
4. Test patient ownership checks, rate limits, logout/revocation, validation errors, and failure states.
5. Do not enable payment collection until the official NityaAyu business payment account and verified server-side payment flow are approved and configured.
6. Do not expose partner/admin routes in the patient website.
7. Until these gates pass, keep the current website informational and label booking/login as not yet enabled.

## Source files inspected

- `backend/src/app.ts`
- `backend/src/modules/auth/auth.routes.ts`
- `backend/src/modules/auth/auth.schemas.ts`
- `backend/src/modules/patient/patient.routes.ts`
- `backend/src/modules/marketplace/marketplace.routes.ts`
- `backend/src/modules/marketplace/marketplace.schemas.ts`
- `backend/src/common/utils/cookie-session.util.ts`
