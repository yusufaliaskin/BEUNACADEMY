# V16 Performance

## Measured in this pass

- TypeScript compile: 0 errors.
- ESLint: 0 errors (10 pre-existing warnings in untouched test fixtures).
- Jest: 77 suites / 465 tests, all passing in 42.7 s.
- APK size / embedded bundle size: recorded in `artifacts/v16/verification.json` after build.

## Device measurements

Cold start, warm start, TTI, JS/UI thread, frame drops, memory, CPU, battery and network
profiles require a release APK on physical hardware. No ADB device was connected:
**NOT_RUN_DEVICE**. No FPS or duration claim is made.

## Code-level changes in this pass

- Startup blocks only on theme preference, secure session restore and navigation readiness.
  Catalog data is still loaded by the screens' skeletons; the splash never waits for it.
- The native splash has a 3 s watchdog; the intro layer has bounded JS unmount.
- Widget refresh is event-driven (account-scoped learner-courses cache, account switch,
  foreground) with an 800 ms debounce; no polling and no `updatePeriodMillis`.
- Push registration is skipped unless permission is already granted and a project id exists;
  it never blocks startup and never prompts.
- Google photo picker is used instead of broad storage permissions.
- Duplicate AppState consumers remain feature-scoped (video/study/skeleton/app-lock); each
  removes its subscription on unmount.

## Next measurements (device)

`adb shell am start -W`, `dumpsys gfxinfo`, Android Studio profiler, and network request counts
for the cold-start and tab-switch paths.
