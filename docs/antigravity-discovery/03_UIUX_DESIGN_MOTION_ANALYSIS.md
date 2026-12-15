# 03 — UI/UX, Design System, Responsive, Accessibility & Motion Analysis

**Audit Scope:** BEÜN Academy (`v0.1.2`, Expo SDK 58 / React Native 0.88.1 / Reanimated 4.7.1) — V18 Phase 01 Discovery & Planning (Read-Only)  
**Baseline Commit:** `bb68eb3` on `main` (clean working tree)  
**Author:** A01 — Frontend, UI/UX, Screen Inventory & Motion Analyst  
**Date:** 2026-12-14  

---

## 1. Skills Actually Used (V18 §06.8)

| Skill | Path | How Applied in This Deliverable | Evidence |
|---|---|---|---|
| `universal-engineering-toolchain` | `C:\Users\yusuf\.gemini\config\skills\universal-engineering-toolchain\SKILL.md` | Used Graphify (`graphify.exe callers`) for initial caller mapping (`AdaptiveSplitView`, `StaggeredListEntrance`, `GlassSurface`), then cross-checked against current source with PowerShell `Select-String` because `rg` is unavailable and the Graphify index (`8379da3`) is 5 commits behind `HEAD` (`bb68eb3`). | Verified `AdaptiveSplitView` has 1 production caller (`LearningPathsScreen.tsx:186`) while `StaggeredListEntrance` has 7 production screen callers (Graphify alone missed them without `rg`). |
| `systematic-debugging` | `C:\Users\yusuf\.gemini\config\plugins\superpowers\skills\systematic-debugging\SKILL.md` | Inspected animation lifecycles, timer cleanups, focus hooks, and Jest mocks (`jest.setup.js`, `jest.resolver.js`, `Skeleton.tsx`, `StaggeredListEntrance.tsx`, `BottomSheet.tsx`, `BrandIntro.tsx`) directly at source before classifying defects vs tech debt vs `NOT_RUN_DEVICE`. | Exact line-level root causes identified in `StaggeredListEntrance.tsx:39-61`, `useModalReturnFocus.ts:9-26`, `BottomSheet.tsx:188-192`, and `BeunTabBar.android.tsx:21`. |

---

## 2. Complete Design System Analysis (`src/design-system/**` & `docs/DESIGN_SYSTEM.md`)

### 2.1 BEÜN Brand Identity & Token Architecture
- **Corporate Source Palette (`src/design-system/tokens/colors.ts:6-23`):**
  - Primary Navy `#0032A0` (`BRAND_COLORS.navy.source`), Institutional Red `#E30A17` (`BRAND_COLORS.red.source`), Blue `#0047BB`, Turquoise `#00AEC7`, White `#FFFFFF`.
  - Official BEÜN crest rendered exclusively via `BrandLogo` (`src/design-system/primitives/BrandLogo.tsx`); splash background locked to `#0B1530` (`BrandIntro.tsx:19`) with `LOGO_SIZE = 160` dp for seamless native-to-JS splash handoff.
  - **Hardcoded Color Hygiene:** Scanning all `src/features/**/ui/*.tsx` found **zero** parallel palettes or unauthorized hardcoded hex colors — the only 4 hex literals in feature UI are the official 4-color Google logo SVG paths in `src/features/auth/ui/SocialAuthButtons.tsx:27-39`.
- **4 Complete Theme Palettes (`src/design-system/tokens/colors.ts:101-376`):**
  - `LIGHT_COLORS`, `DARK_COLORS`, `HIGH_CONTRAST_LIGHT_COLORS`, `HIGH_CONTRAST_DARK_COLORS`, resolved via `getThemeColors(mode, highContrast)` in `ThemeProvider.tsx:108`.
  - Dark mode shifts primary action to `#2563EB` / accent `#5B9BFF` on `#0B0F17` canvas and `#131A26` surface for WCAG AA contrast; High-Contrast Dark uses pure `#000000` canvas and `#FFFFFF` text.
  - `RootProviders.tsx:156-176` resolves persisted theme preference synchronously on web and holds native splash (`isThemeReady`) until `SecureStore` resolves on native, preventing light-mode flash on cold start.
- **Typography (`src/design-system/tokens/typography.ts`):**
  - 11 variants (`display` 32/42 down to `caption` 12/17 and `metadata` 12/16), platform-native fonts (Roboto on Android, SF Pro on iOS — zero unlicensed bundled fonts), `MAX_FONT_SIZE_MULTIPLIER = 2.0`, `TABULAR_NUMS_STYLE` for counters/stats, and Turkish diacritic support (`Ğğ, İı, Öö, Şş, Üü, Çç`).
  - `Text.tsx:79-80` multiplies `token.fontSize * readingScale * fontScale` (where `ThemeProvider.setFontScale` clamps `0.9–1.3` and OS dynamic scaling applies up to `2.0x`).
- **Spacing, Radius, Elevation & Z-Index:**
  - `SPACING` (`spacing.ts:6-16`): strict 4dp rhythm (`xs:4, sm:8, md:12, lg:16, xl:20, xxl:24, xxxl:32, xxxxl:40, xxxxxl:48`) + `LAYOUT_SPACING` semantic tokens + `MIN_TOUCH_TARGET` (`ios: 44, android: 48`).
  - `RADIUS` (`radius.ts:3-16`): `xs:4, sm:8, md:12, control/input:14, row:16, card:20, dialog:22, sheet:24, capsule/badge/pill:9999`.
  - `ELEVATION` (`elevation.ts:14-70`): 5 levels (`none`, `subtle`, `card`, `glass`, `elevated`); `getElevationStyle(level, 'dark')` reduces Android `elevation` by 1 and relies on hairline borders to avoid muddy dark halos.
  - `Z_INDEX` (`elevation.ts:72-80`): `base:0, sticky:10, floatingNav:20, banner:30, modal:40, sheet:50, toast:60`.
- **Primitives & Learning Components:**
  - **31 primitives** in `src/design-system/primitives/` (`Avatar`, `BackButton`, `Badge`, `BottomSheet`, `BrandLogo`, `Button`, `Card`, `Checkbox`, `Chip`, `CodeInput`, `Dialog`, `Divider`, `EmptyState`, `ErrorState`, `Header`, `Icon`, `IconButton`, `ListRow`, `OfflineBanner`, `PasswordField`, `Progress`, `Radio`, `ReadingScale`, `SafeKeyboardContainer`, `Screen`, `SearchField`, `Segment`, `Skeleton`, `Snackbar`, `Switch`, `Text`, `TextField`).
  - **11 learning domain components** in `src/design-system/learning/` (`CategoryCard`, `ContinueCard`, `ContinueCourseCard`, `CourseCard`, `CourseCover`, `CourseCoverArt`, `CourseLikeButton`, `LessonRow`, `MediaPlaceholder`, `ModuleHeader`, `QuizOption`).

### 2.2 Icon System (Ionicons Deep Import)
- `src/design-system/primitives/Icon.tsx:3` deep-imports `Ionicons from '@expo/vector-icons/Ionicons'` (eliminating the `@expo/vector-icons` barrel that previously dragged 19 `.ttf` fonts into the bundle).
- Enforced permanently by `__tests__/frontend/icon-font-bundling-guard.test.ts` (3 tests); verified in QA APK rebuild (`−2,175,516 B` total APK reduction, `res/CU.ttf === Ionicons.ttf`).
- `Icon.tsx:49-50` properly sets `accessible={Boolean(accessibilityLabel)}` and `aria-hidden` on web when decorative.

### 2.3 Liquid Glass Architecture (`GlassSurface`, `NativeGlassSurfaceWrapper`, `BeunLiquidGlassView`)
- **Layering:** `GlassSurface` (`src/design-system/navigation/GlassSurface.tsx`) → `BeunLiquidGlassView` (`modules/beun-liquid-glass/src/BeunLiquidGlassView.{android,ios,web}.tsx`) → `NativeGlassSurfaceWrapper` (`modules/beun-liquid-glass/src/NativeGlassSurfaceWrapper.tsx`) → native `BeunLiquidGlassView.kt` (Android API 33+ AGSL `RuntimeShader` + `RenderEffect` + `RenderNode`) / `BeunLiquidGlassView.swift` (iOS).
- **Accessibility & Fallback Compliance:** Automatically collapses to opaque `fallbackColor` (`resolvedIntensity = 0`, specular rim hidden) whenever `reduceTransparency`, `highContrast`, `liquidGlassMode === 'flat'`, `forceFallback`, or `!isNativeGlassAvailable()` is true.
- **Android Current Production Status (`NOT_RUN_DEVICE`):**
  - `src/design-system/navigation/BeunTabBar.android.tsx:21` intentionally passes `glassEnabled={false}` to `FloatingCapsuleTabBar` (and `BeunLiquidGlassView.android.tsx:11` defaults `defaultEnabled={false}`).
  - Reason: Native AGSL refraction is held behind the physical-device GPU profiling gate (`REFRACTION_DEVICE_PENDING`: must verify GPU frame time < 8 ms during tab switch, zero overdraw/occlusion on active lens, and clean fallback on API < 31). `GlassLabScreen` (`/dev/glass-lab`) can opt in during device testing.

---

## 3. Responsive Architecture Audit

### 3.1 Breakpoints & Viewport Coverage (`src/design-system/layout/useWindowSizeClass.ts`)

| Viewport Width | Size Class | Gutter | Grid Columns (1.0x / ≥1.35x fontScale) | Navigation Mode | `contentMaxWidth` |
|---|---|---|---|---|---|
| **320 dp** | `compact-narrow` (<360) | 16 dp | 1 / 1 | `bottom-tabs` (short labels: `Ana/Keşif/Öğren/Kayıt/Ara`) | `undefined` (full width) |
| **360 / 390 / 412 / 480 dp** | `compact` (360–599) | 20 dp | 1 / 1 | `bottom-tabs` (`FloatingCapsuleTabBar`, maxWidth 520) | `undefined` |
| **600 / 768 dp** | `medium` (600–839) | 24 dp | 2 / 1 | `rail` (`AdaptiveNavigationRail`, 84 dp wide) | 760 dp |
| **1024 dp** | `expanded` (840–1199) | 32 dp | 3 / 2 | `sidebar` (`AdaptiveNavigationRail`, 228 dp wide) | 1040 dp |
| **≥1200 dp** | `large` | 32 dp | 4 / 3 | `sidebar` (228 dp wide) | 1160 dp |
| **Short landscape** (`h < 480 && w > h`) | Any | — | — | `rail` (if ≥600) or compact bottom bar; `supportsTwoPane = false` | — |

### 3.2 Key Responsive Findings
- **Strengths:**
  - `FloatingCapsuleTabBar.tsx:218-222, 305-328` switches to short Turkish labels on `<360 dp` or `fontScale >= 1.8 && width < 440`, hides icons at `fontScale >= 1.8`, and keeps labels single-line (verified at 320px and 390px in Chromium).
  - `Screen.tsx:37-49, 92-107` prevents Android edge-to-edge double safe-area padding via `resolveAutoBottomInset`: stack screens reserve system bottom inset automatically, while tab screens passing `tabBarHeight` (`useTabBarInset`) never double-pad.
  - `SafeKeyboardContainer.tsx:16-31` correctly defaults Android `androidBehavior="none"` because `MainActivity` uses `windowSoftInputMode="adjustResize"`, preventing double-compensation jumps on Android while using `behavior="padding"` on iOS.
- **Confirmed Responsive / Keyboard Gaps:**
  1. **`AdaptiveSplitView` Under-Adoption (Tech Debt):** `AdaptiveSplitView` (`src/design-system/layout/AdaptiveSplitView.tsx`) is only used in **1 screen** (`src/features/learning/ui/LearningPathsScreen.tsx:186`). High-value tablet two-pane candidates (Curriculum + Lesson, Search + Detail, Studio Courses + Editor, Settings Index + Section) still render single-pane centered columns on 840–1200 dp tablets.
  2. **`BottomSheet.tsx:188-192` Uses `KeyboardAvoidingView behavior="height"` on Android:** While `SafeKeyboardContainer` explicitly documents that Android `adjustResize` + `KeyboardAvoidingView` causes double-compensation/clipping, `BottomSheet.tsx:189` hardcodes `behavior={Platform.OS === 'ios' ? 'padding' : 'height'}` inside a native `<Modal>`. On Android edge-to-edge devices with software keyboard open (e.g., `InstructorDirectoryScreen` Edit Profile sheet), this can miscalculate sheet height — must be verified on physical Android (`NOT_RUN_DEVICE`, potential defect).

---

## 4. Accessibility Audit (Web Axe vs Native TalkBack)

### 4.1 Evidence Boundary (Strict Separation)
- **Web Automated Evidence (`WEB_RENDER_PASS`, helper only):** Playwright + `axe-core` across 7 core routes × Light/Dark = 14 states (`artifacts/verification/screen-review/`) reported **0 WCAG 2.0 A/AA violations** and **0 console errors**; 182 Chromium captures (`implementation-refinement-all/`) reviewed visually.
- **Native Android TalkBack / Switch Access / Large Font Evidence:** **`NOT_RUN_DEVICE`** — zero physical-device TalkBack traversals have been executed yet.

### 4.2 Component-Level Accessibility Audit
- **Touch Targets:** `Button.tsx:54-55, 113-114` (`minHeight: 52` lg, `max(44, minTarget)` sm/md, `minWidth: minTarget`), `TextField.tsx:58, 82, 113` (`minHeight: 52` wrapper, `minHeight: 48` Android input), `FloatingCapsuleTabBar.tsx:116, 294-295` (`48dp` Android / `44pt` iOS), `AdaptiveNavigationRail.tsx:145` (`minHeight: 48`). Pinned by `__tests__/design-system/primitives-a11y-contract.test.tsx` (5/5).
- **Roles, Labels & States:** `Button` exposes `accessibilityRole="button"`, `accessibilityState={{ disabled, busy }}`; `FloatingCapsuleTabBar` & `AdaptiveNavigationRail` expose `tablist` / `tab` / `selected`; `TextField` exposes `accessibilityState={{ disabled }}` and renders errors with `accessibilityRole="alert"` (`TextField.tsx:129`); `Skeleton` hides itself from assistive tech (`accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"`).
- **Font Scaling:** `Text.tsx:39, 76-80` and `TextField.tsx:96, 114` support up to `MAX_FONT_SIZE_MULTIPLIER = 2.0` combined with in-app `fontScale` (`0.9–1.3`). *Note:* Combined `fontScale=1.3` × OS `2.0x` yields `2.6x` effective scaling — never tested on a physical 360dp Android device (`NOT_RUN_DEVICE`).
- **Focus Management Defect (`A11Y-1`, MEDIUM):**
  - `src/design-system/primitives/useModalReturnFocus.ts:4-27` only captures and restores focus when `typeof document !== 'undefined'` (Web DOM `document.activeElement` / `opener.focus()`).
  - On native Android/iOS, `useModalReturnFocus` is a complete **no-op** (`Dialog` and `BottomSheet` do not call `AccessibilityInfo.setAccessibilityFocus` on a native opener ref when closing). Under Android TalkBack, dismissing a `BottomSheet` or `Dialog` may drop screen-reader focus to the top of the screen rather than returning to the triggering control.
- **Form & Screen Error Announcement Gaps (`A11Y-2`, LOW–MEDIUM):**
  - `InstructorDirectoryScreen.tsx:543, 578` render `saveInstructor.isError` and `assignCourse.isError` without `accessibilityRole="alert"`.
  - `InstructorDirectoryScreen.tsx:212-234` (`revoke`, `toggleStatus`) emit no error announcement at all on failure.

---

## 5. Motion & Animation Architecture Audit

### 5.1 Motion System Inventory (`src/design-system/motion/**`)
- **Tokens (`src/design-system/tokens/motion.ts`):** Unified bands (`micro: 120–160ms`, `button: 150–200ms`, `standard: 220–300ms`, `screen: 280–380ms`, `sheet: 300–420ms`, `activeLens: 350–550ms`, `success: 350–600ms`) + 7 spring presets (`micro`, `button`, `gentle`, `sheet`, `snappy`, `reorder`, `brand`) + `reducedMotionMaxMs: 120`.
- **Single Reduced-Motion Source (`useMotionConfig.ts:23-30`):** Combines in-app `ThemeProvider.reduceMotion` (from `AccessibilityInfo.isReduceMotionEnabled` + user pref) AND Reanimated `useReducedMotion()`.
- **Core Surfaces Audited:**
  - **Splash / BrandIntro (`src/components/BrandIntro.tsx`):** Reanimated UI-thread `overlayOpacity` + `logoScale` (1 → 1.03), bounded by `MIN_VISIBLE_MS = 450`, `MAX_VISIBLE_MS = 2500`, and a hard-stop unmount timer (`MAX_VISIBLE_MS + 700 = 3200ms`) plus `AppState` resume recovery so a backgrounded animation can never trap the user.
  - **Stack Transitions (`src/app/_layout.tsx:64-66`):** `reduceMotion ? 'none' : Platform.select({ ios: 'default', android: 'slide_from_right', default: 'fade' })`.
  - **Tab Bar Active Lens (`FloatingCapsuleTabBar.tsx:90-100`):** UI-thread `useInterruptibleSpring` (`cancelAnimation` before retargeting; snaps immediately under `reduceMotion`). Bottom-tabs scene animation is `'none'`.
  - **BottomSheet (`BottomSheet.tsx:92-170`):** UI-thread Reanimated `translateY` + `fade` + `Gesture.Pan()` on drag handle only (never fights inner scroll), exit fallback timer (`exitDuration + 160ms`), disables pan gesture and snaps under `reduceMotion`.
  - **Skeleton Shimmer (`Skeleton.tsx:29-138`):** Single shared module-level Reanimated `shimmer` SharedValue (`withRepeat(withTiming(1, 750ms), -1, true)`) with reference-counted `subscribers`, paused when `AppState !== 'active'`, `active={false}`, `reduceMotion`, or `NODE_ENV === 'test'`. Zero per-element timers, zero looping animations on loaded data screens.
  - **Press Feedback (`Button.tsx:61`, `usePressMotion.ts`):** UI-thread spring press scale; disabled under `disabled` or `reduceMotion`.

### 5.2 Confirmed Motion Defect (`MOT-1`, MEDIUM)
- **File:** `src/design-system/motion/StaggeredListEntrance.tsx:39-61` (used in 7 production screens: `ExploreScreen`, `CategoryDetailScreen`, `CategoriesScreen`, `MyLearningScreen`, `SavedScreen`, `SearchScreen`, `LikedCoursesScreen`).
- **Two Bugs in One Effect:**
  1. **JS-Thread `setTimeout` + Delay Under Reduce Motion:** Uses JS `setTimeout(..., cappedDelay)` (up to `12 × 40 = 480 ms`) instead of Reanimated UI-thread `withDelay(...)`, and **still waits `cappedDelay` (up to 480 ms) when `reduceMotion` is enabled** (lines 47–52), violating the reduced-motion budget (`reducedMotionMaxMs = 120`).
  2. **Invisible Item Bug on Effect Cleanup / Remount (React 19 StrictMode):** Line 42-43 sets `hasAnimatedRef.current = true` *before* the `setTimeout` fires. If the effect cleans up before `cappedDelay` elapses (e.g., StrictMode double-invoke or rapid prop change), `clearTimeout(timer)` cancels the animation while `hasAnimatedRef.current` stays `true`, permanently leaving `opacity.value = 0` (invisible list card).

### 5.3 Jest Motion Mocks & Test Impact
- `jest.resolver.js` routes `react-native-gesture-handler` to `.web.*` and delegates to `react-native-reanimated/jest/resolver`; `jest.setup.js` loads `react-native-gesture-handler/jestSetup`, polyfills `Element`/`HTMLElement`/`SVGElement`, and stubs `react-native-worklets` runtime holders.
- `Skeleton.tsx:128` explicitly disables its infinite `withRepeat` loop when `process.env.NODE_ENV === 'test'`, preventing Jest open-handle hangs.
- However, importing `@/design-system/primitives` barrel eagerly loads `Reanimated`, `GestureHandler`, `Svg`, and `Ionicons` into every screen test, driving the 15–45s per-suite Jest transform/setup cost documented in `02_FRONTEND_SCREEN_INVENTORY.md §4.3`.

---

## 6. Consolidated Findings Catalog (Defects vs Technical Debt vs `NOT_RUN_DEVICE`)

### 6.1 Confirmed Source Defects (Actionable in Phase 02)

| ID | Category | Severity | Exact File & Line | Description | Remediation Task |
|---|---|---|---|---|---|
| **MOT-1** | Motion | **MEDIUM** | `src/design-system/motion/StaggeredListEntrance.tsx:39-61` | Uses JS `setTimeout` (delays up to 480ms even under `reduceMotion`) and sets `hasAnimatedRef.current = true` before timer fires (risking stuck `opacity: 0` on cleanup/StrictMode remount). | Replace JS `setTimeout` with Reanimated `withDelay` (0ms delay when `reduceMotion` is true); set `hasAnimatedRef` only on completion or remove the guard in favor of idempotent `withTiming(1)`. Add StrictMode + `reduceMotion` unit tests. |
| **A11Y-1** | Accessibility | **MEDIUM** | `src/design-system/primitives/useModalReturnFocus.ts:4-27` | Return-focus restoration is Web-DOM-only (`typeof document !== 'undefined'`); native Android/iOS modals (`Dialog`, `BottomSheet`) perform no TalkBack/VoiceOver focus restoration on close. | Extend `useModalReturnFocus` with an optional native `RefObject` + `findNodeHandle` + `AccessibilityInfo.setAccessibilityFocus` path on Android/iOS; add unit test verifying native focus call. |
| **A11Y-2** | Accessibility / UX | **MEDIUM** | `src/features/studio/ui/InstructorDirectoryScreen.tsx:212-234, 504, 543, 578` | `revoke` and `toggleStatus` lack error handling/alerts; `toggleStatus` spins all instructor rows globally; BottomSheet errors omit `accessibilityRole="alert"`. | Track per-row instructor action state, add `onError` alerts to `revoke` & `toggleStatus`, and add `accessibilityRole="alert"` to sheet errors (see TDD plan in `02_FRONTEND_SCREEN_INVENTORY.md §4.3`). |
| **NAV-1** | Navigation | **MEDIUM** | `src/features/notifications/domain/routeAllowlist.ts:6` | Allows `/calendar` which does not exist in `src/app/**` (actual route is `/settings/calendar`), causing push taps to land on `+not-found.tsx`. | Rewrite `/calendar` → `/settings/calendar` in `routeAllowlist.ts` and add regression test. |

### 6.2 Technical Debt (Non-Blocking, Planned Improvement)

| ID | Category | Priority | Exact File & Line | Description | Remediation Task |
|---|---|---|---|---|---|
| **TD-1** | Responsive | Low | `src/design-system/layout/AdaptiveSplitView.tsx` | Only 1 of 82 screens (`LearningPathsScreen.tsx:186`) adopts `AdaptiveSplitView` on ≥840dp tablets. | Adopt `AdaptiveSplitView` progressively on Curriculum+Lesson, Search+Detail, and Settings on expanded viewports. |
| **TD-2** | Testing / Perf | Medium | `src/design-system/primitives/index.ts` & `jest.config.js` | Barrel import pulls Reanimated/GestureHandler/SVG/Ionicons into every screen test (16–45s setup overhead per RNTL suite on Windows). | Bound Jest `maxWorkers` on Windows, split `test:unit` vs `test:ui` scripts, and avoid unnecessary barrel/repo imports in heavy screens. |
| **TD-3** | Docs | Low | `docs/SCREEN_COVERAGE.md:250, 268` | Claims "90 route files" (actual: 87) and flags `UpdateSettingsScreen.tsx` as unguarded (actual: already migrated to `safeBack`). | Refresh `docs/SCREEN_COVERAGE.md` after Phase 02 fixes land. |

### 6.3 Unverified Physical-Device Items (`NOT_RUN_DEVICE` — Requires Attached Android Phone)

| ID | Area | Exact File & Line | What Must Be Verified on Physical Android |
|---|---|---|---|
| **DEV-1** | Liquid Glass AGSL | `src/design-system/navigation/BeunTabBar.android.tsx:21`, `modules/beun-liquid-glass/android/.../BeunLiquidGlassView.kt` | Enable `glassEnabled={true}` in `/dev/glass-lab` on Android 12/13+ (API 31/33+): verify GPU frame time < 8 ms during tab switch, zero overdraw/occlusion on active lens, and clean fallback on API < 31 before flipping production flag. |
| **DEV-2** | BottomSheet + IME | `src/design-system/primitives/BottomSheet.tsx:188-192` | Verify `KeyboardAvoidingView behavior="height"` inside `<Modal>` on Android edge-to-edge (`adjustResize`) does not clip or double-shift inputs (e.g., `InstructorDirectoryScreen` Edit Profile sheet). |
| **DEV-3** | TalkBack & 200% Font | `src/design-system/primitives/Text.tsx:79`, `FloatingCapsuleTabBar.tsx:305` | Run physical Android TalkBack traversal across 5 tabs, modals, sheets, and forms; verify `fontScale=1.3` × OS 200% scaling on 360dp width has zero clipped buttons or overlapping labels. |
| **DEV-4** | Cold Splash & Motion | `src/app/_layout.tsx:38-47`, `src/components/BrandIntro.tsx` | Measure real cold-start frame timeline, native-to-`BrandIntro` `#0B1530` handoff (zero white frame), 60/120 Hz spring smoothness, and Android system "Remove animations" toggle. |
| **DEV-5** | Media, Biometrics & Widgets | `LessonVideoPlayer.tsx`, `YouTubePlayer.tsx`, `AppLockScreen.tsx`, `WidgetsScreen.tsx` | Verify native `expo-video`, WebView YouTube, biometric prompt, and Android AppWidget updates on device. |
