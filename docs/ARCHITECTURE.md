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

- Product roles: `user`, `instructor`, `admin` (`src/contracts/models.ts`). Hosted legacy values
  `creator`/`moderator` are normalized to `instructor` at the repository boundary.
- Capabilities live in `src/features/auth/domain/permissions.ts`; UI guards use
  `hasCapability` / `canAccessStudio`, and the server remains authoritative.
- Workspace routing: `resolveWorkspaceRoute(role)` → `/studio` for instructor/admin,
  `/(tabs)/home` for users. Entry router, password login, MFA, provider sign-in and registration
  share this decision.
- Studio: `/studio` layout admits instructor/admin via profile role; repository `requireStudioRole`
  rejects users. Draft inserts stamp `owner_id` + `review_status='draft'`; instructors submit for
  review (`instructor_submit_review`), publishing stays admin-only (RLS trigger + admin RPCs).
- Admin directory: `/studio/instructors` → `InstructorAdminRepository` → admin RPCs
  (`admin_list_instructors`, `admin_promote_instructor`, `admin_revoke_instructor`,
  `admin_set_account_status`) and `instructor_invitations` (RLS admin-only). Invitation email is an
  Edge Function (`supabase/functions/admin-invite-instructor`) that is prepared but not deployed.
- Migration `0035_role_architecture_instructor_workspaces.sql` is additive and not applied to hosted.

## Guest mode removal

`AuthGateStatus` no longer contains `guest`; `GUEST` auth state, `isGuest`, `enterGuestMode` and the
public catalog bypass were deleted. `AuthSceneLayout` only renders public root scenes (`index`,
`(auth)`, `session-expired`) and `/legal/*`; every other route shows the auth boundary until a
verified session exists. Deep links to protected routes remember a safe return path and open login.
