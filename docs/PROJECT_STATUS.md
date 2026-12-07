# Project Status

Product: BEÜN Academy · Version: 0.1.2 · VersionCode: 3

## Gates

| Gate | Status | Evidence |
|---|---|---|
| G0 Existing project preserved | PASS | Previous commits preserved; source consolidated, nothing reset |
| G1 Repository clean/organized | PARTIAL | Legacy artifacts/docs moved outside repo; v15 artifact lock pending |
| G2 Version 0.1.2 consistent | PASS | package/app config/Android/About normalized |
| G3 Branding | PASS (source) | BEÜN Academy label, safe-zone icons; launcher masks NOT_RUN_DEVICE |
| G4 Secure persistent session | SOURCE PASS | unit tests; native lifecycle NOT_RUN_DEVICE |
| G5 Splash/startup | SOURCE PASS | watchdog + bounded intro; device NOT_RUN_DEVICE |
| G6 Navbar/navigation | SOURCE PASS | persistent tab bar; device NOT_RUN_DEVICE |
| G7 All screens reviewed | PARTIAL | source inventory in SCREEN_COVERAGE (78 routes); responsive harness started but produced no result (BLOCKED_ENVIRONMENT); native visual pass NOT_RUN_DEVICE |
| G8 Light/dark | NOT_RUN_DEVICE | tokens in place |
| G9 Responsive/safe area | NOT_RUN_DEVICE | token/safe-area contracts in place |
| G10 Motion | PARTIAL | existing presets; device NOT_RUN_DEVICE |
| G11 Permission lifecycle | SOURCE PASS | central manager; device NOT_RUN_DEVICE |
| G12 Push delivery | BLOCKED_EXTERNAL | Firebase/EAS credentials missing |
| G13 Widgets | SOURCE PASS | APK receivers verified; launcher NOT_RUN_DEVICE |
| G14 Shortcuts | SOURCE PASS | APK resource verified; launcher NOT_RUN_DEVICE |
| G15 Offline behavior | PARTIAL | identity restore; content cache device check pending |
| G16 Backend/RLS | PASS | unchanged security contract |
| G17 Security regression | PASS | Jest/contracts, manifest review |
| G18 Performance measured | NOT_RUN_DEVICE | no release-device baseline |
| G19 Memory/battery | NOT_RUN_DEVICE | no device profiling |
| G20 Standalone APK | PASS (internal) | embedded bundle verified |
| G21 Production signing | BLOCKED_EXTERNAL | needs user-approved keystore |
| G22 GitHub update pipeline | PARTIAL | workflow exists; signing secrets pending |
| G23 Physical Android QA | NOT_RUN_DEVICE | no ADB device |
| G24 Legal/release prerequisites | BLOCKED_EXTERNAL | brand/legal/Play approvals |

## Current automated baseline

- TypeScript 0 errors; ESLint 0 errors; Jest 77 suites / 465 tests PASS.
- 0.1.2 internal APK: `artifacts/release/BEUN-Academy.apk`, 38,904,199 bytes,
  SHA-256 `5bea8a0041f1e6198916846a171ae3c67dc82f5dab800bb0e2f46e050df845ff`,
  package `dev.beun.academy.qa` (internal test), versionCode 3, label `BEÜN Academy`,
  debug certificate `fac61745…033b9c`, arm64-v8a, minSdk 24 / target 36.
- Verification: `artifacts/verification/verification.json` + `report.md` (fail-closed checks).
- Update manifest: `artifacts/release/update-manifest.json` (channel `internal-test`).

## Repository consolidation

- Legacy artifacts (v10–v16, screenshots, logs, ZIPs) moved to
  `C:\Users\yusuf\Desktop\BEUN-Academy-Archive\2026-12-07-preconsolidation`.
- Legacy docs (v14/v16, pre-release, qa, screenshots, master) archived outside the repo.
- Canonical docs: README, CHANGELOG, ARCHITECTURE, DEVELOPMENT, DESIGN_SYSTEM, BACKEND, SECURITY,
  ANDROID, TESTING, RELEASE, PROJECT_STATUS, SCREEN_COVERAGE (78 route files classified).
- Removed unreferenced dependencies `@noble/hashes` and `@supabase/ssr`; lockfile sync.
- `artifacts/` canonical outputs: `release/` + `verification/`; APKs/ZIPs stay out of Git.

## Next

1. Re-run gates after version/cleanup changes and build 0.1.2 internal APK.
2. Device connection for native gates.
3. User approvals: hosted push migration, Firebase/EAS credentials, production keystore, public
   release.
