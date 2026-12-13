# AYUVDWAR Post-Consultation Prescription Review & Approval

Status: implementation specification; not a live clinical feature.

## Product goal

After an audio/video or in-clinic consultation, prepare a structured draft from the clinician's spoken and written instructions. The draft must remain private to the authorized clinician until reviewed and explicitly confirmed. The patient receives the final prescription and next-step checklist only after confirmation.

## Consultation completion workflow

1. Mark the consultation as ended; create a draft tied to the consultation, patient, assigned clinician, and source encounter.
2. Collect the clinician's dictated/written content only where recording/transcription consent and the configured retention policy permit it.
3. Parse into separate sections:
   - investigations / diagnostic tests;
   - medicines;
   - injectables and administration instructions;
   - follow-up / hospital or clinic visit;
   - care advice and clinician notes.
4. Preserve the original audio/transcript as source evidence when consented. Show the transcript alongside extracted fields so the clinician can compare them.
5. Flag uncertain or unmatched terms. Never silently guess a test, medicine, strength, dose, route, frequency, duration, or appointment date/time.
6. Clinician can edit each section by typing or dictating a correction. Dictated edits are suggestions until displayed and explicitly accepted by the clinician.
7. Show a final review diff/checklist and require explicit clinician confirmation.
8. Only after successful server-side authorization and confirmation, mark the prescription as issued and notify the patient.
9. If the clinician later changes an issued prescription, create a new immutable version, record the author/time/reason, notify the patient, and clearly mark the newest version.

## Structured prescription fields

### Investigations
- canonical test/catalogue identifier where an exact match exists;
- display name and any clinician-entered clarification;
- priority/timing only when explicitly specified;
- booking status kept separate from prescription status.

### Medicines
- medicine identifier/name, brand/generic as specified;
- strength, dosage form, dose, route, frequency/timing, duration, quantity and instructions;
- every clinically material field must be reviewed; do not infer missing dose or duration.

### Injectables
- medicine, strength, dose, route, frequency and duration when explicitly prescribed;
- administration setting / qualified professional instruction;
- special handling or monitoring only when explicitly provided by clinician;
- do not convert a vague mention of an injection into a bookable administration order.

### Follow-up
- required / recommended / not specified;
- hospital/clinic and address only when provided or selected by clinician;
- date, time, reason and urgency only when explicitly confirmed;
- if the clinician says “come back” without a date, ask clinician to complete the follow-up details rather than inventing them.

### Advice
- written instructions;
- optional clinician-recorded voice note, with separate consent and access controls;
- optional text-to-speech rendition of the clinician-approved written instructions. Clearly label synthetic speech; never represent it as the clinician's own recording.

## State machine

- DRAFT: generated or entered; clinician-only; no patient-facing actionable orders.
- NEEDS_CLINICIAN_REVIEW: one or more fields are uncertain, incomplete, or unmatched.
- CONFIRMED / ISSUED: explicitly confirmed by the authorized clinician; patient notification may be sent.
- AMENDED: a new clinician-confirmed version supersedes the prior issued version; prior version remains in audit history.
- VOIDED: clinician cancels the prescription with a recorded reason; notify patient and downstream services.

No lab booking, pharmacy order, injectable service booking, or patient-facing “approved” label may be created from DRAFT or NEEDS_CLINICIAN_REVIEW.

## Patient experience after confirmation

Send an in-app notification (and other channels only if configured/consented) that a clinician-confirmed prescription is ready. The patient view should provide:
- confirmed investigations and a separate action to choose/book available tests;
- confirmed medicines and their complete clinician-entered directions;
- injectable instructions and qualified-provider availability where applicable;
- follow-up requirement, confirmed hospital/clinic, and date/time when provided;
- clinician advice, downloadable prescription, and consented clinician audio;
- a clear “updated prescription” notice when a newer version exists.

Patient selection of which prescribed tests to book must not alter the clinician's prescription. Show unbooked prescribed tests as “not booked yet”; do not imply that all tests have been completed.

## Authorization, privacy, and audit

- Server-side role and encounter ownership checks are authoritative; hiding a button is not authorization.
- Only the assigned clinician or explicitly authorized covering clinician may confirm/amend.
- Patient access is limited to their own encounter and issued versions.
- Clinic staff may perform permitted administrative tasks but cannot make clinical edits or confirm on behalf of a clinician unless a separately approved role policy explicitly allows it.
- Enforce consent before recording/transcribing; define retention, deletion, and access policy before enabling audio capture.
- Encrypt stored audio and sensitive clinical data; use private storage and short-lived authorized downloads.
- Audit draft creation, each edit, confirmation, amendment, void, notification delivery outcome, and downstream order creation.
- Keep immutable version history and provenance: actor, timestamp, source, and changed fields.
- Do not put sensitive prescription contents in push-notification text; link to authenticated patient view.

## Clinical safety rules

- AI output is a draft, never a diagnosis or prescription.
- Exact catalogue match is required before creating an actionable lab/pharmacy order. Ambiguous terms require clinician resolution.
- Medicine checks must treat name, strength, dose, form, route, frequency, and duration as independent fields.
- High-risk medicines and injectables need explicit clinician confirmation of all required fields and appropriate administration safeguards.
- Do not assume an unmentioned field is “normal”, “none”, or a default.
- Worsening/emergency symptoms are not handled by this workflow; route them to the existing emergency/urgent-care process.
- Clinical terminology, workflows, and patient-facing instructions require qualified clinician review before release.

## Acceptance criteria

1. Consultation completion creates a draft, not an issued prescription.
2. The clinician sees investigations, medicines, injectables, follow-up, and advice in separate editable sections.
3. Clinician can correct by typing or dictation; every dictated correction is previewed before applying.
4. Ambiguous/unmatched clinical terms block confirmation until resolved or explicitly removed by clinician.
5. No patient notification or downstream order is generated before server-side clinician confirmation.
6. Confirmation produces an authenticated patient notification and a patient-readable final prescription.
7. Amendments create a new version, preserve the previous version, and notify the patient.
8. Patient can book only the tests they choose from the clinician-confirmed list; prescription content itself remains unchanged.
9. Unauthorized users cannot read, edit, confirm, amend, or download another patient's prescription/audio.
10. Tests cover role boundaries, draft/confirm/amend/void transitions, ambiguous terms, duplicate notifications, version history, and downstream order gating.
11. Backend, website, and Android UI/API contracts are verified before any staging rollout.
12. No production database migration or deployment occurs as part of initial implementation.

## Implementation sequence

1. Inspect current appointment/teleconsultation and notification models and confirm whether a clinician consultation lifecycle exists.
2. Add backend encounter-linked prescription draft/version model and role-checked APIs with migration tests.
3. Add deterministic parsing/catalogue validation boundary; keep external speech/AI provider integration disabled until privacy and vendor review.
4. Add clinician review/edit/confirm experience to the existing clinician portal/app.
5. Add patient issued-prescription view and notification handling.
6. Add lab/pharmacy downstream adapters behind confirmed-only gates.
7. Add end-to-end tests and perform isolated staging migration rehearsal before deployment.

This specification intentionally does not claim that voice transcription, doctor approval, push notifications, or prescription ordering are implemented.


## Consent grant snapshot safeguard

Each new consultation stores the exact `grantedAt` timestamp of the clinical-consultation consent active when it starts. Prescription confirmation requires that the current consent still has that same grant timestamp, in addition to remaining granted and unrevoked. Revoking and later re-granting consent therefore does not revive an older encounter or its draft. The additive migration leaves existing encounters without a snapshot; those encounters cannot be newly issued and require a fresh consent-backed consultation. No database migration is applied automatically by this PR.

## Verified implementation boundary (PR #170)

The following subset is implemented on the feature branch and covered by automated backend/website checks:

- Consent-gated doctor patient lookup and active encounter recovery endpoints.
- Encounter-linked draft creation, retry-safe draft save, doctor edit and explicit server-side confirmation.
- Confirmation re-checks encounter ownership/status and active consultation consent, including a valid grant timestamp.
- Issued prescription versions remain visible to the patient while a later amendment is still a draft; confirming the amendment supersedes the prior version.
- Patient-facing issued prescription history and in-app notification records.
- API role-guard tests cover unauthenticated access and patient attempts to call doctor-only lookup/worklist endpoints.

The following are **not implemented or not enabled** and must not be represented as available clinical functionality:

- Real-time audio/video call transport, call recording, audio storage, or recording consent UX.
- Full consultation speech transcription, AI-generated clinical summary, or automatic extraction of tests/medicines/injectables/follow-up.
- Full-field voice correction; browser speech input is limited to the advice field.
- External push delivery worker/provider. An outbox record is not proof that a push notification reached a device.
- Server-generated digitally signed prescription PDF; the current patient print/save option uses browser printing.
- Lab/pharmacy/injectable booking integrations from the issued prescription.
- Native Android prescription workflow UI.

Audio/video visit mode values currently identify the consultation type only; they do not establish a live call. Do not enable recording or transcription until the product has explicit consent capture, vendor/privacy review, retention and deletion rules, secure private storage, and auditable access. Do not add a video provider until its account, credentials, data-processing terms, and deployment configuration are deliberately selected.

The latest verified feature-branch commit before this documentation update passed Backend build/tests, Website typecheck/build, and Android unit tests/debug APK build. These checks do not constitute a staging deployment or clinical validation.
