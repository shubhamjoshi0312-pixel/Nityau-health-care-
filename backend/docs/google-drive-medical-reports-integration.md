# Google Drive medical-report integration

Status: design groundwork only. This document does not enable Google OAuth, store credentials, upload patient files, or change any deployed service.

## Scope

Connect one owner-controlled, dedicated Google account to NityaAyu so that explicitly authorized lab-report PDFs can be copied to a private Drive folder. The integration must be initiated and managed by an authenticated SUPER_ADMIN. Patient-facing access must remain through NityaAyu authorization checks, never by sharing public Drive links.

## Existing backend findings

- The staging backend has no Google Drive OAuth routes or Drive API client.
- The Prisma schema currently has no Google Drive connection, OAuth state, patient document, or lab-report storage model.
- The backend currently has no verified end-to-end lab-report PDF upload lifecycle.
- The staging backend is the API currently reached through the website's same-origin rewrite. This feature branch is intentionally not deployed.

## Required implementation before OAuth client creation

1. Add an OAuth state record with a short expiry, one-time use, and replay protection.
2. Add a singleton Drive connection record. Encrypt refresh tokens with AES-256-GCM using a dedicated environment secret; never store plaintext credentials or return tokens to the browser.
3. Add SUPER_ADMIN-only endpoints to begin OAuth, report connection status, and revoke the connection. The callback must validate state, exact redirect URI, and Google token response.
4. Request the narrow `https://www.googleapis.com/auth/drive.file` scope only. Use offline access for refresh tokens. Do not request full Drive access.
5. Add a private folder owned by the dedicated account. Do not create public or anyone-with-link permissions.
6. Implement a patient-document record and report-upload lifecycle only after the existing lab workflow, ownership checks, patient consent, and audit events are defined. Uploads must be size-limited, PDF-validated, malware-scanned where supported, idempotent, and never logged with report contents or credentials.
7. Patient download must verify the authenticated patient owns the report (or a specifically authorized clinician/admin has a permitted purpose), then stream through the backend. Do not expose raw Drive URLs or file IDs as authorization.
8. Add tests for invalid/replayed OAuth state, missing configuration, token encryption/decryption, revoked connection, cross-patient access denial, non-PDF rejection, upload limits, and Google API failures.

## Planned environment variables

- `GOOGLE_DRIVE_CLIENT_ID`
- `GOOGLE_DRIVE_CLIENT_SECRET`
- `GOOGLE_DRIVE_REDIRECT_URI` (must exactly match the deployed callback URL registered in Google Cloud)
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY` (dedicated high-entropy secret; store only in Render secret environment variables)
- `GOOGLE_DRIVE_ENABLED` (default false)

No secret values belong in GitHub, source files, chat, or client-side website variables.

## Deployment and activation gates

- Implement and test on a non-production branch first.
- Review the migration against the actual staging database before applying it.
- Add environment variable names and secret values in Render only after code is ready; do not enable deployment automatically.
- Register the OAuth client only after the exact callback route exists and is deployed to the intended environment.
- Add the dedicated Gmail account as an OAuth test user while the consent screen is in Testing.
- Do not upload real patient reports until patient consent, access control, retention/deletion, audit, backup, and applicable privacy/legal review are complete.

## Important limitation

A personal Google Drive is suitable only for controlled development/pilot evaluation, not automatically a compliant production medical-record repository. A production design should evaluate managed object storage with access policies, auditability, retention controls, and a documented data-processing arrangement. No billing or paid resource is enabled by this design document.
