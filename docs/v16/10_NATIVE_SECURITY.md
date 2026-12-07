# V16 Native Security

## Manifest review

- `MainActivity` is exported only for launcher + deep links (required). No other activity exported.
- App widget receivers are `android:exported="false"` and only listen to `APPWIDGET_UPDATE`.
- Deep-link schemes: variant scheme (`beunacademy-qa` / `beunacademy-dev`) plus stable
  `beunacademy` for widgets. All payload routes pass `validateNotificationRoute`; widget paths are
  constructed by native code, never interpolated from OS-supplied input.
- Permissions removed from the merged manifest: RECORD_AUDIO, CAMERA, broad READ/WRITE storage,
  SYSTEM_ALERT_WINDOW (internal), and the ShortcutBadger launcher-permission set. Retained:
  INTERNET, ACCESS_NETWORK_STATE, POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED, WAKE_LOCK, VIBRATE,
  USE_BIOMETRIC/USE_FINGERPRINT, FCM receive.
- Cleartext traffic is not enabled. Production debugging is not enabled.

## Storage

- Access/refresh tokens: `expo-secure-store` (Android Keystore-backed), chunked above 1800 bytes,
  crash-safe manifest ordering, backup-excluded.
- Offline identity snapshot: user id/profile timestamps only, no tokens, backup-excluded.
- Widget snapshot: course/lesson titles and counters only, app-private SharedPreferences,
  backup-excluded, cleared on logout and account switch.
- Push installation id: SecureStore; token itself stored only server-side.

## Server

- Supabase remains the single authority. No client-side role checks are trusted.
- `push_devices`: RLS enabled, zero client policies, table grants revoked from clients;
  `register_push_device` / `revoke_push_device` are SECURITY DEFINER with `search_path` pinned and
  `auth.uid()` binding. Tokens are never returned to any client.
- Existing RLS, invoker views, fixed search paths, RPC authorization, atomic rate limits,
  assessment answer protection and published-only catalog are untouched.

## Known external items

- Leaked-password protection remains blocked by the hosted plan.
- Firebase server credentials are not present; no secret is embedded in the APK.
- Production signing and Play policy work require separate approval.
