# 01 — BEÜN Academy Project Knowledge Map

- **Audit Date:** 2026-12-14
- **Role:** A06 — Antigravity Toolchain, Skills, Efficiency & Project Knowledge Map Analyst (V18 Phase 01, Discovery & Planning ONLY)
- **Repository:** `C:\Users\yusuf\Desktop\BEUN Academy` (`yusufaliaskin/BEUNACADEMY`, public GitHub repo, 0 releases)
- **Verified Git State:** Branch `main`, HEAD `bb68eb35f950fddd0ab51282929c1b20ee658e03` (`bb68eb3`), working tree **clean** (`git status --short` empty, `dirty=0`)
- **Product:** BEÜN Academy · Version `0.1.2` · Android `versionCode: 9` · Package `dev.beun.academy` (Internal QA: `dev.beun.academy.qa`)

---

## 1. Verified Repository State & Recent Commit History (`8379da3..bb68eb3`)

Five commits landed after the last Graphify/surface index build (`8379da3d`):

| Commit | Date | Summary | Files Touched |
|---|---|---|---|
| `bb68eb3` | 2026-12-14 | Encode invitation delivery outcomes in the directory row (per-row busy state, retryable vs terminal UI, live-region announcements, delayed skeleton) | `InstructorDirectoryScreen.tsx`, `en.ts`, `instructor-invitation-ui.test.tsx` (3 files, +380/-47) |
| `f61fcf7` | 2026-12-14 | Harden `0061` reconcile RPC against A04 audit findings F1–F4 (NULL-safe `delivery_requested_at`, `status='pending'` guard, `delivery_requested_at <= invited_at`, `is_sso_user=false`) | `0061_invite_delivery_reconciliation.sql`, `ROLLOUT_MANIFEST.md`, 3 DB test harnesses (5 files, +89/-18) |
| `7a3d18f` | 2026-12-14 | Add 11-dimension adversarial PGlite security harness proving `0061` reconcile RPC cannot be abused or double-released | `scripts/db/test-invite-delivery-security.cjs` (1 file, +487) |
| `78f0928` | 2026-12-14 | Fix `prepare-atomic-preview.cjs` to include `0061` (28 steps) and add `BEUN_SKIP_0061=1` regression gate to `test-migration-security-audit.cjs` | `prepare-atomic-preview.cjs`, `test-migration-security-audit.cjs`, `test-restore-parity.cjs`, `ROLLOUT_MANIFEST.md` (4 files, +49/-7) |
| `efba7fd` | 2026-12-14 | Record dependency audit (`npm audit --omit=dev`) and one-shot `adb` device probe outcomes | `docs/PROJECT_STATUS.md` (1 file, +8/-1) |

### Actual Directory Layout & Verified File Counts

| Path | Count / Contents | Ownership / Mutability |
|---|---|---|
| `src/` | **408 files** across 11 subdirs (`app`, `components`, `config`, `contracts`, `data`, `design-system`, `features`, `hooks`, `localization`, `providers`, `services`) | Canonical application source |
| `__tests__/` | **133 test files** (unit, frontend, design-system, services, studio, native) | Jest test suite |
| `supabase/migrations/` | **74 SQL files** (including 28-step pending hosted rollout batch) | Additive-only DB schema & RPCs |
| `supabase/functions/` | **1 Edge Function**: `admin-invite-instructor` (prepared locally, not yet deployed) | Deno Edge Function |
| `modules/` | **3 local Expo modules**: `beun-apk-inspector`, `beun-liquid-glass`, `beun-widgets` | Persistent Kotlin/Swift/TS native bridges |
| `plugins/` | **6 Expo config plugins**: `with-dev-application-id.js`, `with-gradle-capacity.js`, `with-internal-qa.js`, `with-native-product.js`, `with-release-signing.js`, `with-secure-store-backup.js` | Persistent prebuild configuration |
| `docs/` | **11 canonical markdown docs** + `contracts/` (historical handoff sets archived in V29-cleanup) | Canonical project documentation |
| `scripts/` | DB harnesses (`scripts/db/`), Graphify/surface scripts (`scripts/graphify/`), E2E/QA (`scripts/e2e/`), release/APK verification (`scripts/release/`) | Tooling & verification harnesses |
| `.argon/` | Local gitignored checkpoint (`CONTINUATION_STATE.md`), historical wave reports, `qa-local/` | Local session memory |
| `.codex/`, `.agents/`, `.agent/` | **Not present** in workspace root | N/A |
| `android/`, `dist/`, `artifacts/`, `graphify-out/` | Generated / evidence / index directories (gitignored) | Do not treat `android/` as config truth |

---

## 2. Exact Installed Toolchain & Dependency Versions

Verified directly from `package.json` and `node_modules/<pkg>/package.json` (2026-12-14):

| Package | `package.json` Range | Exact Installed (`node_modules`) | Role |
|---|---|---|---|
| `expo` | `~58.1.0` | `58.1.1` | Core framework (SDK 58) |
| `react-native` | `0.88.1` | `0.88.1` | Native runtime |
| `react` / `react-dom` | `19.3.0` | `19.3.0` | UI runtime |
| `typescript` | `~6.0.3` | `6.0.3` | Type checker (`tsc --noEmit`) |
| `expo-router` | `~58.0.33` | `58.0.33` | File-based navigation (`src/app`) |
| `react-native-reanimated` | `4.7.1` | `4.7.1` | Motion & animations |
| `react-native-worklets` | `0.13.0` | `0.13.0` | Reanimated worklet runtime |
| `react-native-gesture-handler` | `~3.3.0` | `3.3.0` | Native gestures |
| `@supabase/supabase-js` | `^2.120.0` | `2.120.0` | Hosted Supabase client |
| `@tanstack/react-query` | `^5.108.4` | `5.108.4` | Account-scoped query cache |
| `zod` | `^4.6.7` | `4.6.7` | Runtime schema validation |
| `tus-js-client` | `^4.3.1` | `4.3.1` | Resumable video uploads |
| `@expo/vector-icons` | `^15.0.2` | `15.1.1` | Iconography (deep-imported `Ionicons` only) |
| `jest` / `jest-expo` | `~30.5.2` / `~58.0.16` | `30.5.2` | Unit & component testing |
| `eslint` / `eslint-config-expo` | `^9.39.5` / `~58.0.4` | `9.39.5` | Static linting |
| `@electric-sql/pglite` | `^0.6.0` | `0.6.0` | Embedded Postgres migration/RPC harness |
| Host Node / npm / Python | — | Node `v26.13.1`, npm `11.20.0`, Python `3.12.10` | Local execution host |

### Dependency & Technical Debt Overview

- **Audit status (from commit `efba7fd` / `docs/PROJECT_STATUS.md:50-55`):** `npm audit --omit=dev` reports **23 moderate, 0 high, 0 critical** findings, all rooted in nested legacy `minimatch` copies pulled transitively via Jest tooling and `@expo/fingerprint`. No vulnerable package is imported by app runtime code. The only remediation `npm` suggests is `npm audit fix --force`, which would force a breaking downgrade from `expo@58.1.1` to `expo@52.0.49` — correctly rejected.
- **Technical debt & open gates:**
  1. **Stale QA APK vs HEAD:** Latest verified internal QA APK (`artifacts/v14-1-font-20261214/android-qa/BEUN-Academy-QA.apk`, `100,732,883 B`, commit `9cb534c`) predates `8379da3..bb68eb3` (`instructorAdminRepository.ts` error token mapping and `InstructorDirectoryScreen.tsx` outcome encoding). Rebuild + `verify-internal-qa.ps1` required before shipping those UI fixes.
  2. **Hosted migration backlog (28 steps):** `0037–0061` + `20261213120000`, `20261213130000`, `20261213150000` remain unapplied on hosted Supabase (`uyallpcykygkdcezpgym`), gated on P01 physical backup (`BEUN Academy:database-backup` Windows credential absent).
  3. **Physical device QA (`NOT_RUN_DEVICE`):** No Android device or emulator attached; native startup, Liquid Glass, AppWidgets, and biometric/update flows remain unverified on hardware.
  4. **Graphify & surface index staleness:** Both indexes are pinned to `8379da3d` (5 commits / 10 files behind `bb68eb3`).
  5. **Minor tooling defect:** `node scripts/graphify/surface-query.cjs db` invoked without a `<name>` argument crashes with `TypeError: Cannot read properties of undefined (reading 'toLowerCase')` at `surface-query.cjs:137` instead of printing usage help.

---

## 3. Project Memory & Documentation Audit: Current vs Outdated / Contradictory Facts

Audited: `AGENTS.md`, `README.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `docs/PROJECT_STATUS.md`, `docs/DEVELOPMENT.md`, `docs/RELEASE.md`, `docs/USER_ACTIONS.md`, `.argon/CONTINUATION_STATE.md`, `supabase/ROLLOUT_MANIFEST.md`. (`.codex/GRAPH_MAP.md` and `.codex/SESSION_MEMORY.md` do **not** exist in this repo.)

| Topic | Contradiction / Drift Found | Ground Truth at `bb68eb3` | Affected Files |
|---|---|---|---|
| **Hosted GoTrue version (`v2.198.0` vs `v2.199.0`)** | `CHANGELOG.md:33-34`, `PROJECT_STATUS.md:30-31`, and `CONTINUATION_STATE.md:27-28` state hosted GoTrue is **pinned at `v2.198.0`** via `auth.schema_migrations.max(version) = 20261116120000`. However, `CONTINUATION_STATE.md:1025` (earlier V10.1 HTTP probe citing `artifacts/v10.1/hosted-readiness.txt`, which is no longer on disk) recorded **`GoTrue v2.199.0`**. | `auth.schema_migrations.max(version)` is only a **lower bound** (GoTrue releases without a new auth DB migration leave `max(version)` unchanged). Claiming `v2.198.0` as an exact pin from `schema_migrations` alone contradicts the earlier HTTP health-header reading (`v2.199.0`). Both tags should be checked against `/auth/v1/health` in the next approved read-only probe; the transactional invite contract holds in `v2.198.0`, and `v2.199.0` should be explicitly confirmed. | `CHANGELOG.md:33-34`, `docs/PROJECT_STATUS.md:30-31`, `.argon/CONTINUATION_STATE.md:27-28,1025` |
| **Android `versionCode` (`8` vs `9`)** | `docs/RELEASE.md:7` states `versionCode: currently 8`; `docs/USER_ACTIONS.md:7` states `güncel internal APK versionCode 8`. | `app.config.ts:119` sets `versionCode: 9`; latest verified QA APKs (`v13qa-20261213` and `v14-1-font-20261214`) are **versionCode 9**. | `docs/RELEASE.md:7`, `docs/USER_ACTIONS.md:7` |
| **Pending Hosted Migration Range (`0037–0045` vs 28 steps)** | `docs/ARCHITECTURE.md:64` and `docs/USER_ACTIONS.md:43` still describe local pending migrations as `0037–0045`. | Pending rollout batch is **28 steps**: `0037–0061` + `20261213120000`, `20261213130000`, `20261213150000` (`supabase/ROLLOUT_MANIFEST.md`). | `docs/ARCHITECTURE.md:64`, `docs/USER_ACTIONS.md:43` |
| **Legacy `v16_push_devices.sql` reference** | `docs/USER_ACTIONS.md:21` asks the user to approve applying `supabase/migrations/v16_push_devices.sql`. | `supabase/ROLLOUT_MANIFEST.md:11,94` explicitly marks `v16_push_devices.sql` as **`NOT_APPLICABLE / legacy — never push by this name`**, superseded by CLI-admissible `20261213120000_v16_push_device_registry.sql`. | `docs/USER_ACTIONS.md:21` |
| **`ROLLOUT_MANIFEST.md` tally & header drift** | `ROLLOUT_MANIFEST.md:3` header timestamp is `2026-12-13` and line 98 states `CLI 3 \| DIRECT_SQL+LEDGER_INSERT 24 \| NOT_APPLICABLE 46 (total 73)` (27 active steps), while line 80 includes `0061` (making 25 `DIRECT_SQL` + 3 `CLI` = **28 steps**, 74 migration files on disk). | `supabase/migrations/` has **74 files**; the actual staged batch has **28 steps** (`25 DIRECT_SQL+LEDGER_INSERT + 3 CLI`). `gen-rollout-manifest.cjs` should be re-run in implementation phase to reconcile the tally line. | `supabase/ROLLOUT_MANIFEST.md:3,98` |
| **`adb` on PATH claim** | `.argon/CONTINUATION_STATE.md:39` claims `adb is not on PATH`. | On this host, `adb.exe` (v1.0.41) **is** on PATH via WinGet `scrcpy` (`...\Genymobile.scrcpy_...\adb.exe`), in addition to Android SDK `platform-tools\adb.exe`. Prefer the Android SDK absolute path for version consistency. | `.argon/CONTINUATION_STATE.md:39` |
| **Graphify & surface index freshness** | `graphify-out/GRAPH_REPORT.md` built at `8379da3d`; `surface-query.cjs status` reports `STALE` (10 changed files since `8379da3`). | Refresh (`graphify update .` + `npm run graphify:surfaces`) is required at the start of the implementation phase (not executed during read-only discovery). | `graphify-out/GRAPH_REPORT.md`, `graphify-out/surfaces/project-index.json` |

---

## 4. Graphify Provenance & Surface Index Status

- **Binary:** `C:\Users\yusuf\.local\bin\graphify.exe` (`graphify 0.9.129`, local `--code-only` mode, 0 API tokens). `tree-sitter-sql` is installed in its `uv` tool environment so SQL, Kotlin, and Swift are indexed alongside TS/TSX/JS/CJS/PY.
- **Graph Provenance (`graphify-out/GRAPH_REPORT.md`):**
  - Built from commit: `8379da3d` (5 commits behind `bb68eb3`)
  - Corpus: **804 files**, ~592,177 words (19 unclassified: 15 `.xml`, 3 extensionless, 1 `.podspec`)
  - Graph size: **6,602 nodes · 20,928 edges · 289 communities** (99% EXTRACTED, 1% INFERRED / 216 edges avg confidence 0.85, 0% AMBIGUOUS)
  - Import cycles: **0 detected**
- **Surface Index Status (`node scripts/graphify/surface-query.cjs status`, measured 1,062 ms):**
  - `index head 8379da3 · current head bb68eb3 · head_moved=true · dirty=0`
  - `indexed files 901 · changed 10 · deleted 0 · generated 2026-12-13T22:27:12.952Z`
  - Verdict: **STALE** (10 changed files: `.argon/CONTINUATION_STATE.md`, `docs/PROJECT_STATUS.md`, `scripts/db/{prepare-atomic-preview,test-invite-delivery-lifecycle,test-migration-security-audit,test-restore-parity}.cjs`, `src/features/studio/ui/InstructorDirectoryScreen.tsx`, `src/localization/en.ts`, `supabase/migrations/0061_invite_delivery_reconciliation.sql`, `supabase/ROLLOUT_MANIFEST.md`).
- **Known Coverage Gaps (`surface-query.cjs gaps`, 304 ms):** Dynamic dispatch/HOCs/prop callbacks are not resolved in call edges; Supabase table/RPC usage relies on string literals; SQL parsing is statement-level (not column-type/policy-body AST); Kotlin/Swift are declaration-inventoried without JNI call graphs; test links are static-import only.

### Top 10 God Nodes / Architectural Hubs (`graphify god-nodes --top 10`)

| Rank | Symbol / Module | Edges | Architectural Role |
|---:|---|---:|---|
| 1 | `react` | 356 | UI runtime foundation |
| 2 | `Result` | 350 | Typed `Ok<T> \| Err<AppError>` contract across all repositories |
| 3 | `useTheme()` | 258 | Design-system theme hook (light/dark/high-contrast tokens) |
| 4 | `react-native` | 250 | Native primitives & platform APIs |
| 5 | `ok()` | 233 | `Result` success constructor |
| 6 | `AppError` | 194 | Canonical domain/transport error model |
| 7 | `err()` | 173 | `Result` failure constructor |
| 8 | `Text()` | 169 | Design-system typography primitive |
| 9 | `safeBack()` | 123 | Governed deep-link-safe back navigation primitive (92 call sites / 53 screens) |
| 10 | `UserId` | 115 | Branded identity type anchoring account-scoped queries and RLS |

---

## 5. Architecture Boundaries, Module Map & Data Flow

### Layered Module Map

1. **Routing Shell (`src/app/`):** Expo Router typed routes — `(auth)/`, `(tabs)/` (5 tabs), `course/`, `course-preview/`, `lesson/`, `quiz/`, `quiz-history/`, `final/`, `projects/`, `learning-paths/`, `categories/`, `category/`, `profile/`, `settings/`, `notifications/`, `legal/`, `studio/`, `dev/`, plus root entries (`_layout.tsx`, `index.tsx`, `+native-intent.tsx`, `+not-found.tsx`, `announcements.tsx`, `session-expired.tsx`).
2. **Feature Domains (`src/features/` — 20 domains):** `assessment`, `auth`, `bookmarks`, `course-likes`, `courses`, `discovery`, `home`, `learning`, `legal`, `library`, `media`, `notifications`, `onboarding`, `privacy`, `profile`, `search`, `settings`, `studio`, `support`, `updates`. Each separates `ui/`, `data/` (repositories), `hooks/` (React Query), and `domain/` (pure business rules). Screens never call Supabase directly.
3. **Providers (`src/providers/`):** `RootProviders` composes `GestureHandler → SafeArea → Theme → ErrorBoundary → AppLock → Update → AuthGate → QueryClient → AppServices → CourseLikesBridge` → `ThemedRootStack`.
4. **Core Services (`src/services/`):** Memoized Supabase client (PKCE + chunked SecureStore + AppState auto-refresh), account-scoped query keys (`['account', accountId, ...]`) with epoch cancellation on account switch, `timedFetch`, `pushRegistration`, `widgetSync`, permission manager, error mapper.
5. **Design System (`src/design-system/`):** `tokens/` (BEÜN `#0032A0` brand palette, light/dark/high-contrast), `primitives/` (deep-imported `Ionicons` only), `navigation/` (`safeBack.ts`, 5-tab bar / tablet rail), `layout/` (`useWindowSizeClass`, `AdaptiveSplitView`), `motion/` (Reanimated presets + reduced-motion bridge).
6. **Local Native Modules (`modules/`) & Config Plugins (`plugins/`):**
   - `beun-apk-inspector`: Native streaming SHA-256, byte-size, ABI, and active signing certificate verification before Android installer intent.
   - `beun-liquid-glass`: Native Liquid Glass surface + safe fallback.
   - `beun-widgets`: Four Android `AppWidget` RemoteViews (`ContinueLearning`, `DailyLearning`, `LearningStats`, `QuickAccess`) synced from app-private snapshots, deep-linking via `beunacademy://`.
   - 6 config plugins generate reproducible `android/` identity, Gradle capacity, release signing guard (fail-closed without `BEUN_RELEASE_*`), QA `.qa` suffix, and SecureStore backup exclusion.
7. **Backend Authority (`supabase/`):** Hosted Supabase (`uyallpcykygkdcezpgym`) is the single data authority (no SQLite/offline write authority, no guest mode). 55+ public tables with RLS on every table, 89+ public functions (81 SECURITY DEFINER with pinned `search_path`), 1 Edge Function (`admin-invite-instructor` with `0057`/`0058`/`0061` claim/release/reconcile lifecycle).

### High-Level Data & Control Flow

```mermaid
flowchart LR
  UI["src/app + src/features/*/ui\n(Expo Router, 5 Tabs, Studio)"] --> Hooks["src/features/*/hooks\n(TanStack Query, account-scoped)"]
  Hooks --> Repo["src/features/*/data\n(Result<T, AppError> Repositories)"]
  Repo --> Svc["src/services\n(Supabase PKCE, timedFetch, TUS)"]
  Svc --> Supa["Hosted Supabase\n(Postgres RLS/RPC, Storage, Auth, Edge Fn)"]
  UI --> Native["Local Expo Modules\n(beun-widgets, beun-liquid-glass, beun-apk-inspector)"]
  Native --> AndroidOS["Android OS\n(AppWidgets, PackageInstaller, Keystore)"]
  Repo --> GH["GitHub Releases\n(update-manifest.json + APK)"]
  GH --> Native
```

---

## 6. Release & Distribution Architecture

- **Channels (`app.config.ts` & `src/config/distributionCore.ts`):** `development` (`beunacademy-dev`), `internal` (`APP_ENV=staging`, package `dev.beun.academy.qa`, scheme `beunacademy-qa`, debug-signed QA), `github` (`APP_ENV=production`, `REQUEST_INSTALL_PACKAGES` enabled), `play` (`APP_ENV=production`, `REQUEST_INSTALL_PACKAGES` explicitly blocked).
- **In-App Update Contract (`src/features/updates/domain/releaseManifest.ts`):**
  - Strict Zod schema (`ReleaseManifestSchema`) validates semver, `versionCode`, `packageName`, `channel`, `apkFileName` (`^BEUN-Academy-v\d+\.\d+\.\d+\.apk$`), 64-hex `sha256`, optional `signingCertSha256`, `sizeBytes`, `minSdk`, `supportedAbis`, `minimumSupportedVersionCode`.
  - **Download trust pin (`releaseManifest.ts:68-75`):** `isTrustedGithubDownloadUrl()` strictly requires `https://github.com/.../releases/download/...`.
  - **Pre-install verification (`beun-apk-inspector`):** Streaming SHA-256 + exact byte size + published cert pin + exact same-signer-as-installed + package ID + versionCode + minSdk + ABI compatibility; fail-closed if native inspector is unavailable. Never clears session or learner data.
- **GitHub Releases vs Cloudflare Free:**
  - **GitHub Releases** supports 1,000 assets/release and **2 GiB per file** with no total-size/bandwidth cap — the current `100.73 MB` (`0.094 GiB`) 4-ABI APK fits with ~20× headroom and matches `isTrustedGithubDownloadUrl()` with zero code change.
  - **Cloudflare Free** (Pages 25 MiB single-file limit / promo web surface) cannot host the 100.7 MB APK directly without external object storage or widening `releaseManifest.ts` trust rules (which would require explicit security approval). Cloudflare Free therefore remains the promo/landing/redirect surface pointing to GitHub Releases.
- **Signing & Publication Gates:** `plugins/with-release-signing.js` fails Gradle closed whenever any `BEUN_RELEASE_*` variable is missing. `.github/workflows/release.yml` creates draft releases by default. Production keystore provisioning, GitHub Release publication, and hosted migration rollout all remain explicit user-approval gates.
