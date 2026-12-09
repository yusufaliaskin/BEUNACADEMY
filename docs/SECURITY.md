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
  added additively. Migration 0035 is not applied; all client-side guards remain defense-in-depth,
  not a substitute for RLS.
