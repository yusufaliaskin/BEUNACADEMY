# Architecture

## Layers

- `src/app` — Expo Router file routes (auth, tabs, course, lesson, quiz/final/practice, profile,
  settings, notifications, legal, studio).
- `src/features/<domain>/ui` — screen components; data access never lives in screens.
- `src/features/<domain>/data` — Supabase repositories (queries, mutations, RPC calls).
- `src/features/<domain>/hooks` — React Query hooks and feature state.
- `src/services` — integration container, account scope, Supabase client, auth PKCE, device
  capabilities, permissions, push registration, widget sync, error mapping.
- `src/providers` — root providers: theme, auth gate, app services, app lock, updates, legal,
  course likes, push bridge, widget sync.
- `src/design-system` — tokens, primitives, navigation, layout, motion.
- `modules/beun-widgets` — local Expo module (Kotlin AppWidgets + JS bridge).
- `modules/beun-liquid-glass` — local Expo module (native glass fallback).
- `plugins/` — config plugins that make native identity reproducible by `expo prebuild`.

## Runtime composition

`RootLayout → RootProviders (Gesture/SafeArea/Theme/ErrorBoundary/AppLock/Update/AuthGate/
QueryClient/AppServices) → ThemedRootStack → routes`.
Insets come from `SafeAreaProvider`; the tab shell owns the five-tab contract.

## Data and state

Hosted Supabase is the only authority. Repositories use RLS-scoped reads and authorized RPCs for
writes. TanStack Query keys are account-scoped (`['account', accountId, ...]`); account transitions
abort in-flight work, purge private cache and invalidate lesson-context memoization.

## Session

One memoized Supabase client (PKCE, SecureStore chunked adapter, auto-refresh via AppState).
Restore refreshes near expiry, falls back to a non-secret identity snapshot on transport failure,
and clears it only on real revocation. Offline identity is never authorization: mutations still
require a valid JWT and server permission.

## Native integration

- Push: Expo Push transport, channels, tap route allowlist, silent registration, logout revoke.
- Widgets: JS writes a minimal app-private snapshot; Kotlin RemoteViews render four widgets and
  deep-link back through `beunacademy://`.
- Permissions: one manager with real OS status, just-in-time prompts and settings fallback.
- Manifest/permissions/identity are produced by `app.config.ts` + config plugins; `android/` is
  generated and must not become the source of truth.


## Role and workspace architecture (0.1.2, 2026-12-08)

- Product roles: `user`, `instructor`, `admin` (`src/contracts/models.ts`). Instructor
  capability requires explicit assignment. Legacy role values retain learner access in the app.
- Capabilities live in `src/features/auth/domain/permissions.ts`; UI guards use
  `hasCapability` / `canAccessStudio`, and the server remains authoritative.
- Workspace routing: `resolveWorkspaceRoute(role)` → `/studio` for instructor/admin,
  `/(tabs)/home` for users. Entry router, password login, MFA, provider sign-in and registration
  share this decision.
- Studio uses the account-scoped profile to mount an instructor or admin dashboard. The
  layout protects role-only routes. The repository and RPCs enforce role, active account,
  ownership or assignment. Drafts pass through a versioned review before admin publication.
- Admin directory: `/studio/instructors` → `InstructorAdminRepository` → admin RPCs
  (`admin_list_instructors`, `admin_promote_instructor`, `admin_revoke_instructor`,
  `admin_set_account_status`) and `instructor_invitations` (RLS admin-only). Invitation email is an
  Edge Function (`supabase/functions/admin-invite-instructor`) that is prepared but not deployed.
- Migration 0035 is present in hosted. Migrations 0037–0045 are local and require approval to apply.

## Content revisions and publication (2026-12-09)

- A published course is edited through a standalone `course_revisions` snapshot created by the
  course editor (`api_get_or_create_course_revision_draft`). The live catalog and enrolled
  learners keep reading the published rows until an admin publishes.
- The draft editor (`CourseRevisionScreen` + `CourseRevisionEditor`) edits the snapshot only:
  course metadata, modules/lessons (add, rename, reorder, move, remove), blocks, cover, video
  assets, quizzes/questions/options, finals and mini projects.
- Review is a fixed state machine (`draft → submitted → approved | changes_requested`); only an
  admin approves and publishes, with an expected-timestamp conflict check.
- `0045` publishes the whole snapshot atomically (`api_publish_course_revision`): course row,
  curriculum topology, blocks/assets, assessments and projects, then runs the shared publication
  validation. Removals carrying learner progress, notes, bookmarks, attempts or project progress
  are rejected and the transaction rolls back; assessment content edits bump only that
  assessment version so stored attempts keep their original version.
- `api_get_course_revision` returns the live snapshot next to the draft so the review screen can
  show a concrete change summary.

## Guest mode removal

`AuthGateStatus` no longer contains `guest`; `GUEST` auth state, `isGuest`, `enterGuestMode` and the
public catalog bypass were deleted. `AuthSceneLayout` only renders public root scenes (`index`,
`(auth)`, `session-expired`) and `/legal/*`; every other route shows the auth boundary until a
verified session exists. Deep links to protected routes remember a safe return path and open login.
