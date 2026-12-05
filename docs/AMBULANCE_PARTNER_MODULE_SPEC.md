# NityaAyu Ambulance Partner Module — Implementation Specification

Status: Approved for development planning; NOT live or dispatch-ready.

## Product goal
Allow verified private ambulance operators to register vehicles, publish availability, receive patient requests, and share live GPS only during an accepted active booking. Keep public emergency services (108/112) clearly separate from private paid bookings.

## Roles
- Patient: search by pickup area and ambulance capability, request a booking, view accepted booking status and live location, call the operator/driver where permitted, cancel under a clear policy.
- Ambulance partner owner: apply/register, add vehicles and documents, manage drivers, set service area and availability, accept/reject requests, update trip status.
- Driver: sign in to a restricted driver experience, see only assigned trips, explicitly start/stop location sharing, update arrival and trip status.
- Admin: review partner/vehicle/driver documents, approve/suspend listings, monitor active trips and complaints, audit status changes. Finance role must not access clinical details.

## Partner and vehicle onboarding
Collect only necessary fields:
- Operator legal/display name, verified mobile, service address, service area/pincodes and radius.
- Vehicle registration number, ambulance class (BLS, ALS, ICU/ventilator, patient transport), make/model, capacity and available equipment.
- Registration certificate, insurance, fitness certificate, permit/authorization applicable to the vehicle and local rules, pollution certificate where applicable.
- Driver identity/contact and valid driving licence; staff credentials where relevant.
- Document expiry dates and admin review status.

No partner or vehicle is publicly bookable until admin approval. Expired/failed/suspended documents automatically block availability pending review. Never display private document images publicly.

## Booking lifecycle
REQUESTED -> PARTNER_ACCEPTED -> DRIVER_ASSIGNED -> EN_ROUTE_TO_PICKUP -> ARRIVED_AT_PICKUP -> PATIENT_ONBOARD -> EN_ROUTE_TO_DESTINATION -> COMPLETED.
Terminal alternatives: REJECTED, CANCELLED_BY_PATIENT, CANCELLED_BY_PARTNER, EXPIRED, ADMIN_CANCELLED, EMERGENCY_ESCALATED.
Every transition must be server-authorized, timestamped, actor-attributed and audit logged. Prevent duplicate active assignments and use idempotency keys for booking creation/status commands.

## Live location and privacy
- Ask explicit OS location permission from the driver; explain purpose in Hindi/English.
- Share precise location only for an accepted active trip, not continuously when off duty.
- Use authenticated, short-lived access scoped to the assigned booking; patients can see only their own active booking.
- Store timestamp, accuracy, latitude/longitude and trip association; reject stale/impossible jumps and show "location not updating" instead of a false live marker.
- Stop sharing on completion/cancellation/unassignment; retain only minimum audit data under a documented retention policy.
- Do not expose driver personal number or exact location to unrelated users.
- GPS/network/permission failure must fall back to status + call option; never imply tracking is live when it is not.

## Patient experience
- Show ambulance type/capability, verified badge, service area, estimated fare or clearly labelled "fare to be confirmed", ETA with last-updated time, and cancellation terms.
- Confirm pickup and destination before dispatch; allow landmark and callback number.
- Show clear status timeline and live map only after acceptance and first valid GPS update.
- Prominently state that NityaAyu private ambulance booking is not a substitute for 108/112. Emergency call actions must remain available.
- No guaranteed arrival-time or medical-outcome claims.

## Pricing and payments
- Start with transparent partner-entered/admin-approved fare rules (base fare, distance, waiting, night/extra equipment charges); show full estimate and possible variation before confirmation.
- Do not activate personal Razorpay or collect live payments until a registered NityaAyu business gateway and explicit approval exist.
- No wallet/escrow representation. Any commission and settlement policy must be separately approved and disclosed.

## Admin controls and safety
- Approval queue for operator, each vehicle, each driver and each document.
- Suspend a vehicle/operator immediately; block new bookings while preserving active-trip support.
- Incident/complaint reporting, emergency escalation and immutable audit history.
- Role-based access, rate limiting, input validation, encryption in transit/at rest, secret management, backups and access logs.
- No public self-approval or direct-to-live listing.

## Delivery phases
1. Data model/API: partner category and ambulance vehicle/driver/document/availability/booking/trip/location records; additive migration; tests; authorization and audit controls.
2. Admin: verification queues, expiry alerts, suspend/restore and trip oversight.
3. Partner/driver experience: vehicle management, availability, trip acceptance and explicit GPS sharing.
4. Patient experience: search, fare disclosure, request, status timeline, map and emergency call options.
5. Pilot readiness: test GPS permission denied, app background/force-stop, weak network, stale location, battery saver, trip cancellation, document expiry, duplicate requests and unauthorized access.
6. Limited pilot only after legal/operational review, verified local ambulance partners, support contact, incident process and production infrastructure.

## Pilot recommendation
Begin with Todabhim and nearby service areas using a small set of manually verified private operators. Admin approval should remain mandatory. Do not advertise "live ambulance" until end-to-end GPS tracking, dispatch response, fallback handling and on-device testing pass.

## Release gates
This specification alone does not implement the feature. It is not live. Do not enable dispatch, GPS tracking, public listings, paid bookings or payments until implementation, tests, partner verification, local legal review and explicit launch approval are complete.

## Repository integration findings (2026-12-05)

The existing backend already has a partner marketplace foundation:
- PartnerProfile onboarding and admin verification.
- PartnerServiceCatalog, availability slots, patient booking, and marketplace audit flows.
- Partner roles are mapped to PartnerCategory through a fixed role-to-category map.

Important implementation gap:
- The current Prisma PartnerCategory enum does not include AMBULANCE.
- Existing marketplace partner-role/category mapping does not establish a dedicated ambulance operator or driver role.
- Existing generic service booking is not sufficient for emergency dispatch, vehicle assignment, trip state transitions, or scoped live GPS.

Therefore, do NOT register ambulance operators under an unrelated category (for example HOSPITAL_PARTNER or DELIVERY_PARTNER), and do NOT expose generic service catalog entries as live ambulances.

Required next engineering change:
1. Add a dedicated AMBULANCE_OPERATOR partner category and explicit role mapping only after reviewing the role enum, auth registration rules, admin invitation flow, and role tests.
2. Add additive Prisma models/migration for AmbulanceVehicle, AmbulanceDriverAssignment, AmbulanceDocument, AmbulanceTrip, and AmbulanceLocationUpdate. Preserve existing User.id database type (TEXT) for every User foreign key.
3. Keep vehicle/driver/document approval separate from general partner profile approval; a verified operator must not automatically make every vehicle dispatchable.
4. Add dedicated API schemas, services, routes and authorization tests. Do not reuse generic booking status transitions for dispatch.
5. Keep GPS endpoints restricted to the assigned driver and the patient who owns the active booking. Reject stale coordinates and stop sharing on terminal trip states.
6. Add admin verification, expiry and suspension controls before patient discovery is enabled.

Protected integration surfaces to review carefully before implementation:
- backend/prisma/schema.prisma
- backend/src/common/types/roles.enum.ts
- backend/src/modules/marketplace/marketplace.types.ts
- backend/src/modules/auth/*
- backend/src/modules/marketplace/marketplace.routes.ts
- backend/src/app.ts

No protected file or production configuration is changed by this specification update. No GPS, dispatch, public listing, SMS OTP, payment, or production service is activated.

## Authentication and provisioning security gate (2026-12-05)

A further source audit found a critical integration constraint that must be resolved before adding an ambulance role:

- The public `POST /api/v1/auth/register` schema currently accepts an optional `role` from the full `UserRole` enum.
- The registration service defaults to PATIENT and blocks the restricted admin roles, but it otherwise uses the caller-supplied non-admin role when creating the account.
- The authenticated `POST /api/v1/admin/users` provisioning route is restricted to SUPER_ADMIN and writes an audit record. This is the appropriate controlled path for privileged staff/operator account provisioning, subject to a dedicated onboarding workflow.
- The generic admin managed-user schema accepts any `UserRole`; adding a new role without tightening provisioning policy would make that role assignable through this broad endpoint.

**Required security changes before enabling ambulance accounts:**
1. Public self-registration must create PATIENT accounts only; reject any client-supplied non-PATIENT role (or ignore it safely and always assign PATIENT). Add regression tests proving a caller cannot self-register as ambulance operator, driver, provider or admin.
2. Define separate, explicit account lifecycle rules for ambulance owner and driver. Owner application must be reviewed and approved; driver accounts must be linked to one or more approved vehicles/operators and must not inherit owner permissions.
3. Restrict SUPER_ADMIN managed-user provisioning to an explicit allowlist of intended staff/admin roles. Do not use this generic endpoint as the public ambulance onboarding mechanism.
4. Add tests for unauthorized role assignment, inactive/suspended operator, unverified vehicle, driver-to-vehicle mismatch, cross-patient booking access, and GPS access after trip termination.
5. Preserve existing session/auth protections and add migrations additively. Do not weaken token validation, account status checks, or audit logging to make onboarding easier.

This is a code-audit finding, not a claim that an exploit has been exercised. No auth, role, schema, or production code was changed as part of this documentation-only review.
