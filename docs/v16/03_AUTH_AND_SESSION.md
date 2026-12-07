# V16 Auth and Session

## Storage

- Single memoized Supabase client (`getSupabaseClient`) with `persistSession`, `autoRefreshToken`,
  PKCE, `detectSessionInUrl: false`.
- Native tokens live in `expo-secure-store` through a chunked adapter (1800-byte UTF-8 chunks,
  manifest written last). Web uses localStorage.
- SecureStore is excluded from Android backup through the existing config plugin.
- A separate, non-secret identity snapshot (`beun.auth.last_session.v1`) stores only user id,
  email/profile timestamps, providers and expiry. It never stores access/refresh tokens.

## Restore algorithm

1. `getSession()` from the persisted Supabase session.
2. No session → clear identity snapshot, unauthenticated.
3. Session present but within 90 s of expiry → `refreshSession()`.
4. Refresh success → persist rotated identity.
5. Refresh failure with a transport error → return the cached identity with
   `isOfflineCached: true` (OFFLINE_RESTORED), never a fake logout.
6. Refresh failure with a real auth error → clear snapshot, unauthenticated.
7. Foreground return with an offline-restored identity → revalidate and replace it.

Logout revokes the push installation while the JWT is still valid, clears the cached identity,
then signs out. Account switching is guarded by the existing account epoch and query-cache purge.

## Evidence

- `__tests__/features/auth-session-restore.test.ts` (6 cases).
- `__tests__/services/session-cache.test.ts` (4 cases).
- Full Jest: 77 suites / 465 tests PASS.
- Physical lifecycle tests (process death, reboot, APK update): NOT_RUN_DEVICE.
