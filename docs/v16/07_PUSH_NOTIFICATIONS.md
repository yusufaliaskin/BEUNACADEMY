# V16 Push Notifications

## Implemented

- Expo Push transport (no second database, no Firestore).
- Android channels: announcements, course-updates, study-reminders, support, account-security.
- Foreground presentation handler (banner + list + sound, no badge writes).
- Tap routing: payload `href` passes the existing route allowlist, then opens only when
  authenticated; otherwise the path is remembered and login is shown. No raw URL is trusted.
- Silent device registration: only when permission is already GRANTED and an Expo project id
  exists. Startup never prompts.
- Installation id is generated with `expo-crypto` and stored in SecureStore.
- Registration/revocation use SECURITY DEFINER RPCs bound to `auth.uid()`.
- Logout revokes the installation before the JWT is cleared.
- Migration prepared: `supabase/migrations/v16_push_devices.sql`
  (`push_devices`, unique installation, RLS with no client policies, `register_push_device`,
  `revoke_push_device`).

## External blockers

- FCM/Expo push credentials and `google-services.json` for `dev.beun.academy.qa` are not present:
  `BLOCKED_EXTERNAL`.
- Expo project id is not configured (`EXPO_PUBLIC_EAS_PROJECT_ID` / `extra.eas.projectId`):
  registration returns `not_configured` honestly.
- Hosted migration apply is pending user approval per V16 and AGENTS.md.
- Delivery tests (foreground/background/terminated/tap): NOT_RUN_DEVICE / BLOCKED_EXTERNAL.

No local-notification success is reported as remote push success.
