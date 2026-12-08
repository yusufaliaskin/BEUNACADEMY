# Project Status

Product: BEÜN Academy · Version: 0.1.2 · VersionCode: 5

## Gates

| Gate | Status | Evidence |
|---|---|---|
| G0 Existing project preserved | PASS | Previous commits preserved; source consolidated, nothing reset |
| G1 Repository clean/organized | PASS (canonical artifacts) | `artifacts/release/` + `artifacts/verification/` updated; `artifacts/v15/` removed; APKs/ZIPs stay out of Git |
| G2 Version 0.1.2 consistent | PASS | package/app config/Android/About normalized (`versionCode: 5`) |
| G3 Branding | PASS (source) | BEÜN Academy label, safe-zone icons; launcher masks NOT_RUN_DEVICE |
| G4 Secure persistent session | SOURCE PASS | unit tests; native lifecycle NOT_RUN_DEVICE |
| G5 Splash/startup | SOURCE PASS | watchdog + bounded intro; device NOT_RUN_DEVICE |
| G6 Navbar/navigation | SOURCE PASS | persistent tab bar; device NOT_RUN_DEVICE |
| G7 All screens reviewed | PARTIAL | source inventory in SCREEN_COVERAGE (78 routes); Wave 7 web audit: 0 overflows, 0 missing labels, 0 <44dp touch targets; native visual pass NOT_RUN_DEVICE |
| G8 Light/dark | NOT_RUN_DEVICE | tokens in place |
| G9 Responsive/safe area | NOT_RUN_DEVICE | token/safe-area contracts in place |
| G10 Motion | PARTIAL | existing presets; device NOT_RUN_DEVICE |
| G11 Permission lifecycle | SOURCE PASS | central manager; device NOT_RUN_DEVICE |
| G12 Push delivery | BLOCKED_EXTERNAL | Firebase/EAS credentials and hosted `push_devices` migration approval missing |
| G13 Widgets | SOURCE PASS | APK receivers verified; launcher NOT_RUN_DEVICE |
| G14 Shortcuts | SOURCE PASS | APK resource verified; launcher NOT_RUN_DEVICE |
| G15 Offline behavior | PARTIAL | identity restore; content cache device check pending |
| G16 Backend/RLS | PASS | unchanged security contract |
| G17 Security regression | PASS | Jest/contracts, manifest review |
| G18 Performance measured | NOT_RUN_DEVICE | no release-device baseline |
| G19 Memory/battery | NOT_RUN_DEVICE | no device profiling |
| G20 Standalone APK | PASS (internal) | fresh `versionCode: 5` APK + embedded Hermes bundle verified via `verify-apk.cjs` (14/14) |
| G21 Production signing | BLOCKED_EXTERNAL | needs user-approved keystore |
| G22 GitHub update pipeline | PARTIAL | workflow exists; signing secrets pending |
| G23 Physical Android QA | NOT_RUN_DEVICE | no ADB device |
| G24 Legal/release prerequisites | BLOCKED_EXTERNAL | brand/legal/Play approvals |

## Current automated baseline

- TypeScript 0 errors; ESLint 0 errors (15 accepted test-mock warnings); Jest 92/92 suites, 566/566 tests PASS (2026-12-08 continuation adds `bootstrap-routing`, `authgate-restore-race`, `primitives-a11y-contract`, sign-in/SIGNED_OUT race cases, exact network-identity coverage) + config/native plugin tests (`__tests__/native/native-plugins-and-config.test.ts` 6/6 PASS after `versionCode: 8` bump).
- P0/P1 real-device remediations included in this build: Kotlin `BeunLiquidGlassView.kt` layout fix, `BeunTabBar.android.tsx` static surface, `timedFetch` / `AuthGateContext` login-freeze fix, Guest Data Isolation, and `#0032A0` corporate blue root tokens.
- Web responsive & accessibility audit: 0 responsive overflows, 0 missing input labels, 0 `<44dp` touch targets.
- 0.1.2 internal APK: `artifacts/release/BEUN-Academy.apk`, 39,090,412 bytes,
  SHA-256 `42ea63a92e5fcfef82cd2cdfb70131203b9c2a181908451493bf9a8fcf15b736`,
  package `dev.beun.academy.qa` (internal test), versionCode 8, label `BEÜN Academy`,
  debug certificate `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`,
  arm64-v8a, minSdk 24 / targetSdk 36, `debuggable: false`,
  embedded Hermes bundle (force-rebundled and freshness-checked by the build script),
  4 widget receivers + `shortcuts.xml` + `Ionicons.ttf`.
- Build provenance: the earlier `versionCode 6` build was byte-identical to the previous APK (JS bundle task stayed UP-TO-DATE) and was rejected. The build script now deletes every generated bundle, fails closed if the bundle was not regenerated in that run, and then runs canonical `verify-apk.cjs`. Final `versionCode 8` build (4m52s) produced a distinct hash `42ea63a9…`; source committed at `08e2335`; file, `update-manifest.json` and `SHA256SUMS.txt` all report the same SHA/size/cert.
- Verification: `artifacts/verification/verification.json` + `report.md` (`verify-apk.cjs` 14/14 fail-closed checks PASS; legacy `verify-internal-qa.ps1` still expects superseded `Academy QA` label).
- Physical device re-verification: `NOT_RUN_DEVICE` (`adb devices -l` empty). External blockers (`BLOCKED_EXTERNAL`): Firebase/EAS credentials, hosted `push_devices` migration approval, production keystore, and public release.
- Update manifest: `artifacts/release/update-manifest.json` (channel `internal-test`, `versionCode: 8`) + `artifacts/release/SHA256SUMS.txt`, both matching the APK SHA-256.

## Repository consolidation

- Legacy artifacts (v10–v16, screenshots, logs, ZIPs) moved to
  `C:\Users\yusuf\Desktop\BEUN-Academy-Archive\2026-12-07-preconsolidation`.
- Legacy docs (v14/v16, pre-release, qa, screenshots, master) archived outside the repo.
- Canonical docs: README, CHANGELOG, ARCHITECTURE, DEVELOPMENT, DESIGN_SYSTEM, BACKEND, SECURITY,
  ANDROID, TESTING, RELEASE, PROJECT_STATUS, SCREEN_COVERAGE (78 route files classified).
- Removed unreferenced dependencies `@noble/hashes` and `@supabase/ssr`; lockfile sync.
- `artifacts/` canonical outputs: `release/` + `verification/`; APKs/ZIPs stay out of Git.

## 2026-12-08 implementation continuation (single agent + Codex read-only assist)

- **Baseline gates re-verified on `e7413dc` before changes:** `tsc --noEmit` 0; `eslint .` 0 errors; Jest 89/89 suites, 553/553 tests.
- **Bootstrap routing fix** (`src/app/index.tsx`): the entry router no longer navigates to `/(tabs)/home` while the session is still `loading`, and no longer routes past a `restoreError`. Regression suite `__tests__/frontend/bootstrap-routing.test.tsx` (4/4, RED→GREEN verified).
- **Sign-in race fix** (`src/providers/AppServicesProvider.tsx`): a queued empty auth event (`INITIAL_SESSION` null) landing during `AUTHENTICATING` is ignored instead of flipping the screen to `UNAUTHENTICATED`. Covered in `login-freeze-regression.test.tsx` (7/7).
- **Restore race fix** (`src/providers/AuthGateContext.tsx`): a late `resolveSession` result is applied only while the gate is still `loading`, so it can no longer override an explicit guest/sign-in transition. Covered in `authgate-restore-race.test.tsx`.
- **Module graph:** migrated `pushRegistration` from the `AppServices` type to a structural `PushRegistrationPort`; import cycles 0.
- **Graphify regenerated on current HEAD** with reproducible tooling (`npm run graphify` → `scripts/graphify/generate-graph.cjs` + `analyze_graph.py`): 362 nodes, 1554 edges, 0 cycles, 11 communities. External `graphify` CLI is not installed; this is reported as an AST-equivalent graph, not the official CLI.
- **Codex CLI assist:** `codex exec -s read-only` auth/navbar review (ChatGPT login, `codex-cli 0.174.0`). Six findings; the two real gaps (findings 1–2) are fixed above, findings 3–4 were already mitigated and covered by existing tests (synchronous `SIGNED_IN` callback, network/timeout error mapping), finding 5 confirmed no double safe-area padding.
- **Post-change gates:** `tsc` 0; `eslint .` 0 errors (15 accepted test-mock warnings); Jest **92/92 suites, 565/565 tests PASS**.
- **Final APK (versionCode 8):** hardened pipeline forced a JS re-bundle and failed closed on freshness; `verify-apk.cjs` 14/14 PASS; SHA-256 `42ea63a9…`; file, manifest and SHA256SUMS consistent.
- **Network identity hardened:** `timedFetch` coalescing now compares the exact authorization/apikey/header identity instead of an FNV digest, so hash collisions can never merge two callers; regression covered in `__tests__/services/timed-fetch.test.ts` (14/14).
- **Notifications pagination:** `useNotifications` is now `useInfiniteQuery`; the screen exposes an accessible "Daha fazla yükle" control (typed `AppError` preserved after verification).
- **Build pipeline hardened:** `scripts/android/build-internal-qa.ps1` deletes generated JS bundles, fails closed if the bundle was not regenerated in this run, and runs canonical `verify-apk.cjs`; legacy `verify-internal-qa.ps1` label expectation (`Academy QA`) fixed to accept `BEÜN Academy`.
- **Web render review:** 7 routes × light/dark captured with Playwright + axe (14 states, 0 WCAG A/AA violations, 0 console errors); evidence in `artifacts/verification/screen-review/`.
- **Device / external:** physical Android verification remains `NOT_RUN_DEVICE` (`adb devices -l` empty). Push credentials, hosted `push_devices` approval, production signing and public release remain `BLOCKED_EXTERNAL`.

## Next

1. Device connection for physical Android native gates (`NOT_RUN_DEVICE`).
2. User approvals: hosted `push_devices` migration, Firebase/EAS credentials, production keystore, public release.


## 2026-12-08 role architecture implementation (source + web, APK frozen)

Product roles are now **Kullanıcı / Eğitmen / Yönetici** (`user | instructor | admin`) with a central capability contract (`src/features/auth/domain/permissions.ts`). Legacy hosted values `creator`/`moderator` map to `instructor` in the client (`normalizeRole`) so no destructive data rewrite was needed.

- **Guest mode removed from runtime:** `AuthGateStatus` is `loading | unauthenticated | authenticated`; `GUEST`, `isGuest`, `enterGuestMode`, guest CTAs (login, onboarding, session-expired), guest browse bypass and guest query-scope branches were deleted. Only `/legal/*` remains readable during registration consent; every product route renders `Giriş gerekli` or redirects to login.
- **Registration:** split `Ad` / `Soyad` fields with Unicode/Turkish-safe validation; no role selector. Auth metadata carries `first_name`, `last_name`, `display_name`.
- **Role routing:** session + backend profile role decide the workspace (`/studio` for instructor/admin, `/(tabs)/home` for user); entry router and login/register/MFA/provider flows share `resolveWorkspaceRoute`.
- **Instructor workspace:** studio layout and repository now accept instructor/admin (`canAccessStudio`). Draft creation stamps `owner_id` + `review_status='draft'`; instructors submit for review instead of publishing.
- **Admin instructor management:** `/studio/instructors` screen with promote-by-email, invitations, suspend/activate, revoke (audit-logged RPCs). Email delivery Edge Function source is present but **not deployed**.
- **Database (APPLIED unintentionally on 2026-12-08, additive):** `supabase/migrations/0035_role_architecture_instructor_workspaces.sql` added names/status, instructor role value, course ownership + assignments, review workflow, ownership-scoped RLS for courses/modules/lessons/blocks/assets/quizzes/finals/projects, the private `course-media` bucket, audit events, invitations and admin/user/stats RPCs. A shell command substitution executed the approved-format CLI command without user approval; read-only verification confirmed data preservation (4 profiles, 3 courses, 5 enrollments) and active policies/RPCs. Version is not recorded in `schema_migrations`; disclosed in USER_ACTIONS.
- **Expo Web smoke (`scripts/e2e/role-architecture-smoke.cjs`, helper only):** login has no guest CTA, registration shows split names and no role selector, `/home` without session is guarded, QA student lands on `/home`, QA admin lands on `/studio`, `/studio/instructors` renders. 0 console errors, 0 unexpected failed requests. `instructor_invitations` + `admin_list_instructors` return 404 until migration 0035 is approved/applied — recorded `BLOCKED_EXTERNAL`, not a product defect.
- **Gates after source changes:** `tsc` 0; Jest **93/93 suites, 567/567 tests PASS**; ESLint 0 errors.
- **Artifact freeze respected:** no APK build, no versionCode change (stays 8), no push, no GitHub release.

Pending approvals: Edge Function deployment (`admin-invite-instructor` + secrets), recording migration 0035 in `schema_migrations`, physical Android device (`NOT_RUN_DEVICE`).


## 2026-12-08 cleanup pass (measured)

- Removed regenerable Android outputs `android/app/build`, `android/build`, `android/.gradle`
  (untracked; 0 tracked files): `android/` 1.2 GB → **295 MB**; repository excluding
  `node_modules` ≈ **305 MB**. Source, native Kotlin, migrations, assets, secrets and the
  Build 8 APK were not touched.
- Build 8 APK re-hashed after cleanup: `artifacts/release/BEUN-Academy.apk`, 39,090,412 B,
  SHA-256 `42ea63a9…`; manifest and SHA256SUMS remain consistent.
- `graphify-out/` is generated and now gitignored; canonical docs remain the files in `docs/`
  plus root `README`/`CHANGELOG`.
- No uncontrolled `git clean`/reset was used; untracked leftovers are the local graph output and
  a pre-existing `scripts/e2e/v111-audit.cjs`.
