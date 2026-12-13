# AYUVDWAR Smart Medical Memory

## Goal
Help a patient and a clinician quickly understand the patient's own longitudinal medical record without opening every PDF. This feature is patient-scoped, consent-gated, source-cited, and must not diagnose or recommend medication changes.

## Existing foundation
- Medical documents are already stored as private Google Drive files and indexed in the MedicalDocument table.
- Documents carry patientUserId, patientId, category, doctorName, hospitalOrLabName, reportDate, notes, sourceType, status, and a checksum.
- Patient routes already enforce PATIENT role and patient ownership; document access is audited.
- Care Record Processing consent is already required for document upload/share. The feature must check current consent before any AI/OCR processing and must honor revocation.
- Existing document download remains the source-of-truth for original evidence.

## Patient experience
1. **Medical Timeline**: chronological list of prescriptions, lab reports, imaging, discharge summaries, and vaccinations. Each item shows date, doctor/facility, type, and an explicit open-original action.
2. **Medicine Memory**: extracted medicine mentions are shown as *mentioned in this document*, not as current medication. Every item carries document/date/source, extraction confidence, and review state. Current medication status can only be set by patient confirmation or clinician review; old prescriptions never imply current use.
3. **Ask My Health Records**: answer only from the signed-in patient's active documents and explicitly confirmed medicine entries. Every factual statement links to the supporting document/date. If evidence is missing, unreadable, contradictory, or outside available records, say so clearly.
4. **Doctor Summary**: create a concise, source-linked summary for the patient to review and explicitly share. Sharing must reuse existing provider verification, consent, expiry, revocation, and access-audit controls.

## Safety and privacy invariants
- Never access another patient's documents or mix family members' records.
- Never send a file to an external AI/OCR processor without explicit, versioned, purpose-specific patient consent and a disclosed processor/retention policy.
- Never include raw document bytes, names, mobile numbers, addresses, or direct identifiers in application logs or model prompts unless strictly required and approved.
- Never infer that a medicine is currently being taken from a historical prescription.
- Never create or change prescriptions, dosage, treatment, diagnosis, or emergency decisions.
- Preserve original documents unchanged; extracted text and summaries are derived data and must be traceable to a source document and processing version.
- Support correction, reprocessing, and deletion/retention handling without silently changing the source PDF.
- Finance Admin must remain blocked from clinical records and derived clinical data.
- All sensitive reads, exports, shares, corrections, and consent changes must be auditable.

## Delivery phases
### Phase 0 — Architecture and safety baseline
- Reuse existing medical-record routes, patient ownership checks, consent model, Google Drive storage, and audit trail.
- Confirm available OCR/LLM provider configuration, data residency, retention, pricing, and contractual privacy terms. No provider is assumed to be configured.
- Define a strict structured extraction schema and source citation format.

### Phase 1 — Timeline (no AI dependency)
- Add a patient-only timeline view backed by the existing active MedicalDocument metadata.
- Provide category/date filters and links to the existing secure document detail/download flow.
- Add bilingual Hindi/English copy and loading/empty/error states.
- Keep all medical-record API responses private and uncacheable.

### Phase 2 — Reviewed medicine memory
- Add a derived extraction record per source document, with processing status, extractor/version, structured medicine mentions, confidence, and source spans where available.
- Keep extracted medicine mentions in a historical state until the patient or clinician confirms current/previous/uncertain status.
- Add correction/review history and tests for cross-patient isolation, consent revocation, duplicate processing, and unreadable documents.
- Do not enable external OCR/AI until Phase 0 privacy and provider checks pass.

### Phase 3 — Ask My Health Records and doctor summary
- Retrieve only the authenticated patient's eligible, consented records.
- Use retrieval-grounded answers with mandatory citations to document IDs, dates, and page/section where available.
- Return an explicit "not found in your records" response instead of guessing.
- Add patient preview and explicit consent before sharing a doctor summary through existing share controls.

## Initial acceptance criteria
- A patient with three prescriptions from different dates sees all three in chronological order.
- Asking what was prescribed previously returns historical mentions with doctor/date/source, and clearly says that this does not confirm current use.
- A patient cannot see another patient's timeline, extracted text, medicine memory, or answers.
- Revoked consent prevents future AI/OCR processing and sharing; existing access rules continue to apply.
- Unreadable or ambiguous medicine names are flagged for manual review, never auto-corrected into a guessed drug.
- No AI/OCR provider call occurs unless the approved provider configuration and consent are both present.
- Existing upload, download, lab-report, share, revoke, and audit tests continue to pass.
