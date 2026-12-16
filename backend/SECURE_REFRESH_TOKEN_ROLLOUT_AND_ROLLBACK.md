# Secure Refresh Token Rotation — Rollout and Rollback

## Release gates

Do not release this change until all of the following are true:

1. The PR's Backend CI, Website CI, and Website PR Verification checks pass on the exact head commit.
2. A database backup/snapshot is confirmed and the target Neon branch/database is verified.
3. An owner-managed `JWT_REFRESH_SECRET` is generated with at least 32 cryptographically random bytes. It must be different from `JWT_ACCESS_SECRET`. Never place the value in Git, issue comments, logs, or chat.
4. The secret is configured in the target Render backend environment before the new backend starts. The new backend intentionally fails runtime configuration validation when the secret is missing or a template placeholder.
5. The additive migration is reviewed and applied as an explicit release step using the correct direct PostgreSQL migration connection. Never run it against production merely to test CI.
6. Browser login, access-token expiry, refresh, rotation, replay detection, logout, password change, and Android bearer login are verified against a dedicated staging account.

## Migration behavior

`20261216000000_secure_refresh_token_rotation` adds the `RefreshToken` table, indexes, and audit enum values. It does not update or delete existing users, patients, bookings, partner records, or medical records.

## Application rollback

If the new application version must be rolled back after the migration has been applied:

1. Stop/roll back the application deployment to the previously approved backend and website revisions.
2. Keep the new table, indexes, and audit enum values in place. They are additive and safe for the old application to ignore.
3. Do **not** drop the `RefreshToken` table or attempt to remove PostgreSQL enum values during an incident rollback.
4. Existing access-token authentication remains the fallback. Browser users may need to sign in again if refresh cookies were issued by the rolled-back version.
5. Keep the dedicated refresh secret in the secret manager until the rollback is confirmed complete; then follow the owner's secret-rotation policy.

## Data and security notes

- Only keyed HMAC digests of opaque refresh credentials are stored. Raw refresh credentials are sent only in the scoped HttpOnly cookie.
- Consumed token rows are intentionally retained until their expiry so replay can be detected.
- Do not truncate token rows as part of a rollback.
- No migration, secret change, deployment, or merge is authorized by this document; each remains an explicit release decision.
