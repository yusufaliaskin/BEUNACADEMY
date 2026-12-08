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
