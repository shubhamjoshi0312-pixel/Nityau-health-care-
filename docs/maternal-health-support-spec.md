# AYUVDWAR Maternal & Women's Health Support — Product and Safety Specification

Status: staged implementation in progress; not a clinical protocol or a claim of full implementation.
Target: Hindi-first patient experience on web and Android, with English toggle.
Development branch: feature/maternal-health-support.

## Product goal
Help a pregnant or recently delivered woman understand the next safe step, keep her care dates and reports organised, and reach qualified care early. This feature must support—not replace—an obstetrician, ANM, ASHA, nurse, or emergency service.

## Patient journeys

### 1. Pregnancy profile and date calculator
- Capture LMP (first day of last menstrual period), whether the date is certain, cycle regularity if known, and source of dating.
- Calculate estimated gestational age in weeks + days and an estimated due date (EDD) from LMP only when appropriate.
- Clearly label the LMP-derived EDD as an estimate. A patient-entered date they report was given by a clinician must be stored and displayed as **patient-reported clinician advice**, never as verified. Only an authenticated, authorised clinician/staff workflow may mark an EDD as verified, recording verifier identity, role, verification timestamp, source/document, and audit event. Keep the LMP-derived estimate and original LMP unchanged.
- Support multiple pregnancy, prior pregnancy, known high-risk factors, and emergency contact as optional, consented fields.
- Record actual delivery date, place/type of delivery, and postpartum start date; preserve the pregnancy timeline as history.
- If LMP is unknown/uncertain, cycles irregular, or ultrasound dating differs, show "doctor confirmation needed"; never present a false exact due date. Patient-entered source text or an uploaded document alone must not set clinician-verification status.

### 2. Symptom question flow ("Mujhe kya ho raha hai?")
- Accept typed Hindi/English questions and structured symptom choices; voice input can be a later enhancement.
- Ask only relevant triage questions: pregnancy/postpartum stage, symptom onset, severity, bleeding/fluid leakage, fever, fainting/seizure, breathing difficulty, severe headache/vision changes, severe abdominal pain, and fetal movement concerns when applicable.
- Deterministic safety rules must run before any generative explanation. Emergency red flags show an immediate emergency instruction and nearby care/112/108 contact options where verified; never delay with a long chatbot interview.
- Other concerning symptoms route to same-day clinician contact; low-risk educational responses still say to consult the treating clinician when symptoms persist or worsen.
- Responses must explain uncertainty, avoid diagnosis, avoid reassurance such as "nothing serious", and never recommend waiting at home when a red flag is present.
- Keep a visible "Talk to a doctor" action and a "Book/Request call" route only when an actual clinician workflow is available.

### 3. ANC, tests, and appointment calendar
- Generate a personalised due-date checklist from clinician-approved and current Indian national/state protocols, with source/version/effective date stored for each protocol.
- Include ANC registration/visits, BP, weight, haemoglobin/CBC as indicated, blood group/Rh, urine, glucose/diabetes screening, infection screening as recommended, ultrasound windows, and clinician-directed follow-up.
- Each item has due window, purpose in plain Hindi, status (upcoming/due/done/overdue/not applicable), result attachment, performed date, facility, and next action.
- Do not hard-code a universal schedule from an AI answer. Protocol content requires review/sign-off by a qualified obstetric clinician and periodic update.
- Reminders are configurable and respectful; do not expose pregnancy or test details on a lock-screen notification by default.

### 4. Medicines and vaccines
- Only record medicines/supplements prescribed or explicitly confirmed by a clinician. Store prescriber, dose/instructions as prescribed, start/end dates, and patient acknowledgement.
- Never tell a pregnant user to start, stop, substitute, or change dose of a medicine. For a medicine safety question, direct to the prescribing clinician/pharmacist; emergency symptoms go to emergency triage.
- Vaccine tracker records vaccine name, product/brand if known, dose number, date administered, source/record, next due date from approved schedule, and clinician verification. Do not infer Hepatitis B or any other catch-up schedule without product, prior doses, risk context, and clinician review.
- Pregnancy Td/Td-booster rules and other vaccine schedules must come from a versioned approved national protocol, not an LLM guess.

### 5. Postpartum mother and newborn
- Record actual delivery date and clinician-provided postpartum follow-up plan.
- Remind about maternal postnatal checks, wound/bleeding/infection concerns, mental wellbeing, breastfeeding support, and contraception counselling resources without coercion.
- Track newborn birth details, feeding support, weight/visits, and immunisation record/reminders only with guardian consent.
- Red flags (heavy bleeding, fainting, seizure, breathing difficulty, chest pain, fever with severe illness, severe headache/vision change, suicidal thoughts or thoughts of harming self/baby) route to urgent professional/emergency help.

### 6. Maternal safety and access
- Optional referral pathway to AYUVDWAR doctors, labs, home-care nurses, ambulance/emergency contacts, and hospitals, showing only verified and actually bookable services.
- Provide low-literacy Hindi cards, audio read-out with privacy-safe generic wording, large buttons, offline view of saved emergency instructions, and family/helper access only through explicit revocable consent.
- Provide private mode and neutral notification wording to protect sensitive pregnancy information.

## Clinical safety and governance
- This is health information support, not diagnosis, prescribing, or emergency dispatch.
- Red-flag triage must be rule-based, clinician-approved, tested, and take priority over generative AI.
- Any AI answer must be constrained to reviewed content, cite its protocol source/version internally, say when it cannot determine safety, and escalate to a clinician.
- No medicine dose calculators or autonomous treatment recommendations in the first release.
- Clinical content must be reviewed and signed off by a named qualified clinician before release; review date and protocol version must be auditable.
- Obtain separate, understandable consent for pregnancy records, document uploads, and sharing with a clinician/helper. Apply least-privilege access, encryption, audit logs, retention/deletion workflows, and no public sharing.
- Do not claim that the feature reduces maternal mortality; it may support timely care and follow-up, but outcomes require evaluation.

## Implementation status (staging branch only)
- Android patient portal entry point and Hindi/English pregnancy date screen are implemented.
- LMP-based gestational age/EDD is hidden unless the patient explicitly confirms the LMP date is certain; the estimate is labeled as an estimate.
- A clinician-advised due date is stored only as patient-reported text/date; there is no clinician verification workflow.
- Local Room persistence, patient-scoped queries, non-destructive v3-to-v4, v4-to-v5, and v5-to-v6 migrations, guest cleanup, and patient logout cleanup are implemented for pregnancy profiles, date-change history, and appointments.
- Pregnancy date changes now append a local audit snapshot with previous/new LMP and reported EDD, certainty/source, timestamp, and patient-entered reason; the write is transactional with the current profile. Unchanged saves do not create misleading audit events. The timeline displays the history.
- A patient-entered appointment/test tracker is implemented on Android: doctor visit, ultrasound, lab test, follow-up or free-text appointment; date/time, clinician, facility, note, planned/completed/cancelled status, and a separate consent prompt.
- Appointment reminders use a dedicated AlarmManager receiver, generic private lock-screen wording, and boot/time-change rescheduling. A single reminder is scheduled 2 hours before the entered appointment; exact-alarm restrictions fall back to an inexact idle alarm. Notification permission is required to display the reminder.
- Appointment records and alarms are local-device only. No clinician portal, website/server sync, clinician-approved ANC schedule generation, or cross-device reminder delivery is implemented.
- Saving requires explicit consent. Data remains in the local app database on this device; website/server sync, clinician verification, clinician-approved ANC checklist generation, symptom triage engine, vaccine tracking, and postpartum/newborn care workflows are not implemented yet.
- Android unit/Robolectric tests and staging-connected debug APK build passed on commit `44a981e82e756ab03092d80d82aa35877d9ee2bf` (152 tests; 0 failures, 0 errors, 0 skipped; PR CI run 49096135339). The installable staging-connected debug APK was uploaded as artifact `AYUVDWAR-staging-connected-debug-APK` (artifact ID 16668408231). A separate push-triggered run on the same commit showed one intermittent in-memory SQLite close failure in `PregnancySupportScreenTest.readOnlySessionCannotSeeSaveControl`; its retry is queued. The passing PR run is the current successful verification, while the push retry remains under observation.
- This branch/PR is not merged or deployed; no production database or patient records were changed.

## Suggested delivery phases
1. Foundation: patient profile, LMP/EDD calculations with uncertainty labels, pregnancy timeline, delivery date and postpartum state; unit tests for date boundaries/time zones. The first Android patient screen stores records on-device only with explicit consent; server/web sync and clinician verification remain unavailable until separately implemented and reviewed.
2. Care plan: versioned ANC checklist, appointments, reports, and reminders; clinician review gate.
3. Safe symptom triage: deterministic red-flag engine, escalation actions, Hindi/English content, and adversarial safety tests.
4. Medicines and immunisation: clinician-prescribed records, vaccine history and verified schedule engine.
5. Postpartum and newborn: follow-up plan, newborn record, immunisation and maternal mental-health escalation.
6. Integration: actual clinician booking/referral, privacy/accessibility testing, security review, staging end-to-end validation.

## Acceptance tests (minimum)
- LMP-based gestational age/EDD calculations cover leap years, month/year boundaries, future/invalid dates, uncertain LMP, irregular cycles, and clinician-confirmed ultrasound dating. The patient app must not show an exact LMP-derived gestational age/EDD unless the patient confirms the LMP date is certain; uncertain dates show clinician/ultrasound confirmation guidance.
- Changing a due date never erases original source/date; audit trail records who changed it and why.
- Red-flag symptoms always pre-empt AI content and show urgent action; no red-flag test may return reassurance or a "wait and see" result.
- No medicine is recommended or dose changed by the assistant; missing prescription or unknown medicine routes to clinician/pharmacist.
- ANC and vaccine reminders are generated only from an active, approved, versioned protocol.
- Patient data and uploaded reports are inaccessible to other patients and unauthorised partners/staff; all access is audited.
- Consent can be withdrawn; helper/clinician access is revoked accordingly.
- Hindi/English parity, screen-reader labels, large text, low-network behaviour, and Android/web parity are tested.
- No production schema migration, production deployment, or real-patient onboarding without explicit owner approval and clinical sign-off.
