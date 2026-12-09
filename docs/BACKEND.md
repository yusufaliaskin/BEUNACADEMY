# Backend

## Authority

Hosted Supabase project is the single durable authority for the mobile app and the shared web
project. No SQLite/PGlite/demo backend. Public client uses only the publishable key; privileged
keys stay server-side.

## Security contract

- RLS on every user table; ownership by `auth.uid()`.
- Writes through authorized RPCs (enrollment, lesson completion, quiz/final/practice grading,
  project progress, rate limiting, idempotency). Client never receives answer keys.
- SECURITY DEFINER functions pin `search_path`; invoker views for private aggregates.
- Atomic rate limiting and idempotent mutation receipts are preserved.

## Migrations

`supabase/migrations/` is the source of truth. Never delete history to "clean up"; additive
migrations only. Hosted changes require user approval.

Pending: `v16_push_devices.sql` (renamed conceptually to the push-device registry) creates
`push_devices` plus `register_push_device` / `revoke_push_device`. It is **not applied**.

Role migration 0035 is already present in the hosted schema. Its history record requires
separate approval. The follow-up invitation, review and media migrations are local artifacts.
Review the shared web publication callers before any hosted rollout.

Migrations 0041–0045 extend the local contract with standalone snapshots for published
courses, ordinal changes for draft modules and lessons, restricted immutable cover writes
(including published-course revisions), and atomic publication of the whole curriculum:
course metadata, new/edited/moved/removed modules and lessons, blocks, assets, quizzes,
finals and mini projects. Removal is refused when the affected row already carries learner
data (progress, notes, bookmarks, attempts or project progress), so publication never
cascades private history. Editing quiz or final content bumps only that assessment version,
keeping stored attempts bound to the version they started on.
Run `node scripts/db/test-course-revision-drafts.cjs` against the shared web migration
baseline. It validates the migration chain plus the instructor, administrator and learner
transitions: topology additions, learner-data removal guard with transaction rollback,
safe removals and version bumping. The rollout order and Edge Function configuration are in
the implementation report.

## Instructor invitation

The administrator creates a pending invitation before the Edge Function sends the email.
Supabase Auth verifies the invitation token, the recipient chooses a password, and the
database accepts the active invitation and updates the profile in one transaction. Hosted
verification requires the Edge Function, an approved redirect URL and mail delivery.

Configure the Supabase **Invite User** email template to link to the approved callback
with the token hash and invite type. [Supabase Auth email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=invite">Daveti kabul et</a>
```

## Private course video

Course videos use the private `course-media` bucket. The editor checks type and size,
uploads to a unique lesson path, and stores a private reference. Playback obtains a short-lived
signed URL after the Storage authorization check. The client supports cancellation and retry
of the transfer. The free plan caps a single upload at 50 MB and includes 1 GB of storage.
[Supabase upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits) ·
[Supabase storage pricing](https://supabase.com/docs/guides/storage/pricing)

## Shared web contract

Read-only contract and migration ownership details live in `docs/shared-backend/` and
`docs/web-handoff/`. Mobile changes must not break those agreements; any delta goes through those
documents.

## Push

Transport is Expo Push (FCM under Expo). Tokens live only in `push_devices` (no client policies).
Dispatch/cron is server-side and not yet deployed; delivery is blocked until Firebase/EAS
credentials exist.
