# Screen Coverage

Route inventory generated from `src/app`.

Status: `NOT_RUN_DEVICE` means native visual/interaction verification awaits a connected phone; web renders are not native proof.

## 2026-12-08 source verification (device status unchanged)

Source-level logic was re-verified for these surfaces with regression tests; native runtime status stays `NOT_RUN_DEVICE`.

| Surface | Source finding | Evidence |
|---|---|---|
| Splash / entry router (`index`, `_layout`) | Routed to tabs during session restore and hid `restoreError`; fixed to wait for resolution | `__tests__/frontend/bootstrap-routing.test.tsx` 4/4 |
| Login / MFA (`(auth)/login`) | Queued empty auth event could flip `AUTHENTICATING` to `UNAUTHENTICATED`; fixed, real `SIGNED_OUT` still honored | `__tests__/features/login-freeze-regression.test.tsx` 8/8 |
| Session restore (`AuthGateContext`) | Late restore result could override guest/sign-in; guarded to apply only while `loading` | `__tests__/features/authgate-restore-race.test.tsx` |
| Home (`(tabs)/home`) | Infinite-query effects re-ran each render; now use stable primitives | `f3-discovery-course` + `guest-data-isolation` 33/33 |
| Sign-out / revocation | External revocation now clears widget data like explicit sign-out | `auth-signout-widgets` suite |
| Shared primitives | Button/IconButton/TextField/PasswordField/SearchField a11y contracts pinned | `__tests__/design-system/primitives-a11y-contract.test.tsx` 5/5 |
| Notifications (`/notifications`) | Cursor pagination existed in the repo but the screen never used it; hook moved to `useInfiniteQuery` and an accessible "Daha fazla yükle" control added | `f5-personal-auth` + `v15-account-ui` + `guest-data-isolation` + `translation-coverage` 37/37 |

## 2026-12-08 web render pass (helper surface, not native proof)

Expo Web (390×844, Playwright + axe-core) rendered 7 routes × light/dark = 14 states: `/login`, `/home`, `/explore`, `/search`, `/categories`, `/settings`, `/profile`.

- Result: 14/14 captured, **0 axe WCAG 2.0 A/AA violations, 0 console errors**, 0 failed pages.
- Guest Home shows the public CTA card (no fake Continue Learning); Explore/Search show real catalog data.
- `/settings` correctly renders the "Giriş gerekli" guard for unauthenticated users.
- Evidence: `artifacts/verification/screen-review/` (14 PNG + `screen-review.json`).
- These routes are `WEB_RENDER_PASS`; Android render stays `NOT_RUN_DEVICE`.



| Route | Family | Status |
|---|---|---|
| `(auth)/_layout` | layout-only | NOT_RUN_DEVICE |
| `(auth)/callback` | redirect/layout helper | NOT_RUN_DEVICE |
| `(auth)/login` | auth screen | NOT_RUN_DEVICE |
| `(auth)/onboarding` | auth screen | NOT_RUN_DEVICE |
| `(auth)/register` | auth screen | NOT_RUN_DEVICE |
| `(auth)/reset-password` | auth screen | NOT_RUN_DEVICE |
| `(auth)/verify-email` | auth screen | NOT_RUN_DEVICE |
| `(tabs)/_layout` | layout-only | NOT_RUN_DEVICE |
| `(tabs)/explore` | tab screen | NOT_RUN_DEVICE |
| `(tabs)/home` | tab screen | NOT_RUN_DEVICE |
| `(tabs)/my-learning` | tab screen | NOT_RUN_DEVICE |
| `(tabs)/saved` | tab screen | NOT_RUN_DEVICE |
| `(tabs)/search` | tab screen | NOT_RUN_DEVICE |
| `+native-intent` | redirect/layout helper | NOT_RUN_DEVICE |
| `+not-found` | redirect/layout helper | NOT_RUN_DEVICE |
| `_layout` | layout-only | NOT_RUN_DEVICE |
| `announcements` | real screen | NOT_RUN_DEVICE |
| `categories/index` | real screen | NOT_RUN_DEVICE |
| `category/[id]` | real screen | NOT_RUN_DEVICE |
| `course-preview/[id]` | real screen | NOT_RUN_DEVICE |
| `course/[id]/completed` | real screen | NOT_RUN_DEVICE |
| `course/[id]/curriculum` | real screen | NOT_RUN_DEVICE |
| `course/[id]/index` | real screen | NOT_RUN_DEVICE |
| `course/[id]/projects` | real screen | NOT_RUN_DEVICE |
| `dev/gallery` | developer-only | NOT_RUN_DEVICE |
| `dev/glass-lab` | developer-only | NOT_RUN_DEVICE |
| `final/[courseId]` | real screen | NOT_RUN_DEVICE |
| `index` | redirect/layout helper | NOT_RUN_DEVICE |
| `learning-paths/[id]` | real screen | NOT_RUN_DEVICE |
| `learning-paths/index` | real screen | NOT_RUN_DEVICE |
| `legal/[id]` | real screen | NOT_RUN_DEVICE |
| `lesson/[id]` | real screen | NOT_RUN_DEVICE |
| `notifications/index` | real screen | NOT_RUN_DEVICE |
| `profile/edit` | real screen | NOT_RUN_DEVICE |
| `profile/highlights` | real screen | NOT_RUN_DEVICE |
| `profile/index` | real screen | NOT_RUN_DEVICE |
| `profile/liked-courses` | real screen | NOT_RUN_DEVICE |
| `profile/notes` | real screen | NOT_RUN_DEVICE |
| `projects/[id]` | real screen | NOT_RUN_DEVICE |
| `projects/index` | real screen | NOT_RUN_DEVICE |
| `quiz-history/[attemptId]` | real screen | NOT_RUN_DEVICE |
| `quiz-history/index` | real screen | NOT_RUN_DEVICE |
| `quiz/[id]` | real screen | NOT_RUN_DEVICE |
| `quiz/[id]/practice` | real screen | NOT_RUN_DEVICE |
| `quiz/[id]/result` | real screen | NOT_RUN_DEVICE |
| `session-expired` | real screen | NOT_RUN_DEVICE |
| `settings/about` | account screen | NOT_RUN_DEVICE |
| `settings/accessibility` | account screen | NOT_RUN_DEVICE |
| `settings/app-lock` | account screen | NOT_RUN_DEVICE |
| `settings/appearance` | account screen | NOT_RUN_DEVICE |
| `settings/calendar` | account screen | NOT_RUN_DEVICE |
| `settings/consents` | account screen | NOT_RUN_DEVICE |
| `settings/email` | account screen | NOT_RUN_DEVICE |
| `settings/help` | account screen | NOT_RUN_DEVICE |
| `settings/history` | account screen | NOT_RUN_DEVICE |
| `settings/index` | account screen | NOT_RUN_DEVICE |
| `settings/language` | account screen | NOT_RUN_DEVICE |
| `settings/learning` | account screen | NOT_RUN_DEVICE |
| `settings/legal` | account screen | NOT_RUN_DEVICE |
| `settings/legal-document/[id]` | account screen | NOT_RUN_DEVICE |
| `settings/mfa` | account screen | NOT_RUN_DEVICE |
| `settings/notifications` | account screen | NOT_RUN_DEVICE |
| `settings/password` | account screen | NOT_RUN_DEVICE |
| `settings/permissions` | account screen | NOT_RUN_DEVICE |
| `settings/privacy` | account screen | NOT_RUN_DEVICE |
| `settings/reminders` | account screen | NOT_RUN_DEVICE |
| `settings/saved-lessons` | account screen | NOT_RUN_DEVICE |
| `settings/security` | account screen | NOT_RUN_DEVICE |
| `settings/stats` | account screen | NOT_RUN_DEVICE |
| `settings/study-plan` | account screen | NOT_RUN_DEVICE |
| `settings/support` | account screen | NOT_RUN_DEVICE |
| `settings/update` | account screen | NOT_RUN_DEVICE |
| `settings/widgets` | account screen | NOT_RUN_DEVICE |
| `studio/[courseId]` | admin screen | NOT_RUN_DEVICE |
| `studio/_layout` | layout-only | NOT_RUN_DEVICE |
| `studio/index` | admin screen | NOT_RUN_DEVICE |
| `studio/manage` | admin screen | NOT_RUN_DEVICE |
| `studio/support` | admin screen | NOT_RUN_DEVICE |


## 2026-12-08 role/workspace coverage record (Expo Web helper; device NOT_RUN_DEVICE)

| Route / surface | Role | Web render | Evidence | Status |
|---|---|---|---|---|
| `/login` | guest→auth | Light | `artifacts/verification/web-role-smoke/login-light.png` | `WEB_LIVE_RENDER_PASS` (guest CTA absent) |
| `/register` | guest→auth | Light | `register-light.png` | `WEB_LIVE_RENDER_PASS` (Ad/Soyad, no role selector) |
| `/home` without session | unauthenticated | Light | `protected-home-unauthenticated.png` | guarded (no guest browse) |
| `/home` | user (QA fixture) | Dark | `student-home.png` | `WEB_LIVE_RENDER_PASS` |
| `/studio` | admin (QA) | Dark | `admin-studio.png` | `WEB_LIVE_RENDER_PASS` |
| `/studio/instructors` | admin (QA) | Dark | `admin-instructors.png` | route `PASS`; directory data `BLOCKED_EXTERNAL` until migration 0035 |
| Instructor workspace `/studio` | instructor | — | repository/layout guards + unit tests | `SOURCE_PASS`; live instructor fixture `NOT_RUN` |
| Review/publish split | instructor vs admin | — | `useSubmitCourseForReview`, publish trigger in 0035 | `SOURCE_PASS`; DB trigger not applied |

Smoke runner: `PW_PATH=<playwright> node scripts/e2e/role-architecture-smoke.cjs` → `artifacts/verification/web-role-smoke/role-smoke.json`. Expo Web ≠ native proof; Android remains `NOT_RUN_DEVICE`.

## 2026-12-08 post-migration live web pass (helper only)

Migration 0035 is live; the following admin routes rendered real data with the QA admin account
(0 console errors, 0 failed requests):

| Route | Evidence | Status |
|---|---|---|
| `/studio` | `admin-studio.png` | `WEB_LIVE_RENDER_PASS` |
| `/studio/instructors` | `admin-instructors.png` | `WEB_LIVE_RENDER_PASS` (live directory data) |
| `/studio/users` | `admin-users.png` | `WEB_LIVE_RENDER_PASS` (search/detail RPC) |
| `/studio/review` | `admin-review.png` | `WEB_LIVE_RENDER_PASS` (review queue empty state or items) |

Legacy QA accounts without split names are correctly routed to `/profile/complete-name`
(`profile-complete-name.png`). Physical Android remains `NOT_RUN_DEVICE`.

## 2026-12-08 live role lifecycle (hosted backend, self-restoring)

`node scripts/e2e/role-lifecycle-check.cjs` (QA admin credentials, no secrets printed):

| Step | Result |
|---|---|
| Admin sign-in | `PASS` |
| Find QA student (`admin_list_users`) | `PASS` (role=user) |
| Promote to instructor (`admin_promote_instructor`) | `PASS` |
| Role visible as instructor | `PASS` |
| Revoke (`admin_revoke_instructor`) | `PASS` |
| Role restored to user | `PASS` |

Evidence: `artifacts/verification/role-lifecycle/role-lifecycle.json`. This exercises the real
hosted authorization and audit path; it is not a fixture. Physical Android remains
`NOT_RUN_DEVICE`.

## Codex working-tree audit

The audit runner discovers Expo Router files under `src/app`, skips layout-only files
and the native intent handler, and opens each screen in Chromium. Per-role and per-theme
JSON includes the screen classification, viewport measurements, selected axe results,
and sanitized browser diagnostics. Captures and JSON live in
`artifacts/verification/implementation-web-current/`. The targeted integration pass
is in `artifacts/verification/implementation-web-integrated/`.

User and admin screens use existing QA accounts and hosted reads. The instructor browser
pass uses a local profile-role fixture. The isolated SQL suite covers instructor authorization.
See the implementation report for empty/fixture states and remaining external gates.

The continuation audit opened 82 screens across 91 role and route combinations.
The targeted Chromium runs exercise revision editing and publication with
in-memory RPC fixtures, and cover selection with a Storage and metadata fixture.
Evidence is in `implementation-continuation-web/`, `implementation-revision-web/`
and `implementation-cover-web/` under `artifacts/verification/`.


## 2026-12-09 source inventory reconciliation

`src/app` currently contains **81 route files** (layouts, `+not-found` and
`+native-intent` excluded). The five routes below were added by the role and revision work
and were missing from the table above; their native status is unchanged (`NOT_RUN_DEVICE`).

| Route | Family | Status |
|---|---|---|
| `studio/content` | instructor workspace | NOT_RUN_DEVICE |
| `studio/courses` | instructor workspace | NOT_RUN_DEVICE |
| `studio/statistics` | instructor workspace | NOT_RUN_DEVICE |
| `studio/revision-reviews` | admin revision queue | NOT_RUN_DEVICE |
| `studio/[courseId]/revision` | instructor/admin revision editor and review | WEB_FIXTURE_PASS (2026-12-09), NOT_RUN_DEVICE |

`/dev/gallery` and `/dev/glass-lab` are development-only routes; both redirect to `/(tabs)/home`
outside `__DEV__`.

The latest light/dark browser matrix has 182 records across 82 screen files
in `implementation-product-web/`. Revision and cover interaction evidence is
in `implementation-product-revision/` and `implementation-product-cover/`.
The independent read-only admin queue run records the hosted RPC availability in
`implementation-product-admin-read/`.
The targeted `implementation-product-authoring-final/` run also verifies module,
lesson, quiz, final and project authoring, submission, approval and publication
with an in-memory fixture. It checks the private video control before and after a
draft save and captures single-line tab labels at 320 and 390 pixels.

## 2026-12-10 visual review

`implementation-refinement-all/` contains 182 Chromium captures covering 82 route
files across roles and both themes. Contact sheets in `implementation-refinement-visual/`
were reviewed for hierarchy, alignment, states, and spacing. Captures include expected
guards, missing legal/receipt fixture data, and loading states. A loading capture
does not verify the final visual state. Firefox and WebKit separately exercised
login-to-registration and the unauthenticated Home guard.

## 2026-12-12 frontend defect closure (source tests only, device unchanged)

| Surface | Source finding | Evidence |
|---|---|---|
| Legal document (`legal/[id]`, `settings/legal-document/[id]`) | Error retry called `router.back()` instead of reloading; skeleton flashed for fast loads | `__tests__/frontend/legal-document-retry.test.tsx` 2/2 |
| Support (`settings/support`) | A failed submit replaced the loaded request list with a shared load-error card | `__tests__/frontend/support-submit-error.test.tsx` |
| Quiz practice (`quiz/[id]/practice`) | A mid-flight retry generated a new client attempt id, creating a second practice attempt | `__tests__/frontend/quiz-practice-submit-idempotency.test.tsx` |
| Final (`final/[courseId]`) | A submit retry generated a new client attempt id, creating a second graded attempt | `__tests__/frontend/final-assessment-ui.test.tsx` (retry id case) |

## 2026-12-13 V13-A01-2 frontend defect closure (source tests only, device unchanged)

| Surface | Source finding | Fix | Evidence |
|---|---|---|---|
| All back affordances | The repo invariant "a back control must check history before `router.back()`" existed only inside `LegalDocumentScreen`; screens reachable as a fresh entry (e-mail link, push, share link) rendered a chevron that silently did nothing | New `useSafeBack(fallback)` in `src/design-system/navigation/useSafeBack.ts`, exported from the navigation barrel | `__tests__/frontend/deep-link-back.test.tsx` 3/3 |
| `auth/verify-email` | Dead back chevron — an e-mail-link entry always has empty history | `onBack={goBack}` | `deep-link-back.test.tsx` case 1 |
| `learning/lesson`, `notifications/announcements`, `courses/course-detail`, `courses/course-preview` | Same dead back chevron on push/share/continue-learning deep-link entries (8 call sites, both course-detail branches) | `onBack={goBack}` | `deep-link-back.test.tsx` + `bootstrap-routing`, `f3-discovery-course` regressions |
| `course-likes/liked`, `assessment/quiz-practice`, `assessment/final` | Auth-required and unavailable states were terminal: copy said "sign in" with no control, and quiz practice conflated "not signed in" with "network failure" | `ErrorState` gained an optional `actionLabel`/`onAction` forward action; three screens gained "Giriş Yap" / "Sınav Geçmişi" actions and the practice guard was split into two branches | `__tests__/frontend/auth-required-actions.test.tsx` 2/2, `primitives.test.tsx` 10/10 |

Motion/reduced-motion pass: splash, onboarding, login, tab transitions, stack push/pop, modal,
bottom sheet, filter sheet, course card, video player, quiz, progress, skeleton, success and error
feedback, keyboard and theme transitions, pull-to-refresh and press feedback all route through
`src/design-system/motion` (`useMotionConfig().reduceMotion`) or bounded one-shot animations; no
new behaviour was missing and nothing needed a fix. Bottom-tabs `animation` is left at the
react-navigation default `'none'`, which already satisfies reduced motion. No looping animation or
continuous GPU work was found on any data screen.
`src/design-system/navigation/BeunTabBar.android.tsx:14` keeps its documented `glassEnabled={false}`
fallback pending a physical-device gate; not a source defect.

## 2026-12-13 V13-A01-3 back-navigation class closure (source tests only, device unchanged)

The V13-A01-2 pass fixed ten screens and stopped there. Independent QA confirmed the same shape
survives elsewhere: a repo-wide scan found **96 raw `router.back()` sites in 57 owned files**. The
mapping was taken from the route wrappers, not file names: 90 route files under `src/app/**` each
re-export one `src/features/<domain>/ui/*Screen.tsx`, and `app.config.ts` declares no `linking`
override, so every route is URL-openable on Expo Web; `src/features/notifications/domain/routeAllowlist.ts`
additionally admits push taps to `/(tabs)/*`, `/course/[id]`, `/notifications`, `/calendar`,
`/profile`. A cold entry on any of them had a dead back chevron.

Fix landed at the primitive layer: `src/design-system/navigation/safeBack.ts` now owns the
`canGoBack()` check, `useSafeBack` delegates to it, and `BackButton` mounts a history-aware default
when a caller passes no handler, so an omitted `onBack` can no longer render a dead control. 92
literal sites became `safeBack(router, <route parent>)` with per-domain fallbacks (`/settings`,
`/studio`, `/profile`, `/quiz-history`, `/projects`, `/categories`, `/(tabs)/*`, `/(auth)/login`)
instead of always `/`; the four hand-written guards (`LegalDocumentScreen`, three `src/app/studio`
route files) were collapsed onto the primitive. No screen layout, style or route was changed.

| Guard | Rule | Evidence |
|---|---|---|
| `__tests__/frontend/back-navigation-guard.test.ts` | No `router.back()` and no duplicated `canGoBack` check may exist outside the primitive; `src/features/updates/**` is the only excluded path (owned by the Android agent) | 2/2, red with 96 + 8 offending `file:line` entries before the migration |

Remaining unguarded by ownership: `UpdateSettingsScreen.tsx:37,49,57` → `NEEDS-A02`.
