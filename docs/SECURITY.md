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
