# V19 §28 Matrix — Independent QA Verdict (A04)

- **HEAD:** `bb68eb3` (verified `git rev-parse --short HEAD`).
- **Target audited:** `docs/qoder-v19-discovery/02_COMPLETE_SCREEN_MATRIX.md` (283 lines, by A01).
- **Mode:** read-only. No source/test/config edit, no build/install/test-run, no git mutation, no hosted query. Only this file written.
- **Overall STATUS: PARTIAL** — the route census and arithmetic are sound, the offline/gate claims all hold, and 21/22 VERIFIED_COMPLETE rows are genuinely screen-rendered. But 1 VERIFIED_COMPLETE row is overstated, 1 defect claim is factually wrong, and the suite count (132) is incorrect.

## 1. Route-diff result — CLEAN

- `find src/app -name "*.tsx"` = **87**; `_layout.tsx` = **4** (`_layout`, `(auth)`, `(tabs)`, `studio`); `+*` = **2** (`+native-intent.tsx`, `+not-found.tsx`). **87 − 4 − 2 = 81** ✓. No non-`.tsx` files under `src/app`.
- Matrix rows per domain: 8+5+7+11+6+6+12+9+6+6+3+2 = **81** ✓, one status each.
- Set-diff of my 81 on-disk routes vs the matrix's 81 route labels: **empty both directions** — no orphan route, no fabricated route, no duplicate. `(tabs)` group collapses 5, `course/[id]` expands to index/curriculum/completed/projects (4), `quiz/[id]`→index/practice/result (3): all map 1:1.
- Global tally sum 22+36+19+2+2 = 81 ✓ (before the one downgrade below).

## 2. VERIFIED_COMPLETE label audit (22 rows)

All 22 cited suites were opened; I checked for an actual `render(<Screen …/>)`, not just a repository import.

| row | evidence | verdict |
|---|---|---|
| `(auth)/login` | `login-freeze-regression` renders `<LoginScreen/>` (148,204,304,417,509); `f5` renders it too | CORRECT |
| `(auth)/verify-email` | `verify-email-screen` renders `<VerifyEmailScreen/>` (15,25); `deep-link-back` imports it | CORRECT |
| `(auth)/onboarding` | `f5` renders `<OnboardingScreen/>` (217); `onboarding-reduced-motion` imports/renders | CORRECT |
| `(tabs)/home` | `f3` renders `<HomeScreen/>` (401…557); `guest-data-isolation` renders | CORRECT |
| `(tabs)/explore` | `f3` (593,643) + `v15-discovery-catalog-ui` (232) render `<ExploreScreen/>` | CORRECT |
| `(tabs)/saved` | `f3` renders `<SavedScreen/>`; `supabase-bookmarks` is repo-only but screen is covered | CORRECT |
| `(tabs)/my-learning` | `f3` renders `<MyLearningScreen/>` | CORRECT |
| `categories/index` | `v15-discovery-catalog-ui` renders `<CategoriesScreen/>` (296) | CORRECT |
| `category/[id]` | `f3` renders `<CategoryDetailScreen/>` (574,681) | CORRECT |
| `course/[id]/index` | `f3` renders `<CourseDetailScreen/>` | CORRECT |
| `course/[id]/curriculum` | `f3` renders; `back-navigation-runtime` (125) renders `<CurriculumScreen/>` | CORRECT |
| `quiz/[id]` | `f4-learning-quiz-ui` renders `<QuizScreen/>` (1061,1077,1132) | CORRECT |
| `quiz/[id]/practice` | `quiz-practice-submit-idempotency` (60) + `auth-required-actions` render `<QuizPracticeScreen/>` | CORRECT |
| `final/[courseId]` | `final-assessment-ui` renders `<FinalAssessmentScreen/>` (50) | CORRECT |
| `profile/edit` | `f5` renders `<EditProfileScreen/>` (501,525); `back-nav` (106) | CORRECT |
| `settings/legal-document/[id]` | `legal-document-retry` renders `<LegalDocumentScreen/>` (23) | CORRECT |
| `settings/support` | 4 of 5 cited suites render `<SupportScreen/>`/`<SupportRoute/>`; richest coverage | CORRECT |
| `studio/index` | `v15-studio-ui` renders `<AdminWorkspaceScreen/>` (139) + `<InstructorWorkspaceScreen/>` (121) = the route split | CORRECT |
| `studio/courses` | `v15-studio-ui` renders `<StudioScreen/>` (359,365); `f5` (755,763,820) | CORRECT |
| **`studio/[courseId]/revision`** | **NO test imports/renders `CourseRevisionScreen` or the route file.** `course-revision-editor` renders only the child `<CourseRevisionEditor/>`; `course-revision-repository` is data-layer | **OVERSTATED → DOWNGRADE** |
| `studio/review` | `v15-studio-ui` renders `<ContentReviewScreen/>` (499); `back-nav` (104) | CORRECT |
| `legal/[id]` | `legal-document-retry` renders `<LegalDocumentScreen/>` (23); `public-routes` tests the guard fn | CORRECT |

**Downgraded: 1 of 22.** Corrected global tally: **VERIFIED_COMPLETE 21 · IMPLEMENTED_NOT_VERIFIED 37 · PARTIALLY_IMPLEMENTED 19 · UNKNOWN 2 · NOT_APPLICABLE 2 = 81.**

## 3. Six high-stakes claims

1. **SearchScreen has no loading state — REFUTED (and the matrix repeats this error).** `SearchScreen.tsx:429-434` renders `testID="search-loading-skeleton"` with three `<Skeleton/>` gated on `isSearching` (`:98` `useState`, `:430`). It has no `isLoading`/`useDelayedLoading` token, but it *does* have a loading affordance. Matrix row §2 states `L=N` "no in-flight/loading state" — that is a **false defect**; SearchScreen's loading gap is overstated (label PARTIALLY still defensible on the untested `searchHistoryRepository`, but not on this reason).
2. **`index.tsx:78-80` plain Text — CONFIRMED.** Lines 77-79 render `{restoreError ?? '…uzun sürüyor.'}` inside a bare `<Text variant="body">`, no `ErrorState`; a retry `Button` follows (80-98). Matrix correct.
3. **`session-expired` no suite — CONFIRMED (screen).** `grep app/session-expired|SessionExpiredRoute __tests__` → exit 1. Only `v15-account-ui.test.tsx:235-237` names the route string, exercising `AuthSceneLayout`, never the screen file. Matrix `NONE`/`IMPLEMENTED_NOT_VERIFIED` correct.
4. **4 PreferenceSectionScreen routes blank while loading — CONFIRMED.** `:78` `isError → ErrorState`, `:83` `prefs ? (…)` , `:286` `: null`. Error branch exists; not-error + not-loaded renders null body. Matrix correct.
5. **SyncOutboxPort declared, never supplied — CONFIRMED.** `contracts/repositories.ts:215 export interface SyncOutboxPort`; `grep SyncOutbox|outbox appServices.ts` → exit 1 (no reference). `models.ts` only defines outbox *types*. No route has an outbox; `saved` bookmark writes (and every mutation) are cache-only and lost offline. Matrix correct.
6. **AuthSceneBoundary real gate + studio split — CONFIRMED.** `AuthSceneBoundary.tsx:111` `PUBLIC_ROOT_SCENES.has(route.name)`, `:112` `isPublicUnauthenticatedRoute(pathname)`, `:113` `isAuthenticated` → `AuthenticatedScene`. `studio/_layout.tsx` declares `ADMIN_ROUTES`/`INSTRUCTOR_ROUTES` and enforces the instructor-or-admin gate then per-section split. Matrix correct.

## 4. Suite-count resolution

- `__tests__/**/*.test.{ts,tsx}` = **128** (72 `.ts` + 56 `.tsx`).
- `src/**/*.test.{ts,tsx}` = **1** (`courseCoverService.test.ts`).
- Repo-wide `*.test.ts*` = **129** (73 + 56).
- `__tests__/native` has **4 non-Jest** files (`ApkAbiCompatibilityTest.java`, `test_apk_native_compat.py`, `apk-badging.node.cjs`, `release-signing-verification.node.cjs`) + 1 `.pyc`; those are not Jest suites.
- **128 + 4 = 132** ⇒ the matrix author counted the 4 native non-Jest helpers as suites and mislabeled the scope. **The matrix's "132 suites under `__tests__/`" is FALSE.**
- **The "129" pass is correct and IS the comparable number** for the historical "129 suites / 787 tests" Jest baseline (repo-wide Jest files). 132 is not comparable to it.

## 5. Padding verdict — matrix author CORRECT, prior pass WRONG

Numeric-literal scan of `ProjectListScreen.tsx` style block: zero raw `padding`/`margin`/`gap` numeric values — all use `SPACING.*`/`RADIUS.*` tokens (`:131-139`, e.g. `gap: SPACING.md`, `marginTop: SPACING.xs`). The only `: <digit>` hits are `flex: 1`/`minWidth: 0`, which are not paddings. The prior pass's "5 literal paddings" is **not reproducible** → OUTDATED_ARTIFACT. Matrix recorded this correctly.

## 6. MISSED / additional findings (P1-or-worse)

- **M1 (the downgrade, §2):** `studio/[courseId]/revision` marked VERIFIED_COMPLETE on Editor+repo evidence only; the screen component and route are never rendered in tests → reclassify IMPLEMENTED_NOT_VERIFIED.
- **M2 (false defect):** SearchScreen `L=N` is wrong (§3.1) — a skeleton exists. Matrix overstates this gap; fix the defect text so the orchestrator does not "fix" a non-issue.
- **M3 (residual risk, not verifiable here):** studio role gate is client-side (`ADMIN_ROUTES`/`INSTRUCTOR_ROUTES` in the layout); server-side `is_admin`/ownership is asserted by comment only. This pass ran **zero hosted queries**, so RLS parity for the 12 studio routes is carried from the prior pass, not independently re-proven — keep as an open native/RLS risk, not VERIFIED.
- **M4:** `support-request-idempotency` (features/ `.test.ts`) is repository/idempotency coverage, not a screen render; `support` row is still VERIFIED_COMPLETE via the other 4 render suites — note so future passes don't credit the repo-only suite alone.
- **M5:** Both `settings/legal-document/[id]` and `legal/[id]` cite the same `LegalDocumentScreen`/`legal-document-retry` render. Legitimate, but they are one component under two guards, not two independently-tested screens.

## Repro commands (all read-only)
`find src/app -name "*.tsx" | wc -l` → 87 · `find src/app -name "_layout.tsx" | wc -l` → 4 · `find src/app -name "+*" | wc -l` → 2 · `find . -path ./node_modules -prune -o -name "*.test.ts" -print -o -name "*.test.tsx" -print | wc -l` → 129 · `find __tests__ -name "*.test.ts" -o -name "*.test.tsx" | wc -l` → 128 · `grep -n "isSearching" src/features/search/ui/SearchScreen.tsx` → :98,:430 · `grep -rn "SessionExpiredRoute" __tests__` → empty.

## Model identifier disclosure
The dispatch brief states the free **`efficient`** model. I could **not** verify my own runtime model in-session — no exposed model field is available to me here, and I will not invent one. Reported from the brief only, flagged as unverified.
