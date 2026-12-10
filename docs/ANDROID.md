# Android

## Identity

- Display name: `BEÜN Academy`.
- Production package: `dev.beun.academy`. Internal test suffix `.qa` (same debug certificate for
  in-place test updates).
- Current version: 0.1.2, versionCode 8. Internal test builds keep the canonical versionName.

## Generated tree

`/android` is ignored and produced by `expo prebuild`. Persistent natives:

- `app.config.ts` — name, version/code, icons, adaptive/monochrome, notifications plugin,
  scheme, permissions/blocked permissions.
- `plugins/with-native-product.js` — shortcuts XML, shortcut labels, stable `beunacademy` scheme,
  notification icon/color meta-data.
- `plugins/with-internal-qa.js` — `.qa` variant, label override, QA scheme.
- `plugins/with-secure-store-backup.js` — backup exclusions (SecureStore + widget prefs).
- `plugins/with-release-signing.js` — release build fails without a real keystore.
- `modules/beun-widgets` — four AppWidget providers, layouts, renderer, Expo module.

## Build

```bash
EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_DISTRIBUTION_CHANNEL=internal \
  npx expo prebuild --platform android
cd android && ./gradlew assembleInternal
```

After a clean prebuild restore `android/gradle.properties`: `reactNativeArchitectures=arm64-v8a`,
`expo.android.cmakeObjectPathMax=250`, `android.cmakeVersion=3.31.6`. Build-tools 37, JDK 17.

## Verification

`aapt2 dump badging/resources`, `apksigner verify --print-certs`, embedded
`assets/index.android.bundle`, widget receivers, shortcuts, notification meta-data, permission
list, package/version/signing. `scripts/e2e/v16-package.cjs` performs fail-closed checks.

### Physical Android acceptance

Record the device and OS, viewport and font scale, navigation mode, package/version,
and artifact hash with each run. Mark each item `PASS`, `FAIL`, or `NOT_RUN_DEVICE`.

| Area | Exercise on device |
| --- | --- |
| Startup and authentication | Cold launch, splash, sign-in, session restoration, expiry, sign-out |
| Navigation and gestures | Five tabs, back gesture, nested studio, sheets, momentum scroll, split/tablet layout where supported |
| Layout and visual | Gesture and three-button navigation bars, keyboard resize, safe areas, Light/Dark, Liquid Glass |
| Video | Start, pause, seek, rate, background/resume, slow/offline retry, cleanup after navigation |
| Accessibility | TalkBack order and announcements, focused controls, large font, reduced animation |
| Notifications | Permission denied/granted, known test deep link, delivery when credentials and device are available |
| Performance | Repeat navigation/video; profile frame timing, memory after leaving video, and prolonged thermal/battery behavior |

An already installed QA artifact is useful for its own source checkpoint. Record
its provenance before attributing any result to current source. Kotlin compilation
validates sources. Current native runtime behavior requires a matching artifact and device.

## Signing

Internal test APK uses the debug certificate; it is **not** a production release. Production
keystore must be created/approved by the user, kept outside the repo, and reused for future GitHub
updates.
