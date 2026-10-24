# NityaAyu Healthcare — Phase 7: Backend Completion, RBAC & Secure Android Integration Plan

This plan defines the architecture and execution roadmap to connect the hardened NityaAyu Android application (Phase 6F) with a complete, role-gated clinical backend while preserving strict patient data isolation, consent enforcement, audit logging, and release safety.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Please review the following architectural findings and decisions before approving execution:

- **Unverified / Missing Backend Files Identified During Inspection**:
  - The workspace contains partial TypeScript modules and test suites in `/backend`, and legacy Dart snippets in `/mobile`, alongside the active Kotlin/Jetpack Compose Android application in `/app`.
  - **What Could Not Be Verified in `/backend`** (physically absent from disk):
    - `package.json`, `tsconfig.json`, and `node_modules` (dependencies are not installed, and the Node test runner cannot execute the existing `.test.ts` suites yet).
    - Express application entry point (`src/app.ts`, `src/server.ts`) and environment configuration (`src/config/env.ts`).
    - Prisma schema (`prisma/schema.prisma`) and database client module (`src/database/prisma.ts`).
    - Core middleware and utilities referenced by existing tests (`auth.middleware.ts`, `error-handler.middleware.ts`, `crypto.util.ts`, `response.util.ts`, `audit.service.ts`, `patient-id.util.ts`).
    - Service implementations referenced by controllers/tests (`home-care.service.ts`, `home-care-assignment.service.ts`, `home-care-attendance.service.ts`, `home-care-care-task.service.ts`, `staff-availability.service.ts`).
- **Decision 1 — Backend Reconstruction vs. External API Target**:
  - *Recommended Default*: Reconstruct the missing Express + TypeScript + Prisma foundation and in-memory test stores so the existing backend controllers, services, and 3 regression test suites (`auth-middleware`, `patient-profile`, `home-care-care-task-security`) compile and pass locally without requiring an external live database.
- **Decision 2 — Android Networking & Token Storage Strategy**:
  - *Recommended Default*: Add a typed Retrofit/OkHttp client in the Android app configured via `BuildConfig` base URL, keeping `ProductionDisabledAuthProvider` active whenever no backend server is reachable, and never storing raw OTPs, passwords, or long-lived plaintext tokens in Room entities.
- **Decision 3 — SMS OTP & ABDM Gateway Boundaries**:
  - *Recommended Default*: Keep real SMS OTP delivery and ABDM/ABHA gateway integration gated behind explicit provider interfaces (`OtpGatewayProvider`, `AbdmGatewayClient`) with zero fake OTP acceptance in release builds.

---

## 1. Overview & Core Concept

- **What It Does**: Bridges the NityaAyu Healthcare Android client (bilingual Hindi/English patient portal and clinical staff console) with a structured REST API backend supporting JWT authentication, 16-role healthcare RBAC, home-care shift attendance coupling (`Start OTP` / `End OTP`), patient profile management (`NA-P-XXXXXXXX`), and immutable clinical audit trails.
- **Target Audience / Persona**:
  - **Rural & Semi-Urban Patients and Caregivers**: Manage local medication alarms, emergency SOS contacts, and verified clinical records in Hindi and English.
  - **Clinical Staff (`STAFF_NURSE`, `CRITICAL_CARE_NURSE`, `DOCTOR`, `OPERATIONS_ADMIN`)**: Execute shift assignments (`MORNING_8AM_2PM`, `AFTERNOON_2PM_8PM`, `NIGHT_8PM_8AM`), verify shift attendance, log care tasks during active shifts, and record shift handovers.
- **Key Value**: Eliminates local-only clinical assumptions by enforcing server-verified role-based access control (RBAC), active shift attendance before care-task mutations, and tamper-evident audit logging while preserving offline Room reliability for patient medication reminders and SOS contacts.

---

## 2. Existing Backend Stack & Current Implementation Status

### Verified Present in Workspace
1. **Android Application (`/app`) — Verified Working & Tested**:
   - Compiles cleanly (`compile_applet` and `gradle :app:assembleDebug` succeed; verified APK at `app/build/outputs/apk/debug/app-debug.apk` and `.build-outputs/app-debug.apk`).
   - 16 Robolectric/unit tests pass (`gradle :app:testDebugUnitTest`, 0 failures, 0 errors).
   - `/.env` has been removed from the workspace; `/.env.example` contains only commented placeholders, and generated `BuildConfig.java` exposes zero secrets.
   - Phase 6F protections are active: `StaffAccessPolicy` blocks `"ward_patient_101"` and unauthorized patient/guest access; `PatientPortalScreen` displays honest empty states for vitals, teleconsultations, ABHA, and clinical records; `DemoCredentialsProvider` is split across `src/debug` and `src/release`; `ReleaseSigningAudit` flags any release build signed with the Android debug certificate.
2. **Backend Modules Present (`/backend`) — Partial Source**:
   - **Role Definitions**: 16 healthcare roles defined (`PATIENT`, `STAFF_NURSE`, `GDA`, `CRITICAL_CARE_NURSE`, `ICU_NURSE`, `DOCTOR`, `PHLEBOTOMIST`, `LAB`, `PHARMACY`, `DELIVERY`, `HOSPITAL`, `SUPER_ADMIN`, `FINANCE_ADMIN`, `OPERATIONS_ADMIN`, `SUPPORT_ADMIN`, `CLINICAL_ADMIN`).
   - **Request Tracing**: `requestIdMiddleware` attaches and propagates `X-Request-Id` headers using `crypto.randomUUID()`.
   - **Home-Care Assignment Controller**: Implements candidate matching, assignment creation, staff assignment listing, IDOR-protected assignment detail retrieval, and concurrency-safe assignment acceptance/rejection.
   - **Patient Profile Service**: Implements `NA-P-XXXXXXXX` unique ID allocation with P2002 collision retry, 9-field deterministic profile completion calculation, strict separation of `PATIENT_REPORTED` medical info, and structured audit event recording (`PATIENT_PROFILE_CREATED`, `PATIENT_PROFILE_UPDATED`).
   - **Backend Test Specifications**: Three test suites (`auth-middleware.test.ts`, `patient-profile.test.ts`, `home-care-care-task-security.test.ts`) specify exact contracts for JWT verification, RBAC enforcement, Zod payload validation, and care-task attendance coupling.

### Missing / Unverified in Workspace (To Be Completed in Phase 7)
- **Backend Runtime & Manifest**: `package.json`, `tsconfig.json`, and Prisma schema definition (`prisma/schema.prisma`) are missing.
- **Backend Core Layer**: Express app factory, JWT signing/verification utility, RBAC middleware (`authenticateToken`, `requireRole`), error handler middleware, audit service, and home-care attendance/task services referenced by the test suites must be implemented to satisfy the existing imports and tests.

---

## 3. User Experience & Visual Design

- **Key User Flows**:
  1. **Role-Gated Authentication & Prerequisite Transparency**:
     - Users sign in via the bilingual `AuthScreen`. When connected to an authorized backend, credentials and OTP challenges are verified server-side; when offline or in local debug mode, the UI clearly displays the `LOCAL DEBUG DEMO` or `PRODUCTION AUTH PREREQUISITE` banner.
  2. **Patient Portal (Truthful Clinical Display & Offline-First Alarms)**:
     - Patients manage local `AlarmManager` medication reminders and `108/102/112` Emergency SOS contacts in Room.
     - Vitals, Teleconsultation, ABHA ID, and Prescriptions display honest empty states until verified records are returned by the authenticated patient API (`GET /api/v1/patient/profile`).
  3. **Clinical Staff Console (Attendance-Coupled Care Tasks & Handovers)**:
     - Staff view only assignments explicitly bound to their `staffUserId` (`GET /api/v1/staff/home-care/assignments`).
     - Care tasks can only be initialized, created, or completed when shift attendance is `IN_PROGRESS` (after Start OTP verification) and are locked once End OTP completes the shift.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: High-contrast, accessible rural-ready clinical clarity using Material Design 3.
  - *Color Palette & Mood*: Deep Clinical Teal (`#00695C`), Staff Navy (`#1A237E`), Ayushman Warm Orange (`#E65100`), Emergency Red (`#C62828`), and soft surface backgrounds (`#F5F7F9`) with semantic status pills (`SuccessGreen`, `WarningAmber`, `EmergencyRed`).
  - *Typography & Hierarchy*: Bilingual Devanagari (Hindi) and Latin (English) legibility with generous `48.dp` minimum touch targets and clear status badges distinguishing `Server Verified` vs. `Local Demo (Unverified)`.

---

## 4. Key Product Decisions & Trade-Offs

- **Decision 1: Strict Attendance Coupling for Clinical Care Tasks**
  - *Chosen Approach*: Require shift attendance status `IN_PROGRESS` (verified via Start OTP) before allowing any care-task creation or status mutation, and block mutations once shift attendance transitions to `COMPLETED` (verified via End OTP). Prohibit invalid state regressions (`SKIPPED -> COMPLETED` and `SKIPPED -> IN_PROGRESS` return `409 Conflict`).
  - *Why*: Prevents retroactive fabrication or post-shift tampering with clinical care logs.
  - *Alternatives Considered*: Allowing staff to edit tasks at any time after assignment acceptance was rejected due to clinical audit and compliance risks.

- **Decision 2: Zero-Trust Patient Isolation (Server + Android Room)**
  - *Chosen Approach*: On the backend, derive `userId` strictly from the verified JWT access token (`req.user.id`) and ignore any query/body `userId` or `patientId` overrides (`422 Validation Error` on protected field injection). On Android, enforce `StaffAccessPolicy` and patient-scoped Room DAOs (`WHERE patient_id = :patientId`).
  - *Why*: Prevents Insecure Direct Object Reference (IDOR) vulnerabilities across both network APIs and on-device storage.

- **Decision 3: Dual-Source Build-Type Authentication Gating**
  - *Chosen Approach*: Maintain separate `src/debug` and `src/release` implementations of `DemoCredentialsProvider` alongside runtime `ReleaseSigningAudit` inspection.
  - *Why*: Guarantees that release APKs physically exclude debug demo credentials and visibly flag any artifact signed with the Android debug keystore.

---

## 5. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                   NITYAAYU ANDROID CLIENT (Kotlin / Compose)                │
│                                                                             │
│  ┌────────────────────┐   ┌──────────────────────┐   ┌───────────────────┐  │
│  │    AuthScreen      │   │  PatientPortalScreen │   │ StaffConsoleScreen│  │
│  │ + ReleaseSigning   │   │ + Truthful Empty UI  │   │ + StaffAccess     │  │
│  │   Audit Banner     │   │ + Medicine Alarms    │   │   Policy Gate     │  │
│  └─────────┬──────────┘   └──────────┬───────────┘   └─────────┬─────────┘  │
│            │                         │                         │            │
│            ▼                         ▼                         ▼            │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │        Security & Repository Layer (StaffAccessPolicy / Auth)         │  │
│  ├───────────────────────────────────┬───────────────────────────────────┤  │
│  │ Local Persistence (Room v2 +      │ Remote API Client (Retrofit /     │  │
│  │ MIGRATION_1_2, Patient-Scoped)    │ Bearer JWT + X-Request-Id)        │  │
│  └───────────────────────────────────┴─────────────────┬─────────────────┘  │
└────────────────────────────────────────────────────────┼────────────────────┘
                                                         │ HTTPS / REST
                                                         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                  NITYAAYU CLINICAL BACKEND (Express / TypeScript)           │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ Middleware Pipeline: requestIdMiddleware ➔ authenticateToken (JWT)    │  │
│  │                      ➔ requireRole (16 Roles) ➔ Strict Zod Validator  │  │
│  └───────────────┬───────────────────────────────────┬───────────────────┘  │
│                  │                                   │                      │
│                  ▼                                   ▼                      │
│  ┌───────────────────────────────┐   ┌───────────────────────────────────┐  │
│  │ Patient Profile Module        │   │ Home-Care & Clinical Shift Module │  │
│  │ • NA-P-XXXXXXXX ID Generator  │   │ • Staff Availability & Matching   │  │
│  │ • 9-Field Completion Engine   │   │ • Assignment IDOR Protection      │  │
│  │ • PATIENT_REPORTED Guard      │   │ • Start/End OTP Attendance Gate   │  │
│  │ • Immutable Field Rejection   │   │ • Care Task State Machine (409)   │  │
│  └───────────────┬───────────────┘   └───────────────┬───────────────────┘  │
│                  │                                   │                      │
│                  ▼                                   ▼                      │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │            Audit Logging Service & Prisma Persistence Layer           │  │
│  │   Records actorId, action, resourceId, IP, User-Agent & Request ID    │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Backend Authentication & Role-Based Access Control (RBAC)
1. **JWT Access Token Verification (`authenticateToken`)**:
   - Validates `Authorization: Bearer <token>` using `JWT_ACCESS_SECRET`.
   - Distinguishes missing/malformed headers (`401 UNAUTHORIZED`), expired tokens (`401 TOKEN_EXPIRED`), and forged signatures (`401 INVALID_TOKEN`).
   - Populates `req.user = { id, userId, mobile, role }`.
2. **Role Guard (`requireRole(...allowedRoles)`)**:
   - Enforces least-privilege access across all 16 `UserRole` values, returning `403 INSUFFICIENT_PERMISSIONS` (`Access forbidden for role: <ROLE>`) when a caller lacks the required role.
3. **Strict Input Validation (Zod)**:
   - Strips or rejects client-supplied protected fields (`userId`, `role`, `profileCompletionPercentage`, `completedByUserId`, `startedAt`, `CLINICIAN_VERIFIED` classification on patient self-updates) with `422 VALIDATION_ERROR`.

### Patient Data Privacy, Consent & Audit Logging
1. **IDOR Prevention & Token-Derived Identity**:
   - Patient endpoints (`GET/PATCH /api/v1/patient/profile`) resolve the patient record exclusively from `req.user.id`, ignoring query or body parameters (`?patientId=...&userId=...`).
   - Staff endpoints (`GET /api/v1/staff/home-care/assignments/:id` and task routes) verify that the authenticated `staffUserId` owns the assignment before returning or mutating any data.
2. **Non-PII Patient Identifiers**:
   - `generatePatientId()` produces collision-resistant `NA-P-XXXXXXXX` identifiers using an unambiguous alphanumeric alphabet (`[2-9A-HJ-NP-Z]{8}`) with zero embedded timestamps, birthdates, or mobile numbers.
3. **Structured Clinical Audit Trail**:
   - Every profile creation, profile update, assignment transition, attendance OTP verification, and care-task mutation writes an audit entry containing `actorId`, `action`, `resourceType`, `resourceId`, `ipAddress`, `userAgent`, and `requestId`.
4. **Secret Hygiene**:
   - No `.env` file is committed or packaged; `.env.example` holds only safe placeholder names (`JWT_ACCESS_SECRET`, `DATABASE_URL`, `API_BASE_URL`).
   - Room entities never store raw OTPs, passwords, or JWT strings.

### Verification, Tests & Release Blockers

| Verification Target | Command / Mechanism | Expected Outcome |
| :--- | :--- | :--- |
| **Android Unit & Robolectric Suite** | `gradle :app:testDebugUnitTest` | All 16+ tests pass (patient isolation, guest cleanup, `MIGRATION_1_2`, `MedicineAlarmScheduler`, `StaffAccessPolicy`, `ProductionDisabledAuthProvider`, `ReleaseSigningAudit`). |
| **Android Debug APK Assembly** | `gradle :app:assembleDebug` | Succeeds; outputs verified APK to `app/build/outputs/apk/debug/app-debug.apk`. |
| **Backend Auth & RBAC Tests** | Node test runner on `backend/tests/auth-middleware.test.ts` | Verifies 401/403 responses for missing, expired, forged, and unauthorized role tokens. |
| **Backend Patient Profile Tests** | Node test runner on `backend/tests/patient-profile.test.ts` | Verifies `NA-P-XXXXXXXX` format, IDOR protection, pincode/contact validation, and 422 rejection of injected fields. |
| **Backend Care Task Security Tests** | Node test runner on `backend/tests/home-care-care-task-security.test.ts` | Verifies attendance coupling (`IN_PROGRESS` required), post-shift lockouts, and `409 Conflict` on `SKIPPED -> COMPLETED`. |

### Remaining Production Release Blockers (Tracked Transparently)
1. **Live Database & Migration Deployment**: Requires provisioning a production PostgreSQL instance and running Prisma migrations before disabling in-memory fallback stores.
2. **Approved SMS OTP Provider**: Requires DLT-registered SMS gateway credentials for live patient login OTPs and dual-staff shift attendance OTP dispatch.
3. **ABDM / NHA Gateway Certification**: Required before enabling live ABHA number creation or clinical health record exchange.
4. **Production Keystore Provisioning**: CI/CD must supply `RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD` so release builds are signed with a production key rather than the container's debug keystore.
