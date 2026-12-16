# Patient Website API Integration Notes

This document records routes reviewed against the AYUVDWAR secure-refresh implementation on branch `feat/secure-refresh-token-rotation`. It is an integration reference, not proof that a production API is deployed or reachable.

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

## Privacy, DPDP & account-rights routes

These paths were verified against `backend/src/modules/privacy/privacy.routes.ts` and their mounts in `backend/src/app.ts`.

| Purpose | Method | Path | Access |
|---|---|---|---|
| Read public legal documents | GET | `/api/v1/privacy/documents` | Public |
| Read legal documents in patient context | GET | `/api/v1/patient/privacy/documents` | Authenticated |
| Read consent dashboard | GET | `/api/v1/patient/privacy/consents` | Authenticated; patient self-access is the supported patient flow |
| Update one consent | POST | `/api/v1/patient/privacy/consents` | Authenticated |
| Read consent history | GET | `/api/v1/patient/privacy/consents/history` | PATIENT only |
| Read account retention summary | GET | `/api/v1/patient/privacy/retention-summary` | PATIENT only |
| Create account lifecycle request | POST | `/api/v1/patient/privacy/account-requests` | Authenticated |
| List account lifecycle requests | GET | `/api/v1/patient/privacy/account-requests` | Authenticated; patient self-access is the supported patient flow |
| Export patient data | GET | `/api/v1/patient/privacy/data-export` | Authenticated; service enforces ownership/authorization |
| Create data-rights request | POST | `/api/v1/patient/privacy/data-rights-requests` | Authenticated |
| List data-rights requests | GET | `/api/v1/patient/privacy/data-rights-requests` | PATIENT only |
| Submit privacy grievance | POST | `/api/v1/patient/privacy/grievances` | Authenticated |
| List patient grievances | GET | `/api/v1/patient/privacy/grievances` | PATIENT only |
| Admin privacy overview | GET | `/api/v1/admin/privacy/overview` | Authenticated; service enforces admin authorization |
| Review privacy grievance | POST | `/api/v1/admin/privacy/grievances/:grievanceId/review` | Authenticated; service enforces admin authorization |
| Review account lifecycle request | POST | `/api/v1/admin/privacy/account-requests/:requestId/review` | Authenticated; service enforces admin authorization |

Do not expose admin privacy routes in the patient website. Before wiring patient data-rights or consent controls, inspect the matching service schemas and test authorization, ownership, audit logging, and CSRF behavior end-to-end. This route inventory does not establish that any endpoint is deployed or production-ready.

## Verified payload constraints

- Registration accepts `mobile` (10-digit Indian mobile), `password` (8–128 characters, at least one letter and one number), and `fullName` (2–120 characters). Optional role may only be `PATIENT`. The schema is strict.
- Login accepts `mobile` and `password`.
- Marketplace booking creation requires `idempotencyKey` (6–128 chars), `partnerProfileId` UUID, `serviceCatalogId` UUID, and `availabilitySlotId` UUID. Optional fields: `patientAddress` (5–500 chars) and `clinicalNotes` (up to 1000 chars).
- Rescheduling requires `rescheduleIdempotencyKey`, `newAvailabilitySlotId` UUID, and a reason.
- Cancellation requires `cancellationReason`.
- A payment-reference submission requires an idempotency key, amount in paise, and a UTR/reference string. It is a ledger submission workflow, **not** confirmation of a payment gateway transaction.

## Web-session security requirements (secure-refresh implementation)

- Login and registration preserve the JSON `{ user, accessToken, expiresIn }` response for Android and also set browser cookies when the request is identified as a browser session.
- The short-lived access cookie is `nityaayu_session` (HttpOnly, Path=`/api/v1`, SameSite=Strict). The readable CSRF cookie is `nityaayu_csrf` (Path=`/`, SameSite=Strict). The rotating refresh credential is `nityaayu_refresh` (HttpOnly, Path=`/api/v1/auth`, SameSite=Strict). Staging/production cookies always include `Secure`.
- Browser refresh uses `POST /api/v1/auth/refresh`, sends the readable CSRF cookie value in `X-CSRF-Token`, includes same-origin credentials, and must pass Origin/Referer same-origin validation. Refresh rotates the HttpOnly refresh cookie; JavaScript must never read or persist that credential.
- Cookie-authenticated state-changing requests must follow the backend CSRF double-submit and same-origin checks. Do not weaken these checks or enable cross-origin credentialed cookies as a workaround.
- Android continues using the bearer-token contract; do not introduce browser-cookie dependencies into Android authentication.
- The separate `website/patient/portal.js` preview currently uses `credentials: "omit"`, stores only an in-memory access token, and has no refresh-cookie rotation flow. `website/patient/api-config.js` currently leaves the API URL empty. Keep this separate portal disabled; it is not compatible with the secure-refresh browser session until deliberately reworked and tested.
- Never store patient passwords, access tokens, clinical notes, addresses, or booking data in localStorage, sessionStorage, IndexedDB, or analytics.

## Integration gates (do not bypass)

1. Confirm the exact deployed API origin, HTTPS, CORS/origin policy, and cookie behavior before enabling browser authentication.
2. Verify the auth and CSRF middleware end-to-end in a staging environment using a test account.
3. Verify that catalog results contain only approved/publicly listed partners and services before rendering them.
4. Test patient ownership checks, rate limits, logout/revocation, validation errors, and failure states.
5. Do not enable payment collection until an official AYUVDWAR business payment account and verified server-side payment flow are approved and configured.
6. Do not expose partner/admin routes in the patient website.
7. Until these gates pass, keep the current website informational and label booking/login as not yet enabled.

## Source files inspected

- `backend/src/app.ts`
- `backend/src/modules/auth/auth.routes.ts`
- `backend/src/modules/auth/auth.schemas.ts`
- `backend/src/modules/patient/patient.routes.ts`
- `backend/src/modules/marketplace/marketplace.routes.ts`
- `backend/src/modules/marketplace/marketplace.schemas.ts`
- `backend/src/modules/privacy/privacy.routes.ts`
- `backend/src/common/utils/cookie-session.util.ts`
