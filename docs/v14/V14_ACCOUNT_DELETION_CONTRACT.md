# Account Deletion Contract (prepared, not enabled)

The in-app “Hesap Silme Talebi” creates a `privacy_requests` row. That request is **not** account deletion and must not be presented as immediate deletion.

## Verified data model

- `profiles.id → auth.users(id) ON DELETE CASCADE`.
- Deleting the auth user cascades profiles and all personal tables: enrollments, course/lesson progress, quiz/final attempts and answers, receipts, bookmarks, likes, notes, highlights, study sessions/plans, search history, notification reads, operation idempotency, content reports, user settings/privacy preferences.
- `support_requests` and `privacy_requests` reference `auth.users` with `ON DELETE CASCADE`.
- Audit/publication rows keep history with `SET NULL` actor references.
- **Storage is not cascaded:** avatar objects under `avatars/<user-id>/` must be listed and removed separately.

## Safe server-side procedure (approved environment only)

1. Verify the request belongs to the authenticated user and is approved by an authorized operator.
2. Dry-run: `scripts/admin/account-deletion-contract.example.mjs` (defaults to dry-run, refuses production-like targets without explicit confirmation).
3. List and remove all objects under `avatars/<user-id>/` through the Storage API.
4. Delete the auth user through the Supabase Admin API (`auth.admin.deleteUser`) so Postgres cascades run in one transaction.
5. Record an audit entry (operator, request id, timestamp, outcome) without retaining personal content.
6. Notify the user after completion.

## Requirements before enabling

- Institutional legal retention policy approved (support/privacy requests may need a retention exception before cascade deletion).
- Public web deletion-request URL and identity verification method approved.
- Isolated QA fixture for an end-to-end deletion test; **no real user account may be deleted in QA**.
- Service-role credential kept server-side only (never in the app bundle, repo, logs or evidence).

Status: `BLOCKED_EXTERNAL` for public URL/legal approval; source contract prepared; production deletion disabled.
