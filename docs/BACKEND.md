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

Pending (verified read-only 2026-12-12, ledger re-probed 2026-12-13): ledger has 30 rows, latest
`20261206132044`.
0035 is applied in schema but has no ledger row; all 3 tables, 28 functions and all 38
0035 policies were found on hosted, so its history repair ships as the guarded migration
`20261213130000_reconcile_0035_role_architecture.sql` (fail-closed object guard +
`ON CONFLICT DO NOTHING` ledger insert; rollback = delete the two ledger rows).
`0037`–`0052`, `v16_push_devices` and the `0053`–`0060` hardening migrations are **not
applied**. The filename defect is fixed in-repo: `20261213120000_v16_push_device_registry.sql`
re-executes the legacy file's identical idempotent statements under a CLI-recognised timestamp
version; the legacy `v16_push_devices.sql` stays untouched as history. The canonical rollout
document is `supabase/ROLLOUT_MANIFEST.md` (per-migration object evidence, ledger mapping,
per-file deploy path, batch order, atomicity plan, backup verdict); the staged approval package is
`artifacts/verification/hosted-migration-manifest/APPROVAL_PACKAGE.md`. Deploy-path decision
(2026-12-13 audit): pending `0037`–`0060` all stay numeric under `DIRECT_SQL+LEDGER_INSERT`
(one transaction + explicit `schema_migrations` insert per step; never `db push` under the numeric
name); renaming only `0060` was rejected because it would split one batch across two ledger
semantics. Only `20261213120000` and `20261213130000` are `CLI`-admissible directly.

Corrected counts (A04 + read-only CLI): 55 public tables + 2 `app_private`, 89 public functions
(81 SECURITY DEFINER; 47 of them `api_*`), 166 policies. Every public table has RLS enabled and
at least one policy. Five tables (`user_settings`, `course_likes`, `course_bookmarks`,
`announcements`, `course_revisions`) receive RLS only from the shared web-core baseline; hosted
parity is verified.

Do not replay 0001–0011 against a web-core/hosted database. 0004's dynamic RLS loop assumes its
36 legacy tables exist; on the web-core baseline 0002 already fails (`client_attempt_id`) and
0004 fails on 13 absent tables (`user_preferences` first). The safe order is web baseline →
0012–0034 → v13f/v14/v14f → 0037–0054 → v16, which the fresh-install audit exercises; later
dynamic loops (0037, v14f) are guarded by catalog checks.

The named files (`v13f_*`, `v14_*`, `v14f_*`, `v16_*`) do not match the CLI's timestamp
pattern and were applied under the shared-web timestamp versions recorded in the historical
V14F contract JSON (archived outside the repo in the BEUN-Academy-Archive V29-cleanup set);
they are historical copies, not ledger keys. The
hosted-only web v13 DDL (`course_likes`, `api_set_course_like`) is not in either local repo,
so a from-scratch install needs the web owner's baseline.

`0053` revokes PUBLIC/anon EXECUTE on the 25 helpers/RPCs that were still anon-executable
(20 SECURITY DEFINER) and scopes PUBLIC-role policies to authenticated; `0054` adds the six
missing FK indexes for role/audit/review columns. `0049` now scopes its read policies to
authenticated, and `0052` no longer revokes `app_private` schema USAGE (the two
`security_invoker` catalog views depend on it).

`0055` adds retry-safe support submission: nullable `support_requests.request_key`, a partial
unique index on `(user_id, request_key)`, and
`api_submit_support_request(p_request_key, p_category, p_subject, p_description) → jsonb`.
Same key + same payload returns the existing row (`duplicate=true`); same key + different payload
raises `SUPPORT_REQUEST_KEY_CONFLICT` (22023). Legacy rows and direct inserts stay valid until the
client switches and the direct INSERT grant is retired.

`0056` reconciles storage with the hosted five buckets (`course-covers`, `lesson-images`,
`avatars`, `brand-assets`, `course-media`) and the avatar/public-read policies. Local 0005 names
`user-avatars`/`lesson-media` are legacy aliases that do not exist hosted; no alias is created and
no object is deleted. `0057` adds
`release_instructor_invitation_delivery(p_invitation_id, p_delivery_id, p_actor_id) → jsonb`
(service_role) so a *definitively* rejected invite send can release its claim and retry. The Edge Function
calls it only when the provider answers a 4xx (`supabase/functions/admin-invite-instructor/delivery.ts`
`deliverInvitation` → `invite_released`/`invite_release_failed`); a transport error, a 5xx, a lost response
or a failed link keeps the claim and returns `invite_delivery_unconfirmed`, because `0058` treats that
outcome as unknown delivery and a blind retry could send a second mail.

`artifacts/verification/hosted-migration-manifest/HOSTED_LEDGER_MAP.md` maps all 30 hosted
timestamped rows to local files by catalog objects (25 mapped, 5 web-owned v13 rows, 0
mismatches); the CLI-skipped `v16` file is deployed only as a timestamped batch copy.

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
Hosted rollout 0037–0054 and v16 require approval.

### Hosted migration preflight and recovery

1. Capture the current remote ledger and compare it with the mobile and shared web
   SQL histories. The 12 December 2026 read-only CLI check confirmed 30 remote rows with
   `20261206132044` as the latest and no ledger rows for 0035 or 0037–0060; the MCP probe
   on 13 December re-confirmed 30/`20261206132044`. The object
   diff confirmed all 0035 tables/functions/policies and the absence of the pending
   revision, start-lesson and push-device objects. The 0035 history repair now ships as
   migration `20261213130000_reconcile_0035_role_architecture.sql` (catalog-guarded,
   fail-closed, `ON CONFLICT DO NOTHING`), superseding the manual `0035-ledger-repair.sql`
   draft. Keep the nonnumeric legacy files and the
   shared web baseline out of any blind directory-wide push. The mobile sequence has no
   0036 migration.
   [Supabase migration list](https://supabase.com/docs/reference/cli/supabase-migration-list)
2. Confirm a restore point, rehearse restoration in an authorized isolated environment,
   and capture Storage object recovery separately from the database. Compare row counts
   and schema fingerprints for courses, enrollment, progress, attempts, and Storage
   lifecycle metadata. Keep credentials and backups outside the repo.
   [Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
   Executed read-only on 2026-12-13 — see **Backup and restore verification** below.
3. Rehearse approved changes in order on the shared web baseline: 0037 role/invitation,
   0038 review revisions, 0039 media integrity, 0040 atomic blocks, 0041 revision drafts,
   0042 reorder, 0043 covers, 0044 existing publication, 0045 full topology, 0046 learner
   guards, 0047 revision Storage, 0048 assessment/project history, 0049 path reconciliation,
   0050 start-lesson, 0051 answer-option RLS, 0052 search_path, v16 push devices
   (`20261213120000_v16_push_device_registry.sql`, ledger-admissible repack), 0053
   least-privilege execute, 0054 FK indexes, 0055 support idempotency, 0056 bucket parity,
   0057 invite delivery release, 0058 claim uncertainty, 0059 catalog privileges (0052+0053
   +0059 are one no-interleave group), 0060 security-definer hardening, 20261213130000
   0035 ledger reconciliation. Verify the target's transaction isolation for
   PostgREST and rehearse history retention on that setting.
   Run the SQL gates (`scripts/db/test-course-revision-drafts.cjs`,
   `scripts/db/test-migration-security-audit.cjs`), then verify scoped RLS, grants and
   private Storage with learner, assigned instructor, unrelated instructor and admin.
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

## Required external access (consolidated, measured 2026-12-14)

One list, as requested. No secret value is asked for in chat, in a terminal, or in Git; each item names
where the credential belongs. Status is measured, not assumed: Windows Credential Manager was listed
read-only, environment presence was probed by name only, and the hosted `auth` schema was queried with
`SELECT` over MCP.

| # | Missing access | Measured status | Where it goes | What it unblocks |
|---|---|---|---|---|
| 1 | Session-pooler database password | Windows generic credential `BEUN Academy:database-backup` **absent** (re-verified 2026-12-14 by `preflight-hosted-connection.py`); only `Supabase CLI:supabase` and an MCP OAuth entry exist. Everything downstream of it is ready: `node scripts/db/replay-to-real-pg.cjs` PASSes initdb + full-chain replay + `pg_dump -Fc` + `pg_restore` on a disposable local 17.12 cluster | Windows Credential Manager, username `postgres.uyallpcykygkdcezpgym`, UTF-16 blob | Physical `pg_dump` row-level backup (P01 data half) and `supabase db push`; `python scripts/db/preflight-hosted-connection.py` must then print the read-only PASS line |
| 2 | Supabase Management API token | `SUPABASE_ACCESS_TOKEN` **ABSENT** | user shell/secret store, never this repo | Reading and setting Auth config (Site URL, redirect allowlist, mail templates, provider toggles), deploying the Edge Function and its secrets, Storage inventory outside SQL |
| 3 | Auth configuration | Cannot be read from SQL: `auth.instances` = **0 rows**, `auth.oauth_clients` = 0, `auth.custom_oauth_providers` = 0, `auth.sso_providers` = 0, `auth.mfa_factors` = 0; live identities are **email only** (4 users, 149 refresh tokens, 1 one-time token) | Dashboard → Authentication, or item 2 | Cold-start deep-link sign-in, password recovery, e-mail verification, the invitation `redirectTo` |
| 4 | Redirect allowlist + Site URL | unmeasurable without 2/3; the app emits per-channel schemes from `app.config.ts:103` — `beunacademy` (production), `beunacademy-dev`, `beunacademy-qa` | Dashboard → Authentication → URL Configuration | Native sign-in return for all three channels; hosted allowlist is mandatory, an unlisted scheme silently strands the session |
| 5 | Google OAuth client | no custom client rows (`auth.oauth_clients` = 0, `auth.custom_oauth_providers` = 0), but built-in provider toggles live in Auth settings and are only readable through item 2; no `GOOGLE_CLIENT_ID` anywhere in the environment | Dashboard → Sign In / Methods | Social sign-in: the screens resolve providers dynamically today and therefore render email only |
| 6 | Apple (Sign in with Apple) service | same limitation as item 5; no credential present | Dashboard → Sign In / Methods | iOS/App Store requirement; the Android build is not blocked by it |
| 7 | SMTP sender | absent (no config readable, no credential) | Dashboard → SMTP | `admin-invite-instructor` delivery, invite/reset/confirm mail. Without it `inviteUserByEmail` fails and, after the P04 fix, only a definitive 4xx releases the claim |
| 8 | Edge Function + its secrets | deployment state is **not verifiable** without item 2 (no Management API access); `supabase/functions/admin-invite-instructor` is written and gated locally but docs record it as pending deploy approval. Needs `SUPABASE_SERVICE_ROLE_KEY`, `APP_WEB_ORIGINS`, `APP_AUTH_REDIRECT_URL` (`SUPABASE_URL`/`SUPABASE_ANON_KEY` are injected) | Dashboard → Edge Functions → Secrets, after the migration batch is approved | Admin e-mail instructor invitations (P04) |
| 9 | Push credential (Expo/FCM v1) | `EXPO_ACCESS_TOKEN` **ABSENT**; there is no `eas.json` and no `owner`/`projectId` in `app.config.ts` (only `slug: 'beun-academy'`, `app.config.ts:99`) | Expo account credentials + an FCM service account key | The `push_devices` registry ships in the batch, but no channel can send until this and the allowlist exist |
| 10 | Production signing keystore | no `.jks`/`.keystore` at the repo root or in `android/keystores`; `BEUN_RELEASE_STORE_FILE`, `BEUN_RELEASE_STORE_PASSWORD`, `BEUN_RELEASE_KEY_ALIAS`, `BEUN_RELEASE_KEY_PASSWORD`, `BEUN_RELEASE_CERT_SHA256` all unset | user-controlled location + environment for the build shell only | P06/P09 real production APK. `plugins/with-release-signing.js` keeps `signingConfig null` without them, so the guard fails closed and QA stays debug-signed |
| 11 | GitHub release publishing rights (not Cloudflare) | the updater gate is `releaseManifest.ts:68-74`: `https:` + `hostname === 'github.com'` + path contains `/releases/download/`. A Cloudflare R2/Pages/Worker URL can never satisfy it, so Cloudflare Free is not a distribution route for the in-app update unless that trust rule is deliberately widened. The QA APK is 102,908,399 B = 98.14 MiB, which fits GitHub release assets (repository *pushes* are the 100 MB-limited path, not releases). `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ZONE_ID` remain **ABSENT** and are not needed for this | a GitHub repo with release-upload rights, used through the CLI with the user's approval | P09 delivery of the standalone APK plus `scripts/release/generate-update-manifest.mjs` output; the same URL gate is what a self-hosted CDN would have to match |
| 12 | Third QA account | `C:\Users\yusuf\.beun-qa\accounts.env` **does not exist** (directory absent); the repo-local gitignored `.env.qa.local` carries only `BEUN_QA_STUDENT_EMAIL/PASSWORD` and `BEUN_QA_ADMIN_EMAIL/PASSWORD` — **no `BEUN_QA_INSTRUCTOR_*` pair anywhere** (re-probed by key name only, 2026-12-14). Creating it needs either the deployed `admin-invite-instructor` function (items 2/7/8) or a Dashboard invite, because direct `admin_create_instructor_invitation` + accept is the only role-safe path and `guard_profile_role` blocks self-promotion | a local file outside Git, values never echoed | P05 instructor-role flows (draft, upload, submit for review) and the negative "unrelated instructor is denied" case |
| 13 | Physical Android device (adb) | toolchain is present at `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` (not on `PATH`); `adb devices -l` → **0 devices attached** | USB debugging or `adb connect` on the user's machine | P08 real-device QA; without it the result stays `NOT_RUN_DEVICE` and no emulator or web run may be presented as device proof |

Items 1, 2, 7, 8, 10 and 11 are the hard gates: P01 data backup, the P02 hosted apply, the P04 function
deployment and the P06/P09 production artifact cannot be executed without them. Everything else in this
wave (source, migrations, tests, tooling, static contracts) continued independently while they are open.

## Backup and restore verification

Performed 2026-12-13 under the user's P01 approval (read-only live backup, Auth/Storage scope
inventory, isolated restore test). Everything hosted was measured with MCP `execute_sql` as role
`postgres` using `SELECT` only; no hosted write, no secret value appears in any artifact.

Evidence lives in `artifacts/backup-20261213/`: `hosted-data-baseline.json`,
`hosted-auth-storage-inventory.json`, `hosted-table-data.json` (55 tables, rows + order-independent
row hash), `hosted-schema-fingerprint.json` (11 object categories plus hosted-table-scoped and
hosted-untouched digests), `hosted-routine-signatures.json` (89 `proname#args`, self-validating
against the routines digest), `hosted-guard-state.json` (live presence of all 27 objects the batch
removes or renames), `local-restore-fingerprint.json` and `restore-parity-report.json`.
The shared signature SQL is `scripts/db/restore-parity-fingerprint.sql` so hosted and replay use the
identical formula, and the harness is `scripts/db/test-restore-parity.cjs` (65 files replayed into an
isolated PGlite from empty).

Verdict — **structure is restorable from the repository, data is not**:

- `restoresHostedSurface: PASS`. Zero hosted-only tables and zero hosted-only routines; the views
  and sequences digests match exactly. The replay is a strict superset whose extra objects are the
  intended pending `0037`–`0060` batch (`lesson_video_versions`, `push_devices`, `user_levels`,
  `user_preferences`).
- Reaching that verdict required a code fix: `public.course_like_counts` existed hosted but in no
  committed migration of either repository, which made the chain abort at
  `v14_secure_catalog_views.sql`. It is now guard-created by block 4 of
  `supabase/migrations/20261213150000_hosted_only_parity_backfill.sql`, where the already-recorded
  hosted-only `course_likes` table, `api_set_course_like` RPC and six policies are backfilled. On
  current hosted state the whole file is a verified no-op.
- The harness reports shape changes separately from reproduction gaps, and `hosted-guard-state.json`
  measures which of them can actually fire live. The only replay-side rename —
  `0049_learning_paths_schema_reconciliation.sql:63`, `learning_path_courses.learning_path_id` to
  `path_id`, with `:59`/`:61` dropping the old primary and foreign keys — is a **measured hosted no-op**:
  it sits inside an `IF EXISTS(column_name='learning_path_id')` guard and hosted already exposes
  `path_id` with `PRIMARY KEY (path_id, course_id)` plus
  `learning_path_courses_path_id_fkey`, so the 5 live rows already match the target shape. The same is
  true of `0039:128`, guarded by `to_regclass('public.lesson_video_versions')`.
- The one genuinely hosted-visible destructive step is the `0037:51-55` profile-guard consolidation:
  live runs `trg_profiles_role_guard BEFORE UPDATE OF role -> prevent_profile_role_escalation()`, and the
  batch replaces it with `trg_profiles_guard_role BEFORE INSERT OR UPDATE -> guard_profile_role()`. Run
  in one transaction it never leaves `profiles` unguarded, and `handle_new_user` is postgres-owned
  SECURITY DEFINER, so the file's `REVOKE INSERT, DELETE ON profiles` cannot break signup. It widens
  enforcement rather than removing it, and needs a post-apply QA smoke check on role and
  `account_status` writes.
- `dataParity: FAIL_BY_DESIGN`. 39 hosted tables hold 1,218 live rows (progress, attempts,
  receipts, likes, content) that migrations cannot regenerate, `auth` holds 4 users / 4 identities /
  149 refresh tokens and only the `email` provider has ever signed in, and Storage holds 13 objects
  / 5,874,486 bytes across 5 buckets. A repository-built restore reproduces none of them.
- `table_grants` replay is 392 rows below hosted. That is the intended effect of the least-privilege
  batch (`0053`/`0059`) narrowing live grants, not a restore defect — but it confirms the live ACL
  must be captured in the migration text it depends on, which is part of the P02 change list.

**Physical dump remains BLOCKED_EXTERNAL**, so the row data above has no verified backup yet. The
client side is already solved: `artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin/`
holds pinned, working `pg_dump`/`psql` 17.12 binaries, and `supabase/.temp/pooler-url` gives the
validated session-pooler endpoint (`postgres.uyallpcykygkdcezpgym@aws-1-eu-west-1.pooler.supabase.com:5432`,
password deliberately absent from the file). **The single missing input is the database password.**
`python scripts/db/preflight-hosted-connection.py` exits with `BLOCKED: Windows generic credential
BEUN Academy:database-backup is absent` (CredRead error 1168), and no `.env*` file in the repository
carries a database URL with a password. Required user action: store the linked project's session-pooler
password as the Windows **generic** credential `BEUN Academy:database-backup` with username
`postgres.uyallpcykygkdcezpgym` (UTF-16, as the preflight reads it), optionally pointing
`BEUN_DB_CA_CERT` at the project CA. Then the preflight must print `PASS linked session pooler,
hostname-verified TLS, PostgreSQL 17+, read-only session`, after which
`pg_dump --format=custom --schema=public --file=artifacts/backup-<date>/hosted-public.dump` (plus a
separate schema-only capture) is a read-only dump into the gitignored `artifacts/` tree. Do not paste
secrets into chat or the repository. Until that dump exists and is verified, production migrations
stay unapproved: the isolated rehearsal proves the schema chain can be rebuilt, not that live rows can
be recovered.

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

The 2026-12-01 → 2026-12-06 S1 contract intake, gap register, manual migration pack and V14F
web handoff are archived outside the repo in the BEUN-Academy-Archive V29-cleanup set. Their
standing rules remain: hosted Supabase is the single data authority, mobile changes must not
break the shared schema/API contract, and hosted DDL is additive and coordinated with the web
owner. Current parity state lives in this document and `supabase/ROLLOUT_MANIFEST.md`.

## Push

Transport is Expo Push (FCM under Expo). Tokens live only in `push_devices` (no client policies).
Dispatch/cron is server-side and not yet deployed; delivery is blocked until Firebase/EAS
credentials exist.
