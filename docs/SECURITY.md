# Security

- Auth: Supabase PKCE; tokens only in SecureStore (chunked, backup-excluded). Offline identity
  snapshot contains no tokens and never grants server authorization.
- Logout/account switch: JWT-scoped push revocation, identity/cache/widget cleanup, account epoch
  abort and cache purge.
- Manifest: only launcher/deep-link activity exported; widget receivers `exported=false`;
  no cleartext traffic; no debug overlay or broad storage/camera/microphone permissions.
- Widgets: app-private SharedPreferences, minimal non-secret snapshot, backup-excluded, cleared on
  logout; taps use a validated internal route scheme.
- Push: payload contains no secrets; route allowlist checked before navigation; auth guard applies.
- Network: pinned public Supabase URL/key validation; timeout/cancellation; no raw error text or
  SQL/stack traces shown to users.
- Backend: RLS, authorized RPCs, fixed `search_path`, invoker views, atomic rate limits,
  idempotency, assessment answer protection, published-only catalog, server-side admin checks.
- Secrets: `.env.local` ignored; keystores/APK/AAB ignored; no service-role key or FCM private key
  in the bundle. Production signing is still pending approval.
- Known external limits: hosted leaked-password protection (plan), Firebase push credentials.

## Local role, invitation and content hardening

- Pending migrations add active-account restrictions, audited admin invitation lifecycle,
  submitted review snapshots, version-checked publication, lesson-block transactions,
  and private media scoped to a lesson reference and eligible viewer.
- Authorization checks use the database profile and course ownership or assignment.
  The app also blocks known suspended and disabled accounts from protected routes.
- The local SQL gate uses synthetic fixtures and checks revoked access, cross-owner access,
  assessment answer boundaries, revision conflicts, rollback and attached media protection.
  Hosted apply and platform-level verification require approval.


## Hosted privilege audit (read-only, 2026-12-12)

- 55 public tables all have RLS enabled and at least one policy; anon has SELECT only on the
  published catalog surface (12 tables/views) and no write grants anywhere.
- 25 public routines were still anon-executable, 20 of them SECURITY DEFINER (`admin_*`,
  `is_admin_uuid`, `is_content_manager`, `can_edit_*`, `instructor_course_stats`,
  `api_score_question`, `api_empty_answer`, `tr_*`, trigger guards). Admin RPCs re-check
  `is_admin()` internally, but anon probing of role/ownership helpers was unnecessary.
  `0053` revokes PUBLIC/anon EXECUTE on these and scopes PUBLIC-role policies to authenticated;
  authenticated keeps EXECUTE for RLS and Studio RPCs.
- `app_private` schema USAGE stays granted to anon/authenticated because the two
  `security_invoker` views call `app_private.course_enrollment_count` and read
  `app_private.course_like_totals`. `0052` no longer revokes USAGE (it would break the catalog).
- `push_devices` is server-only: RLS on, no client policies, no client grants; registration and
  revocation are SECURITY DEFINER RPCs bound to `auth.uid()`.
- `final_answer_options` RLS is enabled; learners see zero rows and answer keys remain
  SECURITY DEFINER-RPC only. `0051` makes that explicit on fresh installs.
- `0053` revokes PUBLIC/anon EXECUTE on the 25 helpers/RPCs that were still anon-executable
  (20 SECURITY DEFINER) and scopes PUBLIC-role policies to authenticated; the remaining 61
  authenticated-executable SECURITY DEFINER routines were re-audited 2026-12-13
  contract-by-contract against mobile `src/`, QA scripts, the web repo, RLS policy expressions
  and migration bodies (`scripts/db/analyze-definer-hardening.cjs` -> `contract-table.json`):
  every one is pinned with `search_path` hosted AND locally, and exactly one has zero callers
  anywhere — `admin_assign_course_owner(text, uuid)`. `0060` revokes its authenticated EXECUTE
  (single-statement GRANT rollback documented in the file) and adds a catalog-guarded
  search_path pin sweep that is a verified no-op on today's state. No security_invoker
  conversions: the api_*/revision contracts intentionally read RLS-hidden rows/columns; the
  11 policy-referenced helpers stay definer to avoid RLS recursion.
- Docker-free hosted backup paths (2026-12-13, real probes): `supabase db dump` NOT_AVAILABLE
  (Docker absent); direct `pg_dump` NOT_AVAILABLE — the verified portable PostgreSQL 17.12
  binaries exist but `scripts/db/preflight-hosted-connection.py` exits 2
  (`BLOCKED: Windows generic credential BEUN Academy:database-backup is absent`; the user must
  store the session-pooler password in Windows Credential Manager); Management API NOT_AVAILABLE
  (`SUPABASE_ACCESS_TOKEN` unset). The live read-only path is the Supabase MCP `execute_sql`
  connector (ledger re-probe: 30 rows / `20261206132044`), sufficient for a schema-definition +
  grants + row-count restore point before any approved apply, not for byte-accurate restore.
- Remaining external items: hosted leaked-password protection (plan), edge function/SMTP,
  Firebase/EAS push credentials, production signing, physical-device smoke.

## Role authorization and instructor ownership (prepared, 2026-12-08)

- Public registration always creates `role='user'`; the client cannot self-assign instructor or
  admin. `guard_profile_role` blocks role changes from client roles, and the new admin RPCs verify
  `is_admin(auth.uid())` server-side and require `account_status='active'`.
- `is_content_manager` includes instructors but grants no global write: course/module/lesson/block/
  asset policies are scoped by `owner_id` / parent-course ownership (`can_edit_course`,
  `can_edit_module`, `can_edit_lesson`). Admins retain full write.
- Publishing is admin-only (`guard_course_publish` trigger + `admin_review_course`); instructors may
  only set `review_status='submitted'` for their own unpublished course.
- Role changes, status changes, ownership assignment, review decisions and invitation sends write
  `audit_events` (admin-read only).
- Invitation delivery uses a Deno Edge Function with the service-role key held only in the function
  environment; the mobile app never receives it. The function is not deployed and requires approval.
- Foreign keys, partial unique indexes (`pending` invitation per email) and ownership indexes were
  added additively. Migration 0035 is applied in the hosted schema but has no ledger row (repair is
  queued); all client-side guards remain defense-in-depth, not a substitute for RLS.
