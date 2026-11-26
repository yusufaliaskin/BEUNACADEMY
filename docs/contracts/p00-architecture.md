# P00 Architecture & Toolchain Decisions — Beün Academy

**Status:** Locked at P00 Bootstrap (2026-11-26)
**Expo SDK:** `58.0.26` (`react-native@0.88.1`, `react@19.3.0`, `typescript@~6.0.3`)
**Package Manager:** `npm` only (`package-lock.json` is the single lockfile)

---

## 1. Selected Stack & Core Dependencies
All Expo modules were resolved via `npx expo install` against Expo SDK 58 (`58.0.26`) and verified with `npx expo install --check` and `npx expo-doctor`:
- **Routing:** `expo-router@~58.0.32` (root: `./src/app`, typed routes enabled)
- **Navigation & Gestures:** `react-native-safe-area-context@~5.11.1`, `react-native-screens@~4.30.1`, `react-native-gesture-handler@~3.3.0`, `react-native-reanimated@4.7.1`, `react-native-worklets@0.13.0`
- **Storage & Security:** `expo-sqlite@~58.0.18`, `expo-secure-store@~58.0.3`
- **Backend & State:** `@supabase/supabase-js@^2.119.2`, `@tanstack/react-query@^5.108.4`, `zod@^4.6.7`
- **Media & Locale:** `expo-video@~58.0.14`, `expo-localization@~58.0.5`
- **Dev Client & Testing:** `expo-dev-client@~58.0.21`, `jest@~30.5.2`, `jest-expo@~58.0.15`, `@testing-library/react-native@^14.1.0`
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
