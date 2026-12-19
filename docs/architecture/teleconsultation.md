# AYUVDWAR Teleconsultation Architecture

Status: design specification only. This document does not claim the feature is implemented or deployed.

## Integration decisions

- Reuse the existing `User`, `Patient`, and `PartnerProfile` records and existing role-based authentication. A doctor is an approved `PartnerProfile` with category `DOCTOR`; do not create a second doctor identity.
- Reuse the existing marketplace commission, settlement, payout, refund, medical-record storage, and persistent in-app notification infrastructure where its semantics fit. Do not create a parallel general-purpose wallet or label a database hold as legal escrow.
- Add an isolated `teleconsult` backend module and additive Prisma migration. Do not modify existing authentication/session behavior.
- Use the existing LiveKit Cloud project after verifying credentials, project region, usage limits, and real mobile network quality. No LiveKit SDK integration was found in the inspected backend package or current branch source searches; verify Android/web dependency manifests before implementation.
- No SMS OTP or WhatsApp API. App and website notifications use the existing inbox plus authenticated realtime delivery, FCM, and Web Push when configured.

## Roles and doctor eligibility

A live-call doctor must:
1. authenticate as `DOCTOR`;
2. have a `PartnerProfile` whose `partnerCategory = DOCTOR`;
3. have `verificationStatus = VERIFIED_APPROVED` and `isPubliclyListed = true`;
4. have verified council/registration evidence reviewed by an authorized clinical admin;
5. have active consultation fees and accept teleconsultation.

The existing encrypted `PartnerProfile.registrationNumberEncrypted`, masked number, authority, qualification, and verification fields should be reused. Add explicit doctor council/registration metadata only if the current credential model cannot represent the council and verification evidence. Never expose encrypted registration data to public APIs.

## Availability model

Persist doctor preference separately from effective state:
- `acceptingLiveCalls Boolean`
- `lastSeenAt DateTime?`
- `activeConsultationId String?`
- `videoFeePaise Int`, `audioFeePaise Int`
- effective state is derived: OFFLINE if preference false or heartbeat stale; BUSY if active consultation exists; otherwise ONLINE.

The backend owns the state. Use a database transaction/conditional update to reserve a doctor so two patients cannot reserve the same doctor. On end/timeout, clear active consultation and restore ONLINE only if the doctor still opted in and heartbeat is fresh.

## Minimal additive data model

Proposed Prisma models (relations and naming must be reconciled with the current schema before migration):

```prisma
enum TeleconsultCallType { VIDEO AUDIO }
enum TeleconsultStatus {
  PAYMENT_PENDING PAYMENT_CONFIRMED RINGING ACCEPTED CONNECTING IN_CALL
  RECONNECTING COMPLETED DOCTOR_NO_ANSWER DECLINED PATIENT_CANCELLED CALL_FAILED
  REFUND_PENDING REFUNDED
}
enum TeleconsultPaymentStatus {
  PENDING_VERIFICATION VERIFIED AUTHORIZED CAPTURED FAILED REFUND_PENDING REFUNDED
}

model TeleconsultDoctorSettings {
  id                   String   @id @default(uuid())
  partnerProfileId     String   @unique
  videoFeePaise        Int
  audioFeePaise        Int
  acceptingLiveCalls   Boolean  @default(false)
  lastSeenAt           DateTime?
  activeConsultationId String?  @unique
  createdAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt
}

model Teleconsultation {
  id                  String   @id @default(uuid())
  patientUserId       String
  doctorUserId        String
  doctorProfileId     String
  callType            TeleconsultCallType
  status              TeleconsultStatus
  feePaise            Int
  commissionBps       Int
  doctorEarningPaise  Int
  paymentStatus       TeleconsultPaymentStatus
  paymentReference    String?
  livekitRoomName     String?  @unique
  ringExpiresAt       DateTime?
  acceptedAt          DateTime?
  connectedAt         DateTime?
  endedAt             DateTime?
  durationSeconds     Int      @default(0)
  endReason           String?
  idempotencyKey      String   @unique
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  @@index([patientUserId, createdAt])
  @@index([doctorUserId, status])
  @@index([status, ringExpiresAt])
}

model TeleconsultPrescription {
  id                 String   @id @default(uuid())
  consultationId     String   @unique
  patientUserId      String
  doctorUserId       String
  registrationNumberMasked String
  diagnosis          String?
  clinicalNotes      String?
  pdfDocumentId      String?
  status             String   @default("DRAFT")
  issuedAt           DateTime?
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt
}

model TeleconsultPrescriptionItem {
  id                String   @id @default(uuid())
  prescriptionId    String
  itemType          String
  catalogueItemId   String?
  name              String
  strength          String?
  dose              String?
  route             String?
  frequency         String?
  duration          String?
  instructions      String?
}

model TeleconsultFollowup {
  id                String   @id @default(uuid())
  consultationId    String   @unique
  startsAt          DateTime
  expiresAt         DateTime
  status            String   @default("ACTIVE")
  createdAt         DateTime @default(now())
}

model TeleconsultMessage {
  id                String   @id @default(uuid())
  followupId        String
  senderUserId      String
  body              String
  attachmentId      String?
  readAt            DateTime?
  createdAt         DateTime @default(now())
  @@index([followupId, createdAt])
}

model TeleconsultEvent {
  id                String   @id @default(uuid())
  consultationId    String
  eventType         String
  actorUserId       String?
  dedupeKey         String   @unique
  metadataJson      String?
  createdAt         DateTime @default(now())
  @@index([consultationId, createdAt])
}
```

Use existing partner payout/settlement/refund ledgers rather than the sample schema above to create a new wallet. Add a consultation-specific settlement source/reference if required. Money is integer paise; commission is integer basis points and is snapshotted on each consultation. Never mutate settled ledger entries.

## REST API contract

Public discovery:
- `GET /api/v1/teleconsult/doctors?specialty=&symptom=&language=&callType=&onlineOnly=`
- `GET /api/v1/teleconsult/doctors/:doctorId`
- `GET /api/v1/teleconsult/doctors/:doctorId/availability`

Doctor:
- `GET /api/v1/teleconsult/doctors/me/settings`
- `PUT /api/v1/teleconsult/doctors/me/availability` body: `{ "acceptingLiveCalls": true }`
- `PUT /api/v1/teleconsult/doctors/me/fees` body: `{ "videoFeePaise": 30000, "audioFeePaise": 15000 }`
- `GET /api/v1/teleconsult/doctors/me/earnings`
- `GET /api/v1/teleconsult/doctors/me/payouts`
- `POST /api/v1/teleconsult/doctors/me/payouts`

Patient/call:
- `POST /api/v1/teleconsult/consultations` body: doctorId, callType, idempotencyKey, consentVersion
- `GET /api/v1/teleconsult/consultations/:id`
- `POST /api/v1/teleconsult/consultations/:id/payment-reference`
- `POST /api/v1/teleconsult/consultations/:id/cancel`
- `POST /api/v1/teleconsult/consultations/:id/join-token`
- `POST /api/v1/teleconsult/consultations/:id/reconnect`
- `POST /api/v1/teleconsult/consultations/:id/end`
- `POST /api/v1/teleconsult/consultations/:id/attachments`

Doctor call actions:
- `POST /api/v1/teleconsult/consultations/:id/accept`
- `POST /api/v1/teleconsult/consultations/:id/decline`
- `POST /api/v1/teleconsult/consultations/:id/complete`

Prescription/follow-up:
- `POST /api/v1/teleconsult/consultations/:id/prescription/draft`
- `PUT /api/v1/teleconsult/prescriptions/:id`
- `POST /api/v1/teleconsult/prescriptions/:id/issue`
- `GET /api/v1/teleconsult/prescriptions/:id`
- `POST /api/v1/teleconsult/prescriptions/:id/lab-cart`
- `POST /api/v1/teleconsult/prescriptions/:id/pharmacy-request`
- `GET /api/v1/teleconsult/consultations/:id/messages`
- `POST /api/v1/teleconsult/consultations/:id/messages`

Provider/admin:
- `POST /api/v1/webhooks/livekit`
- `POST /api/v1/admin/teleconsult/payments/:id/verify`
- `POST /api/v1/admin/teleconsult/payments/:id/refund`

All routes require existing bearer/session authentication and role checks. Patient and doctor ownership must be checked for every consultation. LiveKit tokens are minted server-side only after payment and ownership checks, with room/participant grants restricted to the single consultation.

## Realtime events

Authenticated user-scoped events:
- `doctor.presence.updated`
- `consultation.incoming` (doctor)
- `consultation.ringing` (patient)
- `consultation.accepted`, `consultation.declined`
- `consultation.timeout`
- `consultation.room_ready`
- `consultation.participant_joined`
- `consultation.reconnecting`, `consultation.network_quality`
- `consultation.completed`
- `consultation.refund.updated`
- `prescription.issued`
- `followup.message`

Persist important events to the existing in-app inbox; realtime, FCM and Web Push are delivery channels, not the source of truth. Push payloads must not contain symptoms, diagnoses, report content, or other clinical data. No SMS/WhatsApp.

## Call/payment state machine

1. Create consultation with idempotency key and server-calculated fee.
2. Verify/authorize payment using the actual provider flow.
3. In one DB transaction, conditionally reserve the doctor and set RINGING with a 120-second expiry.
4. Notify doctor via realtime + push; patient sees RINGING.
5. Doctor accepts; create room and issue scoped short-lived tokens.
6. LiveKit webhook events record participant joins/leaves and reconnects idempotently.
7. If no answer by expiry, atomically transition to DOCTOR_NO_ANSWER, release doctor reservation and create refund action.
8. On completion, record doctor confirmation and server-observed call events; calculate settlement using snapshotted fee/commission.
9. Refund/payout status changes only after provider/admin reconciliation.

A DB status called ESCROW is not legal escrow. Initially use the existing manual UPI reference + admin verification/refund process. Do not promise automatic source refunds or a stored-value wallet until a regulated payment provider and legally approved settlement arrangement support it. A short call duration alone must not determine clinical completion.

## UX requirements

Patient discovery:
- Search, symptom cards (fever/cold, child care, women's health, sugar/BP, skin/hair), specialty/language filters.
- Doctor card shows approved verification badge, masked registration number, fees and ONLINE/BUSY/OFFLINE.
- Live call button only when effective status is ONLINE; schedule request remains available when OFFLINE.
- Emergency symptom warning (e.g. severe chest pain/breathing difficulty) routes to 108/112/nearest hospital guidance before checkout and never delays emergency care.

Live call:
- Large camera, mic, end-call, share-report and audio-only controls.
- Connecting/weak network/reconnecting/connected states; degrade video before audio.
- Medical files remain in private storage and are shared with expiring, permission-checked links, not public room metadata.

Doctor:
- Large ONLINE preference toggle; BUSY is server-derived; OFFLINE when preference off/stale.
- Incoming call accept/decline; video/audio fee settings; verified registration status; bookings, earnings and payout request.
- Voice dictation creates an editable draft only. Doctor reviews and explicitly issues the prescription.

After consultation:
- Doctor-configured 3–7 day follow-up window.
- Prescription PDF stored in existing medical record system.
- Patient explicitly confirms lab-cart or pharmacy request. Reuse existing catalog/order flows; never auto-order tests or medicines.

## Delivery plan and release gates

1. Audit existing partner verification/credential fields, payment ledger, notification inbox, storage permissions, and Android/website manifests.
2. Add additive Prisma models/migration and backend module with unit tests; preserve current auth and roles.
3. Implement doctor eligibility, availability heartbeat and atomic reservation.
4. Implement LiveKit rooms, webhook verification, scoped tokens, 120-second timeout and audio fallback.
5. Add web and Android discovery/call/dashboard screens using shared API contracts.
6. Reuse existing UPI verification, refund and payout ledgers; no false escrow claims.
7. Add doctor-reviewed prescriptions, follow-up chat and existing lab/pharmacy handoffs.
8. Run CI and real-device tests: concurrent call attempts, no-answer timeout, network loss, background notifications, unauthorized room tokens, refund reconciliation, prescription access, Android/web parity.

Do not deploy until CI, security review, migration review, and end-to-end staging tests pass.
