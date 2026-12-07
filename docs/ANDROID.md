# Android

## Identity

- Display name: `BEÜN Academy`.
- Production package: `dev.beun.academy`. Internal test suffix `.qa` (same debug certificate for
  in-place test updates).
- Current version: 0.1.2, versionCode 3. Internal test builds keep the canonical versionName.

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

## Signing

Internal test APK uses the debug certificate; it is **not** a production release. Production
keystore must be created/approved by the user, kept outside the repo, and reused for future GitHub
updates.
