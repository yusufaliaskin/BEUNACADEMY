# Testing

## Automated (off-device)

- `npm run typecheck` — TypeScript strict.
- `npm run lint` — ESLint flat config.
- `npm test -- --runInBand` — Jest + React Native Testing Library.
- `node scripts/db/test-role-and-content.cjs` — isolated PostgreSQL/PGlite fixture gate for roles,
  invitations, lesson blocks, publication reviews and Storage policy behavior.
- `node scripts/db/test-course-revision-drafts.cjs` — PGlite gate for published-course revisions:
  draft lifecycle, full topology/assessment publication (0045), learner-data removal guard with
  rollback, safe removals and quiz version bumping. Also runs the `supabase/tests/0044` and
  `0045` contract checks.
- `__tests__/studio/course-revision-editor.test.tsx` — snapshot editor adds modules, lessons,
  quizzes, finals and mini projects without mutating live rows.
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

## Expo Web screen audit

Start a fresh loopback Expo Web server with `npm run web -- --localhost --port 19007`.
Run `node scripts/e2e/implementation-screen-audit.cjs` with
`WEB_ORIGIN=http://localhost:19007`. The runner reads existing QA credentials from
the local QA environment, opens a Chromium profile per role, and writes JSON and
selected screen captures to `artifacts/verification/implementation-web/`.

Set `AUDIT_WIDE=1` for both themes. Set `AXE_JS_PATH` to the installed axe-core script
for automated accessibility checks on selected screens. The runner measures document
overflow at 320, 360, 390, 412, 768, 1024 and 1440 CSS pixels. Browser interception
applies the requested display theme and keeps application writes off hosted Supabase.
The instructor pass renders a client-side role fixture while the hosted account
retains its actual permissions. Device gates use Android evidence.

Set `BEUN_AUDIT_INTERACTIONS=1` for additional navigation and search flows.
