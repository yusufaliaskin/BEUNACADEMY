# V16 Build and Release

## Toolchain

- Expo SDK 58, React Native 0.88, Hermes, new architecture, arm64-v8a test ABI.
- JDK 17 (`%LOCALAPPDATA%\AXON-Tools\jdk-17`), Android SDK build-tools 37.0.0,
  CMake 3.31.6 with `expo.android.cmakeObjectPathMax=250` (spaced-path fix).
- `edgeToEdgeEnabled=true`, minSdk 24, target/compile SDK 37.

## Command

```bash
cd android
EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_DISTRIBUTION_CHANNEL=internal \
  ./gradlew assembleInternal --no-daemon
```

Result: `android/app/build/outputs/apk/internal/app-internal.apk` (standalone, embedded Hermes
bundle, no Metro dependency).

## Identity and signing

- Package: `dev.beun.academy.qa` (internal suffix), label `BEÜN Academy`.
- versionCode 2, versionName `1.1.0-qa.v16` — monotonic update over the previous QA APK.
- Signed with the same debug certificate as the previous QA build
  (`fac61745…033b9c`), so `adb install -r` keeps app data and the session.
- This is not production signing. The release variant remains guarded and aborts without a real
  keystore.

## Verification

`node scripts/e2e/v16-package.cjs` derives every field from the APK (aapt2 + apksigner), fails
closed on any mismatch, copies the artifact to `artifacts/v16/apk/`, and writes
`verification.json`, `manifest.json` and `SHA256SUMS.txt`.

`node scripts/e2e/v16-archive.cjs` builds the readiness ZIP with Python `zipfile` (PowerShell
Compress-Archive is unreliable on the spaced staging path) and rejects secrets/logs.

## Final artifact

- `artifacts/v16/apk/BEUN-Academy-V16-QA.apk`
- SHA-256 `24813e951bca7d3866d4ee87dea18690d46e3d6441cc39c8e1d400fe32454317`
- 38,904,219 bytes
- Desktop copy: `C:\Users\yusuf\Desktop\BEUN-Academy-V16-QA.apk`
