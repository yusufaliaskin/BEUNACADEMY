# V16 Changelog

## Identity

- Display name is `BEÜN Academy` in Expo config, Android resources and the internal QA manifest
  override. Package identity unchanged (`dev.beun.academy`, QA `.qa`).
- Version 1.1.0, versionCode 2 (upgrade over the previous QA APK), internal suffix `-qa.v16`.
- New adaptive foreground inside the launcher safe zone, legacy + round launcher icons, Android 13
  monochrome layer, notification icon, WebP densities.
- Launcher shortcuts (explore, continue, my-learning, saved) and stable `beunacademy://` links.

## Auth

- Proactive token refresh near expiry; offline identity snapshot without tokens; revocation-only
  logout; foreground revalidation; logout-time push revocation.
- New tests: session cache (4) and restore paths (6).

## Splash and navigation

- BrandIntro unmount no longer depends on an animation callback; AppState cleanup and bounded
  timers. Native splash 3 s watchdog. Index slow-restore recovery UI.
- Android tab bar is never unmounted on keyboard events; haptic feedback on tab change.

## Permissions and notifications

- Central permission manager (8 states) and Settings → İzinler ve Cihaz.
- Notification channels, foreground presentation, validated tap routing, silent token
  registration pipeline, `push_devices` migration prepared.

## Widgets

- Four real Android AppWidgets with real cached data, pin requests and Settings → Widgetlar.

## Build

- Standalone internal QA APK with embedded Hermes bundle, four widget receivers, shortcuts,
  minimal permission set and unchanged debug signing certificate.
