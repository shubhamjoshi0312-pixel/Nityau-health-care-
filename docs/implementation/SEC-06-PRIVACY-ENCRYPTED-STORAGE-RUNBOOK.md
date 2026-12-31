# SEC-06 — Encrypted Privacy Request Storage Runbook

**Scope:** Account lifecycle requests, data-rights requests, and privacy grievances.  
**Candidate migration:** `20261231000000_privacy_request_encrypted_store`.  
**Candidate code head verified:** `e95af9aea5e22ad4c5f08f0517ad9534513bdfd8`.

## Design

- Payloads are serialized as JSON and encrypted with AES-256-GCM before persistence in `PrivacyRequestRecord.payloadEncrypted`.
- The independent key is `PRIVACY_DATA_ENCRYPTION_KEY`; staging/production fail closed if it is absent, placeholder, shorter than 32 bytes, or equal to JWT/marketplace encryption secrets.
- AuditLog records only request type, status, event, and reference ID.
- Generic admin audit-log responses suppress details for legacy privacy resource types.
- Patient reads remain scoped to their own user ID. Decrypted admin privacy queue access is restricted in service logic to `OPERATIONS_ADMIN` and `SUPER_ADMIN`; `FINANCE_ADMIN` is denied.
- Legacy reads remain supported until controlled backfill completes.

## Live rollout gate — NOT EXECUTED

Do not run these steps until the live migration and data-backfill release has separate explicit approval.

1. Generate a unique random secret with at least 32 bytes of entropy. Do not reuse JWT, refresh-token, or marketplace field-encryption keys.
2. Provision it as `PRIVACY_DATA_ENCRYPTION_KEY` using the approved secret manager workflow. Never paste the secret into chat, source control, workflow logs, or a ticket.
3. Take a database backup and verify that restore is possible. Record the backup reference in the release record.
4. Apply the additive migration using the approved staging release process. Do not use an app startup migration.
5. Run a read-only dry run from the backend directory:

   ```bash
   npm run privacy:backfill-legacy-audit
   ```

   Expected: `mode=DRY_RUN`, `malformed=0`, and valid candidates equal scanned rows. Review only aggregate counts; never print payload contents.
6. Only after explicit approval, run:

   ```bash
   npm run privacy:backfill-legacy-audit -- --apply
   ```

   Each valid legacy row is encrypted/upserted and its old AuditLog PII payload is replaced by metadata in the same database transaction. Malformed rows are not scrubbed; the command exits non-zero and reports the aggregate count.
7. Verify with read-only SQL that no rows remain with `resourceType` in (`PrivacyAccountRequest`, `PrivacyDataRightsRequest`, `PrivacyGrievanceTicket`) and non-null `detailsJson`. Reconcile the number of unique references migrated with `PrivacyRequestRecord`. Inspect only ciphertext prefixes/lengths and metadata, never decrypt or select plaintext into a terminal.
8. Exercise patient-owned list endpoints, Operations/Super Admin privacy overview/review, Finance Admin denial, and generic audit-log masking. Confirm old requests are visible from encrypted storage and new AuditLog details contain no PII.
9. Retain the verified backup until post-cutover reconciliation is signed off.

## Failure and rollback rules

- Never delete or overwrite a malformed legacy payload automatically.
- Do not disable legacy-read support until the backfill reconciliation is complete.
- Do not restore plaintext into AuditLog as a rollback. If rollback is required, revert application routing while retaining the encrypted table and preserve the verified backup.
- Key rotation requires a separately designed decrypt/re-encrypt job, backup, and full verification; changing the key in place makes existing ciphertext unreadable.
- No staging/production migration, secret provisioning, dry-run, backfill, deployment, merge, or live database mutation was performed during candidate verification.
