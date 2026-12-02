# P00 Architecture & Toolchain Decisions — Beün Academy

**Status:** Locked at P00 Bootstrap V5 (2026-11-26)
**Expo SDK:** `~58.1.0` (`react-native@0.88.1`, `react@19.3.0`, `typescript@~6.0.3`)
**Package Manager:** `npm` only (`package-lock.json` is the single lockfile)

---

## 1. Selected Stack & Core Dependencies
All Expo modules were resolved via `npx expo install` against Expo SDK 58 (`~58.1.0`) and verified with `npx expo install --check` and `npx expo-doctor`:
- **Routing:** `expo-router@~58.0.33` (root: `./src/app`, typed routes enabled)
- **Navigation & Gestures:** `react-native-safe-area-context@~5.11.1`, `react-native-screens@~4.30.1`, `react-native-gesture-handler@~3.3.0`, `react-native-reanimated@4.7.1`, `react-native-worklets@0.13.0`
- **Storage & Security:** `expo-sqlite@~58.0.18`, `expo-secure-store@~58.0.3`
- **Backend & State:** `@supabase/supabase-js@^2.119.2`, `@tanstack/react-query@^5.108.4`, `zod@^4.6.7`
- **Media, Fonts & Locale:** `expo-video@~58.0.14`, `expo-font@~58.0.12`, `expo-localization@~58.0.5`
- **Dev Client & Testing:** `expo-dev-client@~58.0.22`, `jest@~30.5.2`, `jest-expo@~58.0.16`, `@testing-library/react-native@^14.1.0`
- **Explicitly Excluded:** `expo-blur` / `BlurView` is NOT installed (iOS uses system Liquid Glass, Android uses native AGSL/RuntimeShader refraction + opaque fallback per `AGENTS.md`).

---

## 2. ADR-001: CNG (Continuous Native Generation) + Dev Client Strategy
- **Decision:** Use **Expo CNG** (`app.config.ts` + config plugins + `expo-dev-client`) as the primary native workflow, with local Expo Modules (`modules/beun-liquid-glass/`) for platform-specific native glass/refraction in F2.
- **Rationale:**
  - Keeps `/android` and `/ios` gitignored and reproducible from `app.config.ts`.
  - `expo-dev-client` supports custom native code (`modules/beun-liquid-glass/`, `expo-sqlite`, `react-native-reanimated`) without committing generated Gradle/Xcode projects prematurely.
  - **Guardrail:** If any manual native edits are ever introduced outside config plugins, `npx expo prebuild --clean` must NOT be run blindly without migrating those changes into an Expo config plugin or local Expo Module.

---

## 3. ADR-002: Bundle Identifier, Package Name & App Identity
- **Display Name:** `Beün Academy`
- **URL Scheme:** `beunacademy`
- **Default Locale:** `tr-TR` (`CFBundleDevelopmentRegion: 'tr'`)
- **Development Identifier:** `dev.beun.academy` (used in `app.config.ts` for both `ios.bundleIdentifier` and `android.package`)
- **Production Guardrail:** `com.beun.academy` is reserved as the target institutional identifier and MUST NOT be used in builds or store submissions until institutional domain/brand ownership is explicitly verified and approved. Legacy `com.axon.academy` signing keys are NOT carried over.

---

## 4. Verified Local Toolchain (Windows Host)
- **OS:** Windows (`10.0.22631`)
- **Node / npm / Git:** Node `v26.13.1`, npm `11.20.0`, Git `2.56.1`
- **JDK 17:** Eclipse Adoptium Temurin `17.0.21.1+2` at `C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot` (also `%LOCALAPPDATA%\AXON-Tools\jdk-17` exists).
- **Android SDK:** `%LOCALAPPDATA%\Android\Sdk`
  - `adb.exe`: `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` (`Android Debug Bridge version 1.0.41`, `Version 37.0.3-16887417`) — **Note:** `adb` is not on default `PATH`; scripts/agents must invoke it via `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` or prepend `platform-tools` to `PATH`.
  - **Platforms:** `android-36`, `android-37.0`
  - **Build-Tools:** `36.0.0`, `37.0.0`
  - **NDK:** `27.1.12297006`
  - **CMake:** `3.22.1`, `3.31.6`
- **Legacy Junction (`C:\axon-build`):** Points to `C:\Users\yusuf\Desktop\AXON Academy`, which does NOT exist on disk (`False`). Do not rely on `C:\axon-build` for Beün Academy builds.
- **CLI Availability:** `docker` and `supabase` CLI are NOT installed on `PATH`.
- **iOS Build Reality:** Host is Windows. Local `xcodebuild` / iOS Simulator / IPA builds are **impossible on Windows** and require macOS + Xcode or an explicitly approved cloud build service (e.g., EAS Build). iOS TypeScript/Jest/Router code can be developed and tested on Windows, while native iOS compilation and device verification remain `DEVICE_PENDING` / `macOS_REQUIRED`.

---

## 5. Architecture Boundaries & Ownership Handoff
- `src/app/`: Thin Expo Router routes and layouts only.
- `src/config/env.ts`: Typed Zod environment validation (`EXPO_PUBLIC_*` only; no secrets).
- `src/providers/RootProviders.tsx`: `GestureHandlerRootView` → `SafeAreaProvider` → `ErrorBoundary` → `QueryClientProvider`.
- `src/contracts/`: Locked by `@data-audit` (`#4`, contract v1.0.0).
- **Handoff:** `package.json`, `package-lock.json`, `app.config.ts`, and `src/app/_layout.tsx` are ready for F1 (Design System & Shell) and D1 (Schema & RLS) under single-owner lease rules.

---

## 6. V5 Platform Support Boundaries, Adaptive Window Matrix & `SHIP_GATE`

### 6.1. Adaptive Window Size Boundaries (`09_MOTION_ADAPTIVE_UI.md`)
Responsive layout decisions MUST use `useWindowDimensions`, `fontScale`, safe-area insets, and platform adapters — never static `Dimensions.get()` snapshots or device model names:
- **Sub-320dp (`< 320dp`):** Safe vertical/horizontal scroll fallback and accessible controls; not a primary multi-column target.
- **Narrow Compact (`320–359dp`):** Single-column layout (`12–16dp` gutter); 2-column only if card min-width holds; short accessible tab labels.
- **Normal Compact (`360–599dp`):** Standard mobile (`16–20dp` gutter); 1–2 columns; 5-tab bar + detail/lesson/quiz stack.
- **Medium (`600–839dp`):** Small tablet / foldable (`24dp` gutter); 2–3 course columns; list-detail or helper panel; adaptive rail/sidebar/tab.
- **Expanded (`840–1199dp`):** Tablet (`24–32dp` gutter); 3–4 card columns; syllabus + lesson, search list + detail, profile list + detail; iPad sidebar/tab, Android rail.
- **Wide Tablet (`1200+dp`):** Max content width constraints (body reading column `680–760dp`, auth forms `360–440dp`, dialogs `420–560dp`); balanced two-pane layout without stretching phone UI.

### 6.2. ABI, Android SDK & iOS Deployment Targets
- **Android (`android/gradle.properties`, `android/app/build.gradle`):**
  - `newArchEnabled=true`, `hermesEnabled=true`, `edgeToEdgeEnabled=true`
  - **ABIs (`reactNativeArchitectures`):** `armeabi-v7a`, `arm64-v8a`, `x86`, `x86_64` (both 32-bit and 64-bit ABIs enabled in Gradle; unsupported older devices/ABIs outside Expo SDK 58 / RN 0.88 `minSdkVersion` are excluded).
  - **Host SDK/NDK Verified:** `android-36`, `android-37.0`, Build-Tools `36.0.0` / `37.0.0`, NDK `27.1.12297006`.
  - **Glass / Shader Capability Boundary:** AGSL `RuntimeShader` + `RenderEffect` activates only on Android API 33+ (Android 13+); API < 33 and unsupported GPUs use the opaque white-first fallback surface without blocking app launch.
- **iOS (`modules/beun-liquid-glass/ios/BeunLiquidGlass.podspec`, `app.config.ts`):**
  - **Local Module Podspec Platform:** `ios => '16.4'` (`swift_version => '5.9'`).
  - **Tablet & Locale:** `ios.supportsTablet: true`, `CFBundleDevelopmentRegion: 'tr'`.
  - **Glass / Material Boundary:** System Liquid Glass on supported iOS 26+/27+ with availability guards; standard native opaque/material fallback on older supported iOS versions.
  - **Build Boundary:** Local iOS compilation/IPA requires macOS + Xcode (or explicitly approved cloud build); `IOS_BUILD_PENDING` on Windows host.

### 6.3. Antigravity `/ship` Support Check & `SHIP_GATE` Mechanism (`11_RESEARCH_SHIP.md`)
- **Customization Check (`agy-customizations/SKILL.md`):** Antigravity supports Rules (`AGENTS.md`, `GEMINI.md`), Skills (`.agents/skills/<name>/SKILL.md`), Plugins (`plugin.json`), Hooks (`hooks.json`), and MCP Servers (`mcp_config.json`). No `.agents/workflows/` or `.agents/commands/` exists in the workspace, and `/ship` is **not** a built-in Antigravity slash command.
- **Execution Mechanism:** Per `docs/master/11_RESEARCH_SHIP.md`, do NOT treat `/ship` as a built-in command. Execute the release gate via **`/swarm ... SHIP_GATE`** following the 7-step `SHIP_GATE` sequence:
  1. Carbon read-only ledger/snapshot audit & scope freeze.
  2. Independent QA (`typecheck`, `lint`, `jest`, `test:db`, `expo-doctor`, token/secret/a11y).
  3. 5-course real staging/authorized target E2E verification (auth, enroll, lesson, quiz, receipt/XP, offline/account switch).
  4. Expo Web 11-viewport responsive & visual comparison matrix (`320×568` to `1366×1024` + resize).
  5. Native capability, compile & physical device acceptance (Android API 33+ GlassLab, iOS system glass, 60/120Hz frame timing).
  6. Metro-free Android internal standalone APK (`assembleRelease`, SHA-256, embedded JS/assets) + iOS artifact (if macOS/cloud available).
  7. Final evidence index, release report, and `.argon/CONTINUATION_STATE.md` update (`SHIP_READY_INTERNAL` vs `PRODUCTION_READY` vs `BLOCKED`/`PARTIAL`).
