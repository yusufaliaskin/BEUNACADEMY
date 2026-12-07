# Testing

## Automated (off-device)

- `npm run typecheck` — TypeScript strict.
- `npm run lint` — ESLint flat config.
- `npm test` — Jest + React Native Testing Library. Current baseline: 77 suites / 465 tests.
- Translation coverage gate: every Turkish UI literal has an English entry.
- Contract guards: RPC/table whitelists and hosted type coverage.

## Artifact verification

Build the APK, then run the package verifier (`scripts/e2e/v16-package.cjs` or its successor).
It fails closed on label, package, versionCode, versionName, embedded bundle, shortcuts, widget
receivers, notification permission, deep link, permission minimization and signing.

## Web (helper only)

Playwright scripts under `scripts/e2e` cover flows, routes, responsive widths, visual states and
runtime checks. Web results are never native proof.

## Native device

`docs/PROJECT_STATUS.md` tracks the device matrix. Until a phone is connected, lifecycle,
navigation, permissions, widgets, shortcuts and push are `NOT_RUN_DEVICE`; push delivery is
`BLOCKED_EXTERNAL` without Firebase/EAS credentials.

## Policy

Do not weaken tests to obtain PASS. Do not claim device PASS without ADB/device evidence. Do not
hide native gaps behind mocks.
