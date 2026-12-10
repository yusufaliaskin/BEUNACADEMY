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

Local migration 0046 resolves lesson ownership through both parent modules and guards
learner-linked rows during revision publication. The same local runner verifies
rollback and ordinary draft cascades. Local migration 0047 recognizes a new lesson
in an owned, saved, editable revision before allowing private video upload. The
editor requires a successful draft save before enabling the picker. Learner reads
still require a published course, enrollment and a matching live block. The local
runner verifies legacy `uri` links, conflicting aliases, draft object retention and
publication. Detached objects for a removed draft lesson may need a controlled
cleanup path. Local migration 0048 adds delete-time reference checks to quizzes,
quiz questions, finals, final questions and mini projects under the revision
publication transaction. It extends the learner history guards from 0046.
Hosted rollout 0037–0048 requires approval.

### Hosted migration preflight and recovery

1. Capture the current remote ledger and compare it with the mobile and shared web
   SQL histories. The 10 December 2026 read-only CLI check found `20261206132044` as
   the latest recorded migration and no ledger rows for 0035 or 0037–0048. The
   metadata-only probe found the hosted assignment and invitation tables, and did
   not find the revision publish RPC or the 0046–0048 guard/reference objects.
   Confirm the live definitions and privileges against the source before requesting
   a history-only repair. Keep the nonnumeric legacy files and the shared web baseline
   out of any blind directory-wide push. The mobile sequence has no 0036 migration.
   [Supabase migration list](https://supabase.com/docs/reference/cli/supabase-migration-list)
2. Confirm a restore point, rehearse restoration in an authorized isolated environment,
   and capture Storage object recovery separately from the database. Compare row counts
   and schema fingerprints for courses, enrollment, progress, attempts, and Storage
   lifecycle metadata. Keep credentials and backups outside the repo.
   [Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
3. Rehearse approved changes in order on the shared web baseline: 0037 role/invitation,
   0038 review revisions, 0039 media integrity, 0040 atomic blocks, 0041 revision drafts,
   0042 reorder, 0043 covers, 0044 existing publication, 0045 full topology, 0046 learner
   guards, 0047 revision Storage, and 0048 assessment/project history. Verify the target's
   transaction isolation for PostgREST and rehearse history retention on that setting.
   Run the SQL gates, then verify scoped RLS, grants and private Storage with learner,
   assigned instructor, unrelated instructor and admin.
4. Validate older shared web publication callers, then request separate approval for
   hosted rollout, ledger repair if needed, the invitation Edge Function, SMTP configuration
   and any hosted smoke writes. Check the invitation redirect and email template before
   sending to an authorized test recipient. Use dedicated test content for the complete
   invite, sign-in, save, upload, submit, approval, publication, playback and progress chain.
5. At deployment, compare the ledger after each transaction and stop on first mismatch.
   A failed atomic migration should roll back its own transaction. For an already committed
   regression, stop roll-forward, preserve rows and logs, and rehearse a reviewed forward fix
   or an approved recovery from the restore point. Treat database and Storage recovery as
   separate operations and reconcile writes made since backup before any restore.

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
