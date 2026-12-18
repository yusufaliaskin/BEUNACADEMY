# Android

## Identity

- Display name: `BEUN Academy` (ASCII launcher label; official institutional Turkish text keeps
  `BEÜN`).
- Production package: `dev.beun.academy`. Internal test suffix `.qa` (same debug certificate for
  in-place test updates).
- Current version: 0.1.2, versionCode 9. Internal test builds keep the canonical versionName.

## Generated tree

`/android` is ignored and produced by `expo prebuild`. Persistent natives:

- `app.config.ts` — name, version/code, icons, adaptive/monochrome, notifications plugin,
  scheme, permissions/blocked permissions.
- `plugins/with-native-product.js` — shortcuts XML, shortcut labels, stable `beunacademy` scheme,
  notification icon/color meta-data.
- `plugins/with-internal-qa.js` — `.qa` variant, label override, QA scheme.
- `plugins/with-gradle-capacity.js` — persistent Gradle capacity/ABI/CMake properties
  (`workers.max=2`, `parallel=false`, JVM args, `reactNativeArchitectures` **derived from
  `scripts/android/native-abi-contract.json`**, `expo.android.cmakeObjectPathMax`,
  `android.cmakeVersion=3.31.6`). The plugin throws if the contract is empty, declares an unknown
  ABI, or is not `universal`.
- `plugins/with-secure-store-backup.js` — backup exclusions (SecureStore + widget prefs).
- `plugins/with-release-signing.js` — release build fails without a real keystore.
- `modules/beun-widgets` — four AppWidget providers, layouts, renderer, Expo module.

## Native ABI contract

`scripts/android/native-abi-contract.json` is the single source of truth for which ABIs an artifact
must carry. It is consumed by `plugins/with-gradle-capacity.js` (generated `gradle.properties`),
`scripts/android/build-internal-qa.ps1`, `scripts/android/verify-internal-qa.ps1`,
`scripts/release/verify-apk.cjs` (`BEUN_ABI_CONTRACT`), `scripts/release/apk_native_compat.py`
(`--contract`) and `scripts/release/generate-update-manifest.mjs`. Never duplicate the ABI list.

Packaging decision: **universal (one APK, four ABIs)**. The published update contract carries a
single `apkFileName`, `apkUrl`, `sha256` and `sizeBytes`
(`src/features/updates/domain/releaseManifest.ts`), so per-ABI splits cannot be expressed without a
schema change; `split` is supported by the inspector for that future case only.

Page alignment is per ABI, evidence-derived rather than blanket: `arm64-v8a`/`x86_64` require
16 KiB (PT_LOAD `p_align` >= 16384, `p_offset % align == p_vaddr % align`, ZIP data offset 16 KiB
aligned, entries STORED because `extractNativeLibs=false`); `armeabi-v7a`/`x86` require 4 KiB —
upstream ships those 32-bit libraries at `align=4096` (measured: 19 of 27 sampled 32-bit libraries
in the local Gradle cache) and they cannot load on a 16 KiB-page device at all. Unknown ABIs fall
back to the strictest rule.

### Measured lib → ABI matrix (V13-A02, no rebuild)

Source: `android/app/build/intermediates/{merged,stripped}_native_libs/internal/*` from the last
real Gradle build plus `artifacts/release/BEUN-Academy.apk`
(`python scripts/android/native-abi-matrix.py --json artifacts/v13-a02-20261213/measurements/native-abi-matrix.json`).

| ABI | libs merged | libs stripped | stripped bytes | present in reference APK |
| --- | --- | --- | --- | --- |
| armeabi-v7a | 15 | 15 | 11,022,248 | no |
| arm64-v8a | 26 | 26 | 22,782,344 | yes (26, all 16 KiB compliant) |
| x86 | 15 | 15 | 16,985,836 | no |
| x86_64 | 15 | 15 | 16,387,528 | no |

11 libraries exist **only** for arm64 in the on-disk graph because the last build was
arm64-only; a four-ABI build has to emit each of them per ABI:
`libappmodules`, `libexpo-modules-v2`, `libexpo-modules-worklets`, `libgesturehandler`,
`libreact_codegen_rngesturehandler_codegen`, `libreact_codegen_rnscreens`, `libreact_codegen_rnsvg`,
`libreact_codegen_safeareacontext`, `libreanimated`, `librnscreens`, `libworklets`
(6,892,056 B on arm64). The universal verifier fails closed if any of them is absent from a
contract ABI, so this cannot ship silently — `libraryAbiOverrides` stays `{}` on purpose.

## Build

```bash
EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_DISTRIBUTION_CHANNEL=internal \
  npx expo prebuild --platform android
cd android && ./gradlew assembleInternal
```

After any prebuild the capacity settings come from `plugins/with-gradle-capacity.js`:
`org.gradle.workers.max=2`, `org.gradle.parallel=false`, `org.gradle.jvmargs`,
`reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64` (from the ABI contract),
`expo.android.cmakeObjectPathMax=250`, `android.cmakeVersion=3.31.6`. Do not edit the generated
`android/gradle.properties` manually. Build-tools 37, JDK 17.

### Four-ABI QA build handoff (V13-A02)

```bash
# 0. from the repository root, no clean, no daemon
export EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_DISTRIBUTION_CHANNEL=internal
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/android/build-internal-qa.ps1 `
  -OutputDirectory artifacts/v13/android-qa
```

The script prebuilds, runs `assembleInternal` with `--no-daemon --max-workers=2` and
`-PreactNativeArchitectures=<contract>`, then calls `verify-internal-qa.ps1 -AbiContract
scripts/android/native-abi-contract.json`, which writes `APK-QA.json`, `ABI-VERDICT.json` and
`native-abi-report.json` and throws unless every contract ABI is present with its core libraries and
correct per-ABI page alignment. Publish afterwards with:

```bash
node scripts/release/generate-update-manifest.mjs --apk <qa.apk> --out <new dated dir> \
  --min-supported-version-code <n>
npx tsx scripts/release/validate-update-manifest.mts <dir>/update-manifest.json
```

Wall time: the previous arm64-only `assembleInternal` took 12 m 43 s; four ABIs multiplies only the
CMake/NDK pass for the 11 locally built libraries (see matrix above), so budget **25–40 minutes**
on this machine with `--max-workers=2` and no cache eviction. Expected APK size is
**83.4 MB measured floor / ~104 MB upper bound** (non-native stored payload 16,262,795 B plus the
per-ABI stripped library bytes; upper bound prices the 11 locally built libraries at their arm64
size for three more ABIs). Source: `artifacts/v13-a02-20261213/measurements/native-abi-matrix.json`.

## APK size analysis (P07, 2026-12-14, read-only over the preserved artifacts)

Measured with `unzip -l` on `artifacts/v13qa-20261213/android-qa/BEUN-Academy-QA.apk`
(102,908,399 B on disk; 109,104,903 B uncompressed across 1,313 entries). No build was run and no
artifact was modified.

| Payload (uncompressed) | Bytes | Share |
|---|---|---|
| Native libraries, 4 ABIs | 85,657,440 | 78.5 % |
| `classes.dex` | 8,677,796 | 8.0 % |
| `assets/index.android.bundle` | 6,999,580 | 6.4 % |
| `res/*.ttf` (20 icon fonts) | 4,080,156 | 3.7 % |
| Rest of `res/` | 2,005,895 | 1.8 % |
| Other (`org/apache`, misc.) | 1,644,013 | 1.5 % |
| `META-INF` | 33,084 | 0.03 % |

Per ABI: `x86` 23,823,752 · `x86_64` 23,466,440 · `arm64-v8a` 22,782,344 · `armeabi-v7a` 15,584,904.
Largest single libraries are `libreactnative.so` (7,536,760 / 7,257,672 / 7,048,592 / 4,980,904) and
`libhermesvm.so` (3,270,440 / 2,832,176 / 2,705,536 / 1,883,936).

The 39.4 MB → 102.9 MB step is **architecture breadth, not a regression**: the preserved
`artifacts/release/BEUN-Academy.apk` (39,401,812 B) carries `arm64-v8a` only, and its Java/JS payloads are
the same size (`classes.dex` 8,676,284, bundle 6,989,872). This also lands 1.1 % under the documented
~104 MB ceiling and above the 83.4 MB measured floor.

Levers, in value order:

1. **Per-ABI artifact set instead of one universal APK** → arm64 delivery is ~39.4 MB as already measured.
   The update runtime validates device ABI, `minSdk`, package id, `versionCode`, SHA-256 and byte size
   before firing the installer, so a per-ABI manifest fits the existing contract. Needs approval because
   it changes the distribution shape and requires four compiled, separately verified artifacts — the
   four-architecture proof stays real either way, nothing is silently dropped.
2. **Stop bundling unused icon fonts** → the app imports exactly one family, `Ionicons`
   (`src/design-system/primitives/Icon.tsx:3`), yet 20 vector-icon fonts ship; `res/CU.ttf` matches
   `node_modules/@expo/vector-icons/.../Fonts/Ionicons.ttf` at 389,724 B, so ~3,690,432 B is dead weight
   per universal build. No feature depends on the other 19.
3. **Resource shrinking is currently off** → `android/app/build.gradle:116` defaults
   `android.enableShrinkResourcesInReleaseBuilds` to `false` and the property is unset in
   `android/gradle.properties`, while `android.enableMinifyInReleaseBuilds=true` (line 33) means R8 is
   already active. Turning shrinking on is *not* free in React Native (resources reached only through
   reflection or runtime names get stripped), so it needs a build plus a real launch verification, not a
   flag flip.

Already satisfied, so not levers: Hermes (`android/gradle.properties:49`), PNG crunching default on,
16 KiB alignment and the 26-libraries-per-ABI contract check.

## Four-ABI rebuild after the font fix (V14.2, 2026-12-14, measured)

`artifacts/v14-1-font-20261214/android-qa/BEUN-Academy-QA.apk`, built with the same
`build-internal-qa.ps1` command; `BUILD SUCCESSFUL in 8m 58s`, `build-exit=0`. The preserved baseline
in `artifacts/v13qa-20261213/` (102,908,399 B) was not modified — both artifacts exist side by side.

| Fact | Measured value | Evidence |
|---|---|---|
| Size | 100,732,883 B, **−2,175,516 B (−2.11 %)** vs baseline | file stat |
| Delta attribution | `res/fonts` −1,826,972 · bundle −344,540 · `resources.arsc` −2,292 · zip overhead −1,712 | `unzip -v` per-entry sums; adds up exactly |
| SHA-256 | `a0998f96b2944230059a19f6e1b8eb4a928a7b7918c3c5b8bf63e0049de965b1` | `SHA256SUMS.txt` |
| Package / version | `dev.beun.academy.qa` · 0.1.2 · versionCode 9 | `aapt2 dump xmltree` + `APK-QA.json` |
| Signing | certificate `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` = **Android Debug**, V2 verified | `APK-QA.json` |
| Build kind | `assembleInternal`, and the manifest carries **no `android:debuggable` attribute** → not debuggable. Internal QA only; explicitly **not** a production release | `aapt2 dump xmltree` |
| ABI breadth | 4/4 PASS, 26 libraries per ABI, 0 missing / 0 unexpected | `ABI-VERDICT.json` |
| 16 KB pages | 26/26 ELF libraries page-aligned in all four ABIs, 0 errors, 0 warnings | `native-abi-report.json` |
| Icon fonts | 19 → 1 `@expo/vector-icons` font: `res/CU.ttf` is byte-identical to `Ionicons.ttf` (389,724 B, SHA-256 match); the other 18 sets are gone | extracted from the APK |
| Remaining font | `res/RV.ttf` = **Roboto Medium** (3,316 B) from its `name` table — not an icon set, unchanged from the baseline | extracted from the APK |
| JS bundle | `assets/index.android.bundle` 6,999,580 → 6,655,040 B (stored, uncompressed in the zip) | `unzip -v` |
| Provenance | compiled from the tree at `9cb534c`; the later commits `d1c5232`/`d04fc09` touched only `scripts/db`, `supabase/ROLLOUT_MANIFEST.md` and `docs/`, so all shipped code equals HEAD | `git show --name-only` |
| Provenance caveat | the V14.2 invitation error-mapping edit in `src/features/studio/data/instructorAdminRepository.ts` postdates this APK and is **not** inside it; it is unverified on-device until the next rebuild | `git diff --name-only` vs artifact mtime |

### Resource shrinking decision (not applied, with the measured reason)

After the font fix the categories `shrinkResources` could touch are `res/images` (1,539,515 B
compressed, 364 entries), `res/xml` (194,106 B, 579 entries) and part of `resources.arsc` (1,278,120 B)
— an upper bound of 2.86 MB (2.84 % of the artifact), realistically far less. 85,657,440 B is per-ABI
native library payload that the four-ABI contract requires keeping, and `app.config.ts:169` feeds the
notification icon to the config plugin from `res/`. `shrinkResources` needs a full rebuild plus launch
verification, and this session has no device attached (`NOT_RUN_DEVICE`), so the residual risk of
stripping a resource referenced by name cannot be closed. R8 is already active for this variant, so
that optimization was not re-applied. Decision: **leave it off**; revisit only with a connected device
and an explicit size target.

## Update manifest publication contract

`scripts/release/update-manifest-build.cjs` (pure, covered by
`__tests__/native/update-manifest-publication.test.ts`) is shared by the publisher and Jest:

- The APK asset is copied to `BEUN-Academy-v<versionName>.apk`. The client only recognises that
  pattern and requires `manifest.apkFileName === asset.name`, so a fixed `BEUN-Academy.apk` yields a
  release that no installed app ever offers (this was the state of `artifacts/release/` on 2026-12-13).
- `parseBadging` accepts both aapt spellings: build-tools r37 prints `minSdkVersion:'24'`, older
  aapt printed `sdkVersion:'24'`. The old single-spelling regex made metadata extraction fail on
  real r37 output ("Could not read APK metadata").
- Channel is `internal-test` for a `.qa` package and `stable` otherwise; the strict client schema now
  parses both plus the informational `releaseNotesUrl`, `apkUrl`, `internalTestPackage` keys. Only a
  `stable` manifest whose `packageName` equals the running app is ever offered for install
  (`src/features/updates/providers/UpdateProvider.tsx`).
- A **stable** release signed with the debug certificate is refused: `signingConfigs.debug` uses
  `android/app/debug.keystore`, whose fingerprint the publisher resolves with `keytool` at runtime
  (proven against `artifacts/release/BEUN-Academy.apk`, signer `fac61745…033b9c` = that keystore).
  Publishing such an APK would be rejected by Android at install because the installed production app
  carries the release key. There is no override flag; use `--channel internal-test`.
- `supportedAbis` is cross-checked against the contract: a stable mismatch throws, an internal-test
  mismatch is surfaced as a warning while keeping the archive's real ABI list.
- `minimumSupportedVersionCode` (mandatory-update floor) and `targetSdk` are emitted when known and
  validated against `versionCode`.

Signer rotation stays a documented fail-closed limitation: a manifest that declares
`signingCertSha256` must have it appear in the inspected certificate set
(`isSigningCertificateTrusted`), so rotating the release key requires publishing a new release; a
legacy manifest without that field is treated permissively.

## Verification

`aapt2 dump badging/resources`, `apksigner verify --print-certs`, embedded
`assets/index.android.bundle`, widget receivers, shortcuts, notification meta-data, permission
list, package/version/signing. `scripts/release/verify-apk.cjs` performs fail-closed checks.

### Four-ABI internal QA rebuild (2026-12-13, build `artifacts/v13qa-20261213/`)

Fresh artifact `BEUN-Academy-QA.apk` — 102,908,399 B, SHA-256 `0e73fb605582eab1e527889adcd677315bc62f37792aa17013c41eab9aa9288e`:
`dev.beun.academy.qa`, versionCode **9**, versionName 0.1.2, minSdk 24, targetSdk 36, `debuggable=false`,
1,313 archive entries, 109,104,903 B uncompressed, `armeabi-v7a`/`arm64-v8a`/`x86`/`x86_64` at 26 core
libraries each, every ABI `PASS` in `ABI-VERDICT.json`, ZIP 16 KiB + per-ABI ELF page alignment verified.

- Signer: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` = **Android Debug certificate**.
  `verification/verification.json` records `artifactKind: internal-qa-debug` and
  `productionSigningVerified: false`; this artifact is NOT a production release and must not be presented as one.
- Bundle freshness: embedded `assets/index.android.bundle` is 6,999,580 B against 6,989,872 B in the
  versionCode-8 artifact, so the forced bundle clean provably re-ran the bundler instead of reusing the
  Gradle `UP-TO-DATE` output. Whole-archive hash also differs from the preserved `97dac66f…f73afae4` QA APK.
- Size budget: 102,908,399 B landed inside the predicted band (83.4 MB measured floor, ~104 MB ceiling),
  Hermes runtime 6,999,580 B of the payload; the four-ABI cost is native libraries only.
- Provenance: built from commit `5b7971b` plus the uncommitted working tree of this wave (113 modified and
  21 untracked paths at build time). The APK carries no embedded git identity.
- NOT_RUN_DEVICE: startup time, CPU, RAM, GPU, battery and vendor-behaviour figures require a physical
  Android device; none was available, so no runtime number below or above is claimed.

### Measured artifact facts (2026-12-13, no rebuild)

Reference artifact `artifacts/release/BEUN-Academy.apk` (39,401,812 B, SHA-256 `97dac66f…f73afae4`):
`dev.beun.academy.qa`, versionCode 8, versionName 0.1.2, minSdk 24, targetSdk 36, debug certificate,
1,235 archive entries, 46,218,563 B uncompressed, arm64-v8a only (26 libraries, 22,782,344 B).

- JS payload: `assets/index.android.bundle` = 6,989,872 B (17.74 % of the APK), Hermes bytecode.
  Source: `android/app/build/generated/assets/react/internal/index.android.bundle` + APK entry.
- Startup module graph: **2,492 Metro modules** (402 first-party, 2,090 under `node_modules`,
  80 distinct npm packages), 11,334,530 B of sources with 2,402,735 B first-party. Largest:
  `react-native` 461, `expo-router` 408, `react-native-reanimated` 270, `gesture-handler` 153,
  `react-native-svg` 112, `zod` 94. Largest single modules: `ReactFabric-prod.js` 404,157 B,
  `GoTrueClient.js` 281,357 B, `src/localization/en.ts` 91,104 B.
  Source: `android/app/build/generated/sourcemaps/react/internal/index.android.bundle.map`
  (`artifacts/v13-a02-20261213/measurements/bundle-modules.json`). There is no runtime splitting in
  this bundle, so every module is parsed at startup.
- Merged manifest `android/app/build/intermediates/merged_manifests/internal/processInternalManifest/AndroidManifest.xml`:
  **10 permissions** (INTERNET, ACCESS_NETWORK_STATE, POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED,
  USE_BIOMETRIC, USE_FINGERPRINT, VIBRATE, WAKE_LOCK, `com.google.android.c2dm.permission.RECEIVE`,
  `dev.beun.academy.qa.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`), **3 exported components of 27**
  (`MainActivity`, `FirebaseInstanceIdReceiver`, `ProfileInstallReceiver`), 0 exported services and
  0 exported providers, `extractNativeLibs=false`, `allowBackup=true` with SecureStore backup and
  data-extraction rules. Source: `artifacts/v13-a02-20261213/measurements/manifest-exports.txt`.
  `REQUEST_INSTALL_PACKAGES` is absent by design: `plugins/with-internal-qa.js` removes it and
  `isInAppApkUpdateSupported(channel)` gates the flow (`internal` channel → store-managed updates).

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
updates. Until that keystore exists, production signing is `BLOCKED_EXTERNAL` and the only honest
artifact is an internal QA APK.

## In-app update runtime guarantees

`src/features/updates/**` enforces, in order: HTTPS `github.com/.../releases/download/` URL,
manifest passes the strict `ReleaseManifestSchema`, `apkFileName` equals the advertised asset,
`sizeBytes` equals the asset size, `packageName` and `channel: stable` match the running install,
`versionCode` strictly greater (mandatory when below `minimumSupportedVersionCode`), bounded download
(stall watchdog 30 s that only resets on changed progress bytes, 1 retry, cancellable), SHA-256 + size
re-verification through `modules/beun-apk-inspector`, then pre-install inspection rejects wrong
signing certificate, signature different from the installed app, wrong package, mismatched
versionCode, incompatible minSdk and incompatible device ABI before the installer intent is fired.
Integrity failures are never retried; only `DOWNLOAD_FAILED`/`DOWNLOAD_TIMEOUT` are. Session and
Supabase-backed user data survive because the update is an in-place install of the same package with
the same signer. Coverage: `__tests__/native/update-release-gate.test.ts`,
`__tests__/native/update-manifest-publication.test.ts`, `__tests__/updates/`.

Device-dependent behavior (installer sheet, 16 KiB-page runtime loading, four-ABI install on
armv7/x86 hardware) is `NOT_RUN_DEVICE`: `adb devices -l` was empty for this wave.
