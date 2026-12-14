# BEÜN Academy — Complete Per-Route Screen Matrix (V19 §28)

- **HEAD:** `bb68eb3` ("Encode invitation delivery outcomes in the directory row"), verified via `git rev-parse HEAD` → `bb68eb35f950fddd0ab51282929c1b20ee658e03`.
- **Generated:** 2026-12-14 by A01 (frontend & design), read-only analysis pass.
- **Scope:** all **81 navigable routes** derived from `src/app` (87 `.tsx` files − 4 `_layout.tsx` − 2 `+*` files). Route→screen mapping, role gates, repositories, RPC/table dependencies and loading/empty/error/offline handling were read from source at this HEAD; test attribution comes from parsing the 132 suites under `__tests__/` for screen imports, testID literals and data-module imports.
- **Meaning of statuses:** every status column describes **source + test maturity only**. **Every one of the 81 routes is `NOT_RUN_DEVICE` for native behaviour** — no row here is evidence of on-device rendering, gesture, or Liquid Glass behaviour (`docs/SCREEN_COVERAGE.md:5,29`). Web renders in that doc are helper surfaces, never native proof.
- **Exclusion honoured:** `src/app/dev/**` contain *intentional* demo defects (dead handlers, deliberate error card, hardcoded glass colours) and are `__DEV__`-gated redirects outside dev (`docs/SCREEN_COVERAGE.md:196`); listed for completeness, **NOT_APPLICABLE** for defect reporting, excluded from the hotlists.
- **Graphify not used:** `graphify-out/GRAPH_REPORT.md` reports "Built from commit: `8379da3d`" — 5 commits stale at `bb68eb3`. No graphify mode was run; all facts come from direct source reads. Because `graphify tests` false-negatives on `InstructorDirectoryScreen`, test attribution parsed `__tests__` directly and confirms that screen *is* covered by `frontend/instructor-invitation-ui.test.tsx`.

## Legend

`L`/`E`/`ES` = loading state, empty state, dedicated `ErrorState`. `Y` present · `N` absent · `~` partial/weak · `–` not applicable to this surface. Enforcement points: **ASB** = `src/providers/AuthSceneBoundary.tsx` (`:111` public-root allowlist, `:112` public-path allowlist, `:113` authenticated gate, wrapped by `src/app/_layout.tsx:57-61`); **SL** = `src/app/studio/_layout.tsx` (`:41` instructor-or-admin, `:52-54` per-section admin/instructor split via `ADMIN_ROUTES`/`INSTRUCTOR_ROUTES`); **in-screen** = `useAuthGate` / personal-account scope guard inside the screen. Offline: no route has an outbox — `SyncOutboxPort` is declared (`src/contracts/repositories.ts:215`) but never supplied (`src/services/integration/appServices.ts:217`), no `persistQueryClient`; so offline = `OfflineBanner` + in-memory react-query cache only. "cache-only" below means exactly that: **no** offline write support.

## 1. Auth & session (8)

| route | screen file | role gate + enforcement | primary repository | backend dependency | loading | empty | error | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `(auth)/login` | `src/features/auth/ui/LoginScreen.tsx` | public root `(auth)` — ASB:111 | `supabaseAuthRepository` | GoTrue password + MFA challenge | Y | – | ~ inline notices | – | `login-freeze-regression` 8/8, `f5-personal-auth` | VERIFIED_COMPLETE | MFA/lockout flow source-tested only |
| `(auth)/register` | `RegisterScreen.tsx` | ASB:111 | `supabaseAuthRepository`, `legalRepository` | GoTrue signup, `legal_documents`, `user_legal_acceptances` | Y | E | ~ notices, no `ErrorState` | – | `f5-personal-auth`, `back-navigation-runtime` | IMPLEMENTED_NOT_VERIFIED | consent-fetch failure has no retry affordance |
| `(auth)/verify-email` | `VerifyEmailScreen.tsx` | ASB:111 | `supabaseAuthRepository` | GoTrue confirm | N | – | N | – | `verify-email-screen`, `deep-link-back` 3/3 | VERIFIED_COMPLETE | no pending/in-flight indicator during confirm |
| `(auth)/reset-password` | `ResetPasswordScreen.tsx` | ASB:111 | `supabaseAuthRepository` | GoTrue recover | Y | – | ~ notices | – | `f5-personal-auth` | IMPLEMENTED_NOT_VERIFIED | token-expiry vs network failure not distinguished |
| `(auth)/callback` | `AuthCallbackScreen.tsx` | ASB:111 | `supabaseAuthRepository` | GoTrue PKCE exchange | N | – | ES | – | `f5-personal-auth` | IMPLEMENTED_NOT_VERIFIED | exchange has no loading state while redirecting |
| `(auth)/onboarding` | `OnboardingScreen.tsx` | ASB:111 | none | none (local) | N | – | N | n/a | `f5-personal-auth`, `onboarding-reduced-motion` | VERIFIED_COMPLETE | none (no backend surface) |
| `index` | `src/app/index.tsx` (inline) | public root — ASB:111 (unguarded) | none | none | Y | – | ~ | – | `bootstrap-routing` 4/4, `brand-intro-splash` | PARTIALLY_IMPLEMENTED | session-restore failure rendered as plain `Text` at `src/app/index.tsx:78-80`, not `ErrorState` |
| `session-expired` | `src/app/session-expired.tsx` (inline) | public root — ASB:111 | none | none | – | – | – | – | **NONE** | IMPLEMENTED_NOT_VERIFIED | terminal screen with no suite; back/sign-in paths untested |

**Domain tally (8):** VERIFIED_COMPLETE 3 · IMPLEMENTED_NOT_VERIFIED 4 · PARTIALLY_IMPLEMENTED 1 · NOT_RUN_DEVICE on all 8 at the native layer.

## 2. Primary tabs (5)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `(tabs)/home` | `src/features/home/ui/HomeScreen.tsx` | ASB:113 + in-screen account scope | `supabaseCatalogRepository`, `publicCatalogRepository`, `supabaseProfileRepository`, `supabaseBookmarkRepository` | `courses`, `v_course_catalog`, `enrollments`, `course_progress` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course` + `guest-data-isolation` 33/33 | VERIFIED_COMPLETE | continue-learning card unverifiable on device |
| `(tabs)/explore` | `src/features/discovery/ui/ExploreScreen.tsx` | ASB:113 | `supabaseCatalogRepository`, `publicCatalogRepository`, `supabaseBookmarkRepository` | `courses`, `categories` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course`, `v15-discovery-catalog-ui` | VERIFIED_COMPLETE | filter-sheet gesture `NOT_RUN_DEVICE` |
| `(tabs)/search` | `src/features/search/ui/SearchScreen.tsx` | ASB:113 | `supabaseCatalogRepository`, `publicCatalogRepository`, `searchHistoryRepository` | `courses`, `quizzes`, `search_history` | **N** | Y | Y | OfflineBanner + cache-only | `f3-discovery-course`, `v15-discovery-catalog-ui` | PARTIALLY_IMPLEMENTED | no in-flight/loading state (`SearchScreen.tsx` has no `isLoading`/`useDelayedLoading`); history repo has no suite |
| `(tabs)/saved` | `src/features/library/ui/SavedScreen.tsx` | ASB:113 | `supabaseBookmarkRepository`, `publicCatalogRepository`, `supabaseCatalogRepository` | `lesson_bookmarks`, `course_bookmarks`, `courses` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course`, `supabase-bookmarks` | VERIFIED_COMPLETE | bookmark write has no queue → lost offline |
| `(tabs)/my-learning` | `src/features/library/ui/MyLearningScreen.tsx` | ASB:113 | `supabaseCatalogRepository` | `enrollments`, `course_progress`, `lessons` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course` | VERIFIED_COMPLETE | progress sync conflict behaviour untested |

**Domain tally (5):** VERIFIED_COMPLETE 4 · PARTIALLY_IMPLEMENTED 1 · NOT_RUN_DEVICE on all 5.

## 3. Catalog & course (7)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `categories/index` | `src/features/courses/ui/CategoriesScreen.tsx` | ASB:113 | `supabaseCatalogRepository`, `publicCatalogRepository` | `categories`, `courses` | Y | Y | Y | cache-only | `v15-discovery-catalog-ui` | VERIFIED_COMPLETE | — |
| `category/[id]` | `src/features/discovery/ui/CategoryDetailScreen.tsx` | ASB:113 | `supabaseCatalogRepository`, `publicCatalogRepository`, `supabaseBookmarkRepository` | `categories`, `courses` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course` | VERIFIED_COMPLETE | unknown slug → generic empty, not not-found |
| `course-preview/[id]` | `src/features/courses/ui/CoursePreviewScreen.tsx` | ASB:113 — **not** in public allowlist (ASB:35-38 admits only `/legal`) | `publicCatalogRepository`, `sharedPublicCatalogRepository` | `v_course_catalog`, `courses`, `lessons` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course` | PARTIALLY_IMPLEMENTED | guest/preview intent blocked by design: unauthenticated visit renders only `protected-scene-boundary`; preview route has no guest entry |
| `course/[id]/index` | `src/features/courses/ui/CourseDetailScreen.tsx` | ASB:113 | `supabaseCatalogRepository`, `publicCatalogRepository`, `supabaseBookmarkRepository`, `supabaseFinalPort` | `courses`, `course_modules`, `lessons`, `enrollments`, RPC `enroll_course_self` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course`, `deep-link-back` | VERIFIED_COMPLETE | enroll write unqueued offline (lost) |
| `course/[id]/curriculum` | `src/features/courses/ui/CurriculumScreen.tsx` | ASB:113 | `supabaseCatalogRepository`, `publicCatalogRepository` | `course_modules`, `lessons`, `lesson_progress` | Y | Y | Y | OfflineBanner + cache-only | `f3-discovery-course`, `back-navigation-runtime` | VERIFIED_COMPLETE | — |
| `course/[id]/completed` | `src/features/learning/ui/CourseCompletionScreen.tsx` | ASB:113 | assessment port via hooks (`supabaseAssessmentExtrasRepository`) | RPC `api_course_completion`, `final_attempts` | Y | Y | Y | cache-only | `course-completion-ui` | IMPLEMENTED_NOT_VERIFIED | completion-state race after re-enrol untested |
| `course/[id]/projects` | `src/features/learning/ui/ProjectListScreen.tsx` | ASB:113 | inline `useQuery` (key `['mini-projects','course',id]`) via student-extras port | `mini_projects`, `mini_project_progress`, RPC `api_project_progress` | Y | Y | Y | cache-only | `back-navigation-runtime` | IMPLEMENTED_NOT_VERIFIED | repo `supabaseStudentExtras` has **no** suite; brief's "5 literal paddings" claim **not reproducible** at this HEAD (all spacing uses `SPACING`/`RADIUS` tokens) → recorded OUTDATED_ARTIFACT |

**Domain tally (7):** VERIFIED_COMPLETE 4 · IMPLEMENTED_NOT_VERIFIED 2 · PARTIALLY_IMPLEMENTED 1 · OUTDATED_ARTIFACT cited on 1 evidence claim · NOT_RUN_DEVICE on all 7.

## 4. Learning (11)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `lesson/[id]` | `src/features/learning/ui/LessonScreen.tsx` | ASB:113 | `supabaseLearningRepository`, `supabaseCatalogRepository`, `supabaseProfileRepository` | `lessons`, `lesson_blocks`, `lesson_progress`, RPC `api_start_lesson`, `api_save_video_position`, `complete_lesson_self` | Y | Y | Y | OfflineBanner + cache-only | `f4-learning-quiz-ui`, `lesson-xp-presentation`, `supabase-video-position` | PARTIALLY_IMPLEMENTED | `supabaseLearningRepository.ts:213-218`: on `api_start_lesson` failure the call returns a **synthetic local success** (documented 0050 fallback), so a real server error is indistinguishable from success; `api_project_progress`-class conflict behaviour untested |
| `learning-paths/index` | `src/features/learning/ui/LearningPathsScreen.tsx` | ASB:113 | `appServices.learningPaths` = `SupabaseLearningPathsRepository` (`src/features/learning/data/supabaseStudentExtras.ts`) | `learning_paths`, `learning_path_courses`, `courses` | Y | Y | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | no suite at any layer for `supabaseStudentExtras` |
| `learning-paths/[id]` | `src/features/learning/ui/LearningPathDetailScreen.tsx` | ASB:113 | `appServices.learningPaths` (`supabaseStudentExtras.ts`) | `learning_paths`, `learning_path_courses` | Y | Y | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | invalid path id → empty list, no not-found distinction; untested |
| `projects/index` | `src/features/learning/ui/MyProjectsScreen.tsx` | ASB:113 | `appServices.miniProjects` = `SupabaseMiniProjectRepository` (`supabaseStudentExtras.ts`) | `mini_projects`, `mini_project_progress` | Y | Y | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | untested route (risk: progress writes) |
| `projects/[id]` | `src/features/learning/ui/ProjectDetailScreen.tsx` | ASB:113 + in-screen auth guard | `appServices.miniProjects` (`supabaseStudentExtras.ts`) | `mini_projects`, RPC `api_project_progress` | Y | Y | Y | cache-only | **NONE** | PARTIALLY_IMPLEMENTED | not-found is rendered through the generic error branch (`ProjectDetailScreen.tsx:80`, `Proje açılamadı`) — a missing project is indistinguishable from a network failure; untested |
| `profile/highlights` | `src/features/learning/ui/StudentContentScreen.tsx` | ASB:113 | `studentContentRepository` (`listStudentHighlights`) | `lesson_highlights` | Y | Y | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | shared component backs two routes; no suite |
| `profile/notes` | same file (section=`notes`) | ASB:113 | `studentContentRepository` (`listStudentNotes`) | `learning_notes` | Y | Y | Y | cache-only | **NONE** (`learning-notes-cache` tests a different module) | IMPLEMENTED_NOT_VERIFIED | one component backs both `profile/highlights` and `profile/notes` with no suite on either; note write offline is lost (no outbox) |
| `settings/history` | `src/features/learning/ui/LearningHistoryScreen.tsx` | ASB:113 | `learningInsightsRepository` | `study_sessions`, RPC `record_study_session` | Y | Y | Y | cache-only | `study-session` (repo only) | IMPLEMENTED_NOT_VERIFIED | untested route |
| `settings/saved-lessons` | `src/features/learning/ui/SavedLessonsScreen.tsx` | ASB:113 | `lessonBookmarksRepository` | `lesson_bookmarks` | Y | Y | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | `lessonBookmarksRepository` has no suite |
| `settings/calendar` | `src/features/learning/ui/StudyCalendarScreen.tsx` | ASB:113 | `learningInsightsRepository`, `studyPlanRepository`, `studySessionRepository` | `study_plans`, `study_sessions` | Y | – | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | no empty state; untested |
| `settings/study-plan` | `src/features/learning/ui/StudyPlanScreen.tsx` | ASB:113 | `studyPlanRepository` | `study_plans` | Y | – | Y | cache-only | `study-plan-weekdays` | IMPLEMENTED_NOT_VERIFIED | weekday logic tested, screen states not |

**Domain tally (11):** PARTIALLY_IMPLEMENTED 2 · IMPLEMENTED_NOT_VERIFIED 9 · VERIFIED_COMPLETE 0 · NOT_RUN_DEVICE on all 11. This domain holds the largest share of suite-less routes in the app: **8 of the 21** product routes with no test reference at all (see UNTESTED CRITICAL PATHS) — the root cause is that `src/features/learning/data/supabaseStudentExtras.ts` (learning paths + mini projects, 4 routes) and `studentContentRepository.ts` (highlights + notes, 2 routes) have **zero** test references anywhere in `__tests__`.

## 5. Assessment (6)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `quiz/[id]` | `src/features/assessment/ui/QuizScreen.tsx` | ASB:113 + in-screen auth gate | `AssessmentRepository` port (`supabaseAssessmentRepository`) via `useQuiz`/`useQuizAttempt` | RPC `api_quiz_detail`, `api_quiz_start`, `quizzes` | Y | Y | Y | cache-only | `f4-learning-quiz-ui`, `quiz-detail-rpc`, `supabase-quiz-bridge-mapping` | VERIFIED_COMPLETE | graded-vs-practice copy untested on device |
| `quiz/[id]/practice` | `QuizPracticeScreen.tsx` | ASB:113 + in-screen gate | `supabasePracticePort` | RPC `api_practice_start`, `api_practice_submit` | Y | Y | Y | cache-only | `quiz-practice-submit-idempotency`, `quiz-practice-progress`, `auth-required-actions`, `supabase-practice-port` | VERIFIED_COMPLETE | practice attempts correctly excluded from XP/graded history (attested); device gesture N/A |
| `quiz/[id]/result` | `QuizResultScreen.tsx` | ASB:113 + in-screen gate | `supabaseAssessmentRepository` | RPC `api_quiz_receipt_by_client`, `quiz_attempts` | **N** | Y | Y | cache-only | `f4-learning-quiz-ui` | PARTIALLY_IMPLEMENTED | no loading state (`QuizResultScreen.tsx` has no `isLoading`) while receipt query runs |
| `final/[courseId]` | `FinalAssessmentScreen.tsx` | ASB:113 + in-screen gate | `supabaseFinalPort` | RPC `api_final_intro`, `api_final_start`, `api_final_submit`, `api_final_result`, `api_final_receipt_by_client`, `final_attempts` | Y | Y | Y | cache-only | `final-assessment-ui`, `final-draft-persistence`, `supabase-assessment-extras` | VERIFIED_COMPLETE | retry idempotency pinned; install-time draft loss untested |
| `quiz-history/index` | `QuizHistoryScreen.tsx` | ASB:113 + in-screen gate | `supabaseQuizHistoryRepository` | `quiz_attempts`, `final_attempts` | Y | Y | Y | cache-only | `supabase-quiz-history` (repo only) | IMPLEMENTED_NOT_VERIFIED | **untested route** — no screen-level suite |
| `quiz-history/[attemptId]` | `QuizHistoryDetailScreen.tsx` | ASB:113 + in-screen gate | `supabaseQuizHistoryRepository` | `quiz_attempts`, RPC `api_final_result` | Y | – | Y | cache-only | **NONE** | PARTIALLY_IMPLEMENTED | unknown attempt id rendered as error card (`QuizHistoryDetailScreen.tsx:51`), not not-found; untested route |

**Domain tally (6):** VERIFIED_COMPLETE 3 · PARTIALLY_IMPLEMENTED 2 · IMPLEMENTED_NOT_VERIFIED 1 · NOT_RUN_DEVICE on all 6.

## 6. Profile & account (6)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `profile/index` | `src/features/profile/ui/ProfileScreen.tsx` | ASB:113 + in-screen | `supabaseProfileRepository`, `learningInsightsRepository`, `studySessionRepository` | `profiles`, `avatars`, `study_sessions` | Y | – | Y | cache-only | `f5-personal-auth`, `v15-account-ui`, `guest-data-isolation` | PARTIALLY_IMPLEMENTED | dead guest branch at `ProfileScreen.tsx:262-341` (`profile-guest-view`) is unreachable — ASB:113 blocks unauthenticated entry and guest browsing was retired (`AuthSceneBoundary.tsx:40-46`); no empty state for insights |
| `profile/edit` | `EditProfileScreen.tsx` | ASB:113 | `supabaseProfileRepository` | `profiles` (storage `avatars`) | Y | Y | Y | cache-only | `f5-personal-auth`, `back-navigation-runtime`, `image-content` | VERIFIED_COMPLETE | avatar upload has no resumable path (storage-js limit) |
| `profile/complete-name` | `CompleteProfileScreen.tsx` | ASB:113 + router redirect from bootstrap | `supabaseProfileRepository` | `profiles` | Y | – | **N** | cache-only | **NONE** | PARTIALLY_IMPLEMENTED | **untested route**, missing from the `docs/SCREEN_COVERAGE.md` inventory table, and profile-write failure has no `ErrorState`/retry |
| `profile/liked-courses` | `LikedCoursesScreen.tsx` | ASB:113 + in-screen gate | `supabaseCourseLikeRepository` | RPC `api_set_course_like`, `course_likes`, `course_like_counts` | Y | Y | Y | cache-only | `auth-required-actions`, `v13f-sort-liked` | IMPLEMENTED_NOT_VERIFIED | like toggle offline lost; repo has no dedicated suite |
| `settings/index` | `SettingsScreen.tsx` | ASB:113 | `supabaseProfileRepository`, `supabaseAuthRepository` | `profiles`, `user_settings` | Y | – | **N** | cache-only | `f5-personal-auth`, `v15-account-ui` | PARTIALLY_IMPLEMENTED | `profileQuery` is read for data only (`SettingsScreen.tsx:63,116`); **no `isLoading` and no `isError` branch**, so a failed profile read silently shows fallback "Kullanıcı" |
| `settings/stats` | `LearningStatsScreen.tsx` | ASB:113 | `learningInsightsRepository` | `lesson_progress`, `study_sessions` | Y | – | Y | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | no empty state; untested |

**Domain tally (6):** VERIFIED_COMPLETE 1 · PARTIALLY_IMPLEMENTED 3 · IMPLEMENTED_NOT_VERIFIED 2 · NOT_RUN_DEVICE on all 6.

## 7. Settings — preferences & device (12)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `settings/appearance` | `PreferenceSectionScreen.tsx` (section=`appearance`) | ASB:113 | `SupabaseProfileRepository` (`usePreferences`/`useUpdatePreferences`) | `user_settings` | **N** | – | Y | cache-only | `f5-personal-auth` | PARTIALLY_IMPLEMENTED | blank content while prefs load — `PreferenceSectionScreen.tsx:84` renders `prefs ? … : null` with no skeleton |
| `settings/accessibility` | `PreferenceSectionScreen.tsx` (`accessibility`) | ASB:113 | `SupabaseProfileRepository` | `user_settings` | **N** | – | Y | cache-only | `f5-personal-auth` | PARTIALLY_IMPLEMENTED | same blank-while-loading gap (`:84`) |
| `settings/learning` | `PreferenceSectionScreen.tsx` (`learning`) | ASB:113 | `SupabaseProfileRepository` | `user_settings` | **N** | – | Y | cache-only | `f5-personal-auth` | PARTIALLY_IMPLEMENTED | same blank-while-loading gap (`:84`) |
| `settings/notifications` | `PreferenceSectionScreen.tsx` (`notifications`) | ASB:113 | `SupabaseProfileScreenRepository` → `SupabaseProfileRepository` | `user_settings` + device notification perms | **N** | – | Y | cache-only | `f5-personal-auth` | PARTIALLY_IMPLEMENTED | same blank-while-loading gap (`:84`) |
| `settings/language` | `LanguageScreen.tsx` | ASB:113 | `supabaseProfileRepository` | `profiles`, `user_settings` | Y | – | **N** | cache-only | **NONE** | PARTIALLY_IMPLEMENTED | preference write swallows failure — `LanguageScreen.tsx:42-44` passes only `onSuccess` to `update.mutate`, no `onError`, so a rejected language change looks accepted |
| `settings/reminders` | `ReminderScreen.tsx` | ASB:113 | `supabaseProfileRepository` + `reminderScheduler` | `user_settings`, local notification scheduling | Y | – | Y | cache-only | `reminder-scheduler` (service only) | IMPLEMENTED_NOT_VERIFIED | screen untested; device scheduling `NOT_RUN_DEVICE` |
| `settings/app-lock` | `AppLockScreen.tsx` | ASB:113 | none (`AppLockProvider` + SecureStore) | device SecureStore | – | – | N | device-only | `app-lock-and-overlays` (provider only) | IMPLEMENTED_NOT_VERIFIED | no screen-level suite; PIN/biometric behaviour unverifiable from source |
| `settings/widgets` | `WidgetsScreen.tsx` | ASB:113 | none (`services/device/widgetSync`) | Android App Widget host (native) | – | – | N | device-only | `push-and-permissions` (service only) | UNKNOWN_REQUIRES_INVESTIGATION | widget pinning/`widgetsAvailable` depends on the native widget host; cannot be classified from JS source and is `NOT_RUN_DEVICE` |
| `settings/permissions` | `PermissionsScreen.tsx` | ASB:113 | none (`services/device/permissions`) | OS permission APIs | – | – | N | device-only | `push-and-permissions` (service only) | IMPLEMENTED_NOT_VERIFIED | no screen suite; snapshot states unverifiable |
| `settings/about` | `AboutScreen.tsx` | ASB:113 (no account data) | none | bundle metadata / legal links | – | – | N | n/a | `back-navigation-runtime` | IMPLEMENTED_NOT_VERIFIED | static; only back behaviour tested |
| `settings/help` | `HelpCenterScreen.tsx` | ASB:113 | none | static list + `/settings/support` links | – | E | **N** | n/a | **NONE** | IMPLEMENTED_NOT_VERIFIED | untested route |
| `settings/update` | `src/features/updates/ui/UpdateSettingsScreen.tsx` | ASB:113 | `githubReleaseRepository` + update module | GitHub Releases (external), native installer | – | – | ~ state machine, no `ErrorState` | n/a | `update-system`, `apk-streaming-verification`, `update-release-gate` | UNKNOWN_REQUIRES_INVESTIGATION | owned by A02 (Android); `docs/SCREEN_COVERAGE.md:268` still records `UpdateSettingsScreen.tsx:37,49,57` as unguarded back sites → `NEEDS-A02`, evidence may be stale at this HEAD |

**Domain tally (12):** PARTIALLY_IMPLEMENTED 5 · IMPLEMENTED_NOT_VERIFIED 5 · UNKNOWN_REQUIRES_INVESTIGATION 2 · VERIFIED_COMPLETE 0 · NOT_RUN_DEVICE on all 12.

## 8. Settings — security, privacy & legal (9)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `settings/security` | `SecuritySettingsScreen.tsx` | ASB:113 | `supabaseAuthRepository` | GoTrue sessions/MFA surface, `profiles` | – | – | Y | n/a | **NONE** | IMPLEMENTED_NOT_VERIFIED | **untested route**; security state transitions unverified |
| `settings/mfa` | `MfaScreen.tsx` | ASB:113 | `mfaRepository` | GoTrue MFA enroll/verify/challenge | Y | Y | Y | n/a | `mfa-repository` (repo only) | IMPLEMENTED_NOT_VERIFIED | **untested route**; enrollment QR/verify flow unverifiable without device |
| `settings/password` | `ChangePasswordScreen.tsx` | ASB:113 | `supabaseAuthRepository` | GoTrue password update | – | – | Y | n/a | **NONE** | IMPLEMENTED_NOT_VERIFIED | **untested route**; no loading indicator during submit |
| `settings/email` | `EmailChangeScreen.tsx` | ASB:113 | `supabaseAuthRepository` | GoTrue `POST /modify` (invite/relink mail path) | – | – | Y | n/a | **NONE** | IMPLEMENTED_NOT_VERIFIED | **untested route**; GoTrue ties that transaction to the mail send, so failure semantics are subtle and untested |
| `settings/privacy` | `src/features/privacy/ui/PrivacyScreen.tsx` | ASB:113 | `privacyRepository` | `privacy_requests`, `user_privacy_preferences` | – | E | Y | n/a | **NONE** | IMPLEMENTED_NOT_VERIFIED | `privacyRepository` has no suite; export/deletion request path untested |
| `settings/consents` | `src/features/legal/ui/ConsentsScreen.tsx` | ASB:113 | `legalRepository` | `user_legal_acceptances`, `legal_documents` | Y | E | Y | cache-only | `legal-latest-version` (repo only) | IMPLEMENTED_NOT_VERIFIED | screen untested |
| `settings/legal` | `SettingsLegalScreen` (`src/features/settings/ui/LegalScreen.tsx`) | ASB:113 | `legalRepository` | `legal_documents` | – | – | **N** | cache-only | **NONE** | IMPLEMENTED_NOT_VERIFIED | no error branch if the document list query fails |
| `settings/legal-document/[id]` | `src/features/legal/ui/LegalDocumentScreen.tsx` | public allowlist **only for `/legal/*`** (ASB:35-38) → this path is **guarded** | `legalRepository` | `legal_documents` | Y | E | Y | cache-only | `legal-document-retry` 2/2 | VERIFIED_COMPLETE | fixed 2026-12-12: retry now reloads instead of `router.back()` |
| `settings/support` | `src/features/support/ui/SupportScreen.tsx` | ASB:113 + in-screen account switch | `supportRepository` | RPC `api_submit_support_request`, `support_requests` | Y | Y | Y | cache-only | `support-submit-error`, `support-submit-duplicate-press`, `support-refresh-cache`, `support-account-switch`, `support-request-idempotency` | VERIFIED_COMPLETE | richest suite coverage in the app; device render still unproven |

**Domain tally (9):** VERIFIED_COMPLETE 2 · IMPLEMENTED_NOT_VERIFIED 7 · NOT_RUN_DEVICE on all 9.

## 9. Studio — instructor workspace (6)

| route | screen file | role gate + enforcement | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `studio/index` | `src/features/studio/ui/StudioWorkspaces.tsx` (`AdminWorkspaceScreen` \| `InstructorWorkspaceScreen`, split at `src/app/studio/index.tsx:7-9`) | SL:41 + SL:52-54 via section id | `studioAdminRepository`, `supabaseStudioRepository` | `courses`, RPC `instructor_course_stats`, `api_studio_students` | Y | Y | Y | cache-only | `v15-studio-ui` | VERIFIED_COMPLETE | role fork relies on `profile.data?.role` in the layout, so a slow profile read shows skeleton before any guard |
| `studio/content` | `StudioWorkspaces.tsx` (`InstructorContentScreen`) | SL:41 + `INSTRUCTOR_ROUTES` SL:15,53 | `supabaseStudioRepository` | `courses`, `lessons`, `lesson_blocks` | Y | Y | Y | cache-only | `v15-studio-ui` | IMPLEMENTED_NOT_VERIFIED | instructor fixture never run live (`docs/SCREEN_COVERAGE.md:125` records live instructor fixture `NOT_RUN`) |
| `studio/courses` | `src/features/studio/ui/StudioScreen.tsx` | SL:41 (instructor or admin) | `supabaseStudioRepository`, `studioAdminRepository` | `courses`, RPC `api_publish_course`, `api_restore_course`, `is_course_instructor` | Y | Y | Y | cache-only | `v15-studio-ui`, `f5-personal-auth` | VERIFIED_COMPLETE | publish/approval split proven only against in-memory RPC fixtures |
| `studio/[courseId]` | `src/features/studio/ui/StudioCourseScreen.tsx` | SL:41 | `supabaseStudioRepository` | RPC `api_save_lesson_blocks`, `api_save_quiz_questions`, `api_studio_quiz_detail`, `api_reorder_course_modules`, `api_reorder_module_lessons`; tables `lesson_blocks`, `quizzes` | Y | Y | Y | cache-only | `v15-studio-ui`, `app-lock-and-overlays`, `curriculum-reorder-contract` | PARTIALLY_IMPLEMENTED | authoring drafts live **only in React state** (`StudioCourseScreen.tsx:282-284`, `LessonBlocksEditor.tsx:156-165`, `QuizBuilder.tsx:110`) → app kill loses unsaved module/lesson/quiz work |
| `studio/[courseId]/revision` | `src/features/studio/ui/CourseRevisionScreen.tsx` | SL:41 (+ server-side ownership) | `courseRevisionRepository` | RPC `api_get_or_create_course_revision_draft`, `api_save_course_revision_draft`, `api_submit_course_revision_draft`, `api_review_course_revision`, `api_publish_course_revision`, `api_get_course_revision` | Y | Y | Y | cache-only | `course-revision-editor`, `course-revision-repository` | VERIFIED_COMPLETE | only attested web-fixture pass (`docs/SCREEN_COVERAGE.md:194` `WEB_FIXTURE_PASS`), device `NOT_RUN_DEVICE` |
| `studio/statistics` | `StudioWorkspaces.tsx` (`InstructorStatisticsScreen`) | SL:41 + `INSTRUCTOR_ROUTES` | `supabaseStudioRepository` | RPC `instructor_course_stats`, `api_studio_students` | Y | Y | Y | cache-only | `v15-studio-ui` | IMPLEMENTED_NOT_VERIFIED | chart/aggregation accuracy untested |

**Domain tally (6):** VERIFIED_COMPLETE 3 · IMPLEMENTED_NOT_VERIFIED 2 · PARTIALLY_IMPLEMENTED 1 · NOT_RUN_DEVICE on all 6.

## 10. Studio — admin (6)

| route | screen file | role gate + enforcement | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `studio/users` | `src/features/studio/ui/UserManagementScreen.tsx` | SL:41 + `ADMIN_ROUTES` SL:14,52 | `adminUsersRepository` | RPC `admin_list_users`, `admin_user_detail`, `admin_set_account_status`, `admin_promote_instructor`, `admin_revoke_instructor` | Y | Y | Y | n/a | **NONE** for this repo/screen | PARTIALLY_IMPLEMENTED | `adminUsersRepository` has **no suite**; only a live web render pass exists (`docs/SCREEN_COVERAGE.md:139`). **Absent from the coverage inventory table** |
| `studio/instructors` | `src/features/studio/ui/InstructorDirectoryScreen.tsx` | SL:41 + `ADMIN_ROUTES` | `instructorAdminRepository`, `supabaseStudioRepository` | RPC `admin_list_instructors`, `admin_promote_instructor`, `admin_revoke_instructor`, `admin_set_account_status`, `admin_create_instructor_invitation`, `admin_cancel_instructor_invitation`, `admin_update_instructor_profile`, `admin_assign_course_instructor`, `admin_remove_course_instructor`; **EDGE** `admin-invite-instructor` (`instructorAdminRepository.ts:230`); table `instructor_invitations` | Y | Y | Y | n/a | `instructor-invitation-ui`, `instructor-admin-invite-error-mapping` | PARTIALLY_IMPLEMENTED | three gaps: (a) RPC `admin_reconcile_instructor_invitation_delivery` exists only in migration `0061_invite_delivery_reconciliation.sql` and has **zero client references** in `src/` or `__tests__/`; (b) `lockedInvitations` is in-memory only (`InstructorDirectoryScreen.tsx:120`) so the lock dies on remount; (c) `revoke` (`:212-222`) and `toggleStatus` (`:224-234`) define **no `onError`**, and `toggleStatus.isPending` is global so every row shows a spinner (`:504`) |
| `studio/review` | `src/features/studio/ui/ContentReviewScreen.tsx` | SL:41 + `ADMIN_ROUTES` | `supabaseStudioRepository`, `studioAdminRepository` | RPC `admin_review_course`, `instructor_submit_review`, `courses` | Y | Y | Y | n/a | `v15-studio-ui`, `back-navigation-runtime` | VERIFIED_COMPLETE | hosted read-only queue run attested in `implementation-product-admin-read/`; approve/reject gesture `NOT_RUN_DEVICE` |
| `studio/revision-reviews` | `src/features/studio/ui/CourseRevisionQueueScreen.tsx` | SL:41 + `ADMIN_ROUTES` | `courseRevisionRepository` | RPC `api_list_course_revision_reviews`, `api_review_course_revision` | Y | ~ | Y | n/a | `course-revision-repository` (repo only) | IMPLEMENTED_NOT_VERIFIED | queue has no dedicated empty component; screen untested |
| `studio/manage` | `src/features/studio/ui/StudioManageScreen.tsx` | SL:41 + `ADMIN_ROUTES` | none (navigation hub, primitives only) | none | – | – | Y | n/a | `v15-studio-ui`, `app-lock-and-overlays` | IMPLEMENTED_NOT_VERIFIED | static hub; no data states needed |
| `studio/support` | `src/features/studio/ui/StudioSupportScreen.tsx` | SL:41 + `ADMIN_ROUTES` | `supportRepository` | `support_requests`, `content_reports` | – | Y | Y | n/a | `v15-studio-ui`, `app-lock-and-overlays` | IMPLEMENTED_NOT_VERIFIED | no loading state while the admin ticket list loads |

**Domain tally (6):** VERIFIED_COMPLETE 1 · PARTIALLY_IMPLEMENTED 2 · IMPLEMENTED_NOT_VERIFIED 3 · NOT_RUN_DEVICE on all 6.

## 11. Notifications & public legal (3)

| route | screen file | role gate | primary repository | backend dependency | L | E | ES | offline | test suite | status | top defect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `notifications/index` | `src/features/notifications/ui/NotificationsScreen.tsx` | ASB:113 | `supabaseNotificationRepository`, `announcementsRepository` | `announcements` + push device tables, RPC `register_push_device` / `revoke_push_device` (dynamic call at `supabaseNotificationRepository.ts:47`) | Y | Y | Y | OfflineBanner + cache-only | `f5-personal-auth`, `v15-account-ui`, `back-navigation-runtime`, `supabase-notifications` | PARTIALLY_IMPLEMENTED | announcement error discarded: `announcementsQuery` result is consumed as `?? []` (`NotificationsScreen.tsx:77`) and only `notificationsQuery.error` reaches `ErrorState` (`:226`), so a failed announcements block silently disappears |
| `announcements` | `src/features/notifications/ui/AnnouncementsScreen.tsx` | ASB:113 | `announcementsRepository` | `announcements` | Y | Y | Y | cache-only | **NONE** (repo `services/announcements.test.ts` only) | IMPLEMENTED_NOT_VERIFIED | **untested route**; the 2026-12-08 cursor-pagination fix is attested for `NotificationsScreen`, not this screen |
| `legal/[id]` | `src/features/legal/ui/LegalDocumentScreen.tsx` | **public** — ASB:112 allowlist (`AuthSceneBoundary.tsx:35-38`), the only genuinely guest-reachable content route | `legalRepository` | `legal_documents` | Y | Y | Y | cache-only | `legal-document-retry` 2/2, `public-routes` | VERIFIED_COMPLETE | deep-link entry from email is the highest-risk real path and is source-tested for back + retry |

**Domain tally (3):** VERIFIED_COMPLETE 1 · PARTIALLY_IMPLEMENTED 1 · IMPLEMENTED_NOT_VERIFIED 1 · NOT_RUN_DEVICE on all 3.

## 12. Dev-only (2, excluded from defect reporting)

| route | screen file | role gate | backend dependency | test suite | status | note |
|---|---|---|---|---|---|---|
| `dev/gallery` | `src/app/dev/gallery.tsx` (inline) | `__DEV__` only; redirects to `/(tabs)/home` otherwise (`docs/SCREEN_COVERAGE.md:196`) | none | `NONE` | NOT_APPLICABLE | contains **intentional** demo defects (dead handlers, deliberate error card, hardcoded glass colours) — must never be reported as product defects |
| `dev/glass-lab` | `src/app/dev/glass-lab.tsx` (inline) | `__DEV__` only | none | `NONE` | NOT_APPLICABLE | same exclusion; used to exercise Liquid Glass variants |

**Domain tally (2):** NOT_APPLICABLE 2 · NOT_RUN_DEVICE on both.

## 13. Non-route infrastructure (not counted in the 81)

| file | role | status | note |
|---|---|---|---|
| `src/app/_layout.tsx` | root providers + `AuthSceneLayout` screen wrapper (`:57-61`) + splash watchdog (`:38-47`) | VERIFIED_COMPLETE | `bootstrap-routing` 4/4, `brand-intro-splash`, `auth-scene-boundary` |
| `src/app/(auth)/_layout.tsx` | bare themed stack | NOT_APPLICABLE | no logic to attest |
| `src/app/(tabs)/_layout.tsx` | iOS `NativeTabs` vs Android/web `Tabs` + adaptive rail (`:26-47`) | UNKNOWN_REQUIRES_INVESTIGATION | branch is `Platform.OS`-gated — the iOS path is unexercised and Android `BeunTabBar` carries the documented `glassEnabled={false}` fallback pending a device gate (`docs/SCREEN_COVERAGE.md:243`) |
| `src/app/studio/_layout.tsx` | sole role gate for 12 studio routes | VERIFIED_COMPLETE | `role-architecture`, `v15-studio-ui`; loading + denials all rendered (`:32-63`) |
| `src/app/+not-found.tsx` | 82nd renderable surface (catch-all) | IMPLEMENTED_NOT_VERIFIED | `smoke`; the 81-route count excludes it, which is why the prior pass reported "81 routes / 82 renderable screens" |
| `src/app/+native-intent.tsx` | deep-link intent handler, not a screen | UNKNOWN_REQUIRES_INVESTIGATION | behaviour depends on the OS intent dispatcher; `v123-deep-link-scheme` covers config only |

## Where `docs/SCREEN_COVERAGE.md` disagrees with the route tree

The inventory table (`docs/SCREEN_COVERAGE.md:33-112`, extended `:188-194`) is the app's only prior route census and it is **incomplete at this HEAD**. A programmatic diff of the 81 nav routes against every table row found **4 absent routes**:

- `profile/complete-name` — absent from the table entirely; mentioned only in prose at `:142`.
- `studio/instructors`, `studio/review`, `studio/users` — absent from the inventory table (they appear only in the later web-render evidence tables at `:124,138-140`).

The doc's own reconciliation claim at `:184` ("`src/app` currently contains 81 route files (layouts, `+not-found` and `+native-intent` excluded)") is **correct as a total** but its tables enumerate 77 of them; the doc also correctly records the `NOT_RUN_DEVICE` invariant (`:5,29`) that this matrix inherits. Its evidence for `/studio/instructors` "directory data `BLOCKED_EXTERNAL` until migration 0035" (`:124`) is superseded by the same doc at `:130-143` (0035 live, live directory data rendered) → treat the `BLOCKED_EXTERNAL` label as **OUTDATED_ARTIFACT**. `graphify` is likewise OUTDATED_ARTIFACT (`8379da3d` vs `bb68eb3`).

## STATE-GAP HOTLIST

Ranked by user-visible severity; every entry verified at this HEAD.

1. `src/features/settings/ui/LanguageScreen.tsx:42-44` — `update.mutate` with `onSuccess` only, **no `onError`**: a rejected preference write is presented as accepted. Silent-write class, worst in the app because it lies to the user.
2. `src/features/studio/ui/InstructorDirectoryScreen.tsx:212-222` (`revoke`) and `:224-234` (`toggleStatus`) — mutationFn throws but neither mutation declares `onError`, so admin role revocation and account suspension can fail with **no feedback at all**; `:504` binds `toggleStatus.isPending` globally so one press spins every row in the table.
3. `src/features/settings/ui/SettingsScreen.tsx:63,116` — `profileQuery` read for `.data` only; no `isLoading`, no `isError`. A failed profile read degrades to the fallback name "Kullanıcı" with no signal, on the screen that is the entry point to all 27 settings routes.
4. `src/features/settings/ui/PreferenceSectionScreen.tsx:84` — `) : prefs ? ( … ) : null`: **blank content region while preferences load** for all four routes `settings/appearance`, `settings/accessibility`, `settings/learning`, `settings/notifications`. Error branch exists (`:78-83`) but there is no skeleton, unlike every other domain.
5. `src/app/index.tsx:78-80` — session-restore failure surfaced as plain `Text` (`restoreError ?? 'Oturum denetimi…'`) instead of `ErrorState`; the retry control exists below it, so this is a state-*presentation* gap on the app's first paint.
6. `src/features/notifications/ui/NotificationsScreen.tsx:77,226` — `announcementsQuery.data ?? []` with `ErrorState` wired only to `notificationsQuery.error`: **the announcement error is discarded**, so a partial feed looks complete.
7. `src/features/assessment/ui/QuizResultScreen.tsx` (no `isLoading`/`useDelayedLoading` anywhere in the file) — result screen renders against a running receipt query.
8. `src/features/learning/ui/ProjectDetailScreen.tsx:80` and `src/features/assessment/ui/QuizHistoryDetailScreen.tsx:51` — **not-found rendered as an error card** (`Proje açılamadı.` / generic `ErrorState`), conflating a deleted record with a network failure and inviting pointless retries.
9. Empty state absent: `StudyCalendarScreen.tsx`, `StudyPlanScreen.tsx`, `LearningStatsScreen.tsx`, `ProfileScreen.tsx`, `CourseRevisionQueueScreen.tsx` (all under `src/features/`).
10. Missing `ErrorState`: `CompleteProfileScreen.tsx`, `LegalScreen.tsx`, `HelpCenterScreen.tsx`; login/register use inline notices only (acceptable, but no retry on network-class failure).
11. Global offline-write gap (all 81 routes): with `SyncOutboxPort` unwired and no `persistQueryClient`, every mutation surface — `api_set_course_like`, `enroll_course_self`, `complete_lesson_self`, `api_start_lesson`, `api_save_video_position`, `api_project_progress`, `record_study_session`, `api_save_lesson_blocks`, `api_save_quiz_questions`, `api_submit_support_request`, `user_settings` — **drops the write offline**.
12. `supabaseAssessmentRepository.ts:85-97` — quiz drafts `await import('expo-secure-store')` (unchunked on Metro) inside a silent `catch {}`, so a SecureStore failure quietly reduces mid-quiz durability to session-lifetime.
13. Studio unsaved-work exposure: `StudioCourseScreen.tsx:282-284`, `LessonBlocksEditor.tsx:156-165`, `QuizBuilder.tsx:110` — drafts in React state only; process death loses authoring work.

## UNTESTED CRITICAL PATHS

Routes with **no screen-level suite** — no test imports the screen and no test references its `testID` literals — ordered by risk carried. Where a repository or provider suite exists but the screen does not, it is named in the row; screen states (loading / empty / denied) remain unasserted in every row below. For the definitive zero-suite list, see the global tally bullet: 21 product routes have no test reference of any kind; the rows below add routes that have a repository/provider suite but **no screen-level** assertion, which is the operationally important set.

| route | screen | why it carries risk |
|---|---|---|
| `studio/users` | `UserManagementScreen.tsx` | admin-only account suspension/promotion/demotion via `adminUsersRepository` (5 RPCs, **zero tests**). Only evidence is one web render pass (`docs/SCREEN_COVERAGE.md:139`). Highest-risk untested route in the app. |
| `settings/email` | `EmailChangeScreen.tsx` | identity-changing write; GoTrue ties the transaction to the mail send, so partial-failure states are untested. |
| `settings/mfa` | `MfaScreen.tsx` | second-factor enroll/verify; repo tested (`mfa-repository`) but the screen state machine a user can get stuck in is not. |
| `settings/password` | `ChangePasswordScreen.tsx` | credential change with no loading indicator and no suite. |
| `settings/security` | `SecuritySettingsScreen.tsx` | aggregate security posture surface (sessions/MFA status) with no suite. |
| `profile/complete-name` | `CompleteProfileScreen.tsx` | **blocking** bootstrap redirect for legacy accounts (`docs/SCREEN_COVERAGE.md:142`); untested and absent from the route inventory. |
| `quiz-history/index` + `quiz-history/[attemptId]` | `QuizHistoryScreen.tsx`, `QuizHistoryDetailScreen.tsx` | the graded-record ledger students appeal against; only the repository (`services/supabase-quiz-history`) is tested. |
| `learning-paths/index` + `learning-paths/[id]` | `LearningPathsScreen.tsx`, `LearningPathDetailScreen.tsx` | `supabaseStudentExtras.ts` has zero test references and also backs both project routes. |
| `projects/index` + `projects/[id]` | `MyProjectsScreen.tsx`, `ProjectDetailScreen.tsx` | `api_project_progress` writes against an untested repository with a mis-modelled not-found state. |
| `announcements` | `AnnouncementsScreen.tsx` | admin-published broadcast surface; repository tested (`services/announcements`), screen not. |
| `session-expired` | `src/app/session-expired.tsx` | the recovery path for every expired token; zero tests. |
| `settings/stats` | `LearningStatsScreen.tsx` | insights numbers shown to users with no test. |
| `settings/help`, `settings/privacy` | `HelpCenterScreen.tsx`, `PrivacyScreen.tsx` | privacy request path (`privacy_requests`) has no suite at all — compliance-relevant. |
| `studio/statistics`, `studio/content`, `studio/revision-reviews`, `studio/support`, `studio/manage` | §9/§10 | adjacent repository/provider suites exist but no screen-level assertion of loading/empty/denied states; `studio/content` has **never had a live instructor fixture** (`docs/SCREEN_COVERAGE.md:125` = `NOT_RUN`). |

Cross-cutting: **all 81 routes are `NOT_RUN_DEVICE`**; the 7-route web pass (`docs/SCREEN_COVERAGE.md:21-29`) and role smoke (`:115-143`) are helper evidence only. Highest-value single device session: lesson video playback + `api_start_lesson` fallback, quiz submit under network loss, studio draft-loss path.

## GLOBAL TALLY (81 routes)

| status | count |
|---|---|
| VERIFIED_COMPLETE | 22 |
| IMPLEMENTED_NOT_VERIFIED | 36 |
| PARTIALLY_IMPLEMENTED | 19 |
| UNKNOWN_REQUIRES_INVESTIGATION | 2 |
| NOT_APPLICABLE (dev-only, intentional demo defects) | 2 |
| **TOTAL** | **81** |
| BROKEN / MISSING / BLOCKED_EXTERNAL / OUTDATED_ARTIFACT | 0 each as a row status |

Parsed programmatically from the 12 domain tables: **exactly 81 route rows**, one status each, all from the mandated vocabulary.

- **BROKEN = 0** — no route fails to render its primary content in source review; every defect found is a missing state, a swallowed error, or an unverified interaction.
- **MISSING = 0** as a route status; reserved for absent *behaviours* in the hotlist (outbox wiring, not-found modelling, `onError` handlers, skeletons).
- **BLOCKED_EXTERNAL = 0** currently — the only such record (`/studio/instructors` directory data "until migration 0035", `docs/SCREEN_COVERAGE.md:124`) is superseded by the same doc at `:130-143` → reclassified OUTDATED_ARTIFACT.
- **OUTDATED_ARTIFACT** is applied to three evidence claims, not to rows: `graphify-out` (built from `8379da3d`), `docs/SCREEN_COVERAGE.md:124`, and the incoming "ProjectListScreen has 5 literal paddings" claim.
- **UNKNOWN_REQUIRES_INVESTIGATION = 2**, both unclassifiable from JS source: `settings/widgets` (Android App Widget host) and `settings/update` (A02-owned native updater; `docs/SCREEN_COVERAGE.md:268` still records `UpdateSettingsScreen.tsx:37,49,57` as `NEEDS-A02`).
- Per-domain (VERIFIED_COMPLETE / IMPLEMENTED_NOT_VERIFIED / PARTIALLY_IMPLEMENTED): §1 3/4/1 · §2 4/0/1 · §3 4/2/1 · §4 0/9/2 · §5 3/1/2 · §6 1/2/3 · §7 0/5/5 (+2 UNKNOWN) · §8 2/7/0 · §9 3/2/1 · §10 1/3/2 · §11 1/1/1 · §12 0/0/0 (+2 NOT_APPLICABLE).
- **All 81 rows are additionally `NOT_RUN_DEVICE`** for native behaviour. That is an orthogonal axis rather than one of the 81 status values, so it is not double-counted above.
- **23 rows cite no test suite at all** (`NONE` in the suite column): 21 product routes + the 2 dev routes. Enumerated: `session-expired`, `learning-paths/index`, `learning-paths/[id]`, `projects/index`, `projects/[id]`, `profile/highlights`, `profile/notes`, `settings/saved-lessons`, `settings/calendar`, `quiz-history/[attemptId]`, `profile/complete-name`, `settings/stats`, `settings/language`, `settings/help`, `settings/security`, `settings/password`, `settings/email`, `settings/privacy`, `settings/legal`, `studio/users`, `announcements` (+ `dev/gallery`, `dev/glass-lab`).

## Corrections to the incoming brief

- **`ProjectListScreen` "5 literal paddings" is not reproducible at `bb68eb3`.** A numeric-literal scan of the style block found zero raw `padding`/`margin`/`gap`/`width`/`height` values; the file uses `SPACING`/`RADIUS` tokens exclusively (`src/features/learning/ui/ProjectListScreen.tsx:13,139`). That claim is an **OUTDATED_ARTIFACT** and is excluded from the hotlist. The remaining `*Screen` design-debt claims were not re-audited and stay open for a design-review pass.
- `api_start_lesson` error-swallowing is a **documented** migration-0050 absence fallback (`supabaseLearningRepository.ts:213-218`), not an oversight; it is still a defect because a genuine server error is indistinguishable from success. Retained as the `lesson/[id]` row defect.
- `AuthSceneBoundary` renders `restoreError` **with** a "Tekrar dene" retry (`AuthSceneBoundary.tsx:126-135`); the plain-`Text` restore failure is specific to `src/app/index.tsx:78-80`.

## SOURCES

Docs read in full: `docs/SCREEN_COVERAGE.md` (268 lines). Nothing under `artifacts/` was opened; no other doc was relied on.

Routes: full `src/app/**` walk (87 files); `_layout.tsx`, `studio/_layout.tsx`, `(auth)/_layout.tsx`, `(tabs)/_layout.tsx`, `studio/index.tsx`, `studio/content.tsx`, `index.tsx` read in full; route→screen import map built for all 81 routes.

Gates + offline: `src/providers/AuthSceneBoundary.tsx:12,35-46,95-146`; `src/contracts/repositories.ts:215`; `src/services/integration/appServices.ts:149-150,211-212,217` (ports re-verified at this HEAD, not carried).

Screens: automated L/E/ES/offline/repo scan over all 70 `*Screen.tsx` + `StudioWorkspaces.tsx` under `src/features`; deep reads of `PreferenceSectionScreen.tsx:1-125`, `SettingsScreen`, `LanguageScreen`, `InstructorDirectoryScreen:115-245,340-505`, `ProfileScreen`, `ProjectListScreen`, `ProjectDetailScreen`, `QuizHistoryDetailScreen`, `NotificationsScreen`, `QuizResultScreen`, `StudentContentScreen`.

Data: RPC inventory (45 names) + Edge Function `admin-invite-instructor` + `.from('…')` table counts, all grepped over `src/**`; reads of `supabaseLearningRepository.ts:210-228`, `supabaseAssessmentRepository.ts:85-97`, `instructorAdminRepository.ts:118-255`, `adminUsersRepository.ts:63-133`, `supabaseStudioRepository.ts:580-1400`, `supabaseAssessmentExtrasRepository.ts:210-591`.

Tests: all 132 files under `__tests__/**` enumerated and parsed three ways (screen imports, testID literals, data-module imports) to build the suite column; `app-lock-and-overlays` and `push-and-permissions` imports inspected so provider/service suites were not credited as screen coverage.

Migrations: `0061_invite_delivery_reconciliation.sql` (existence only, confirming the uncalled reconcile RPC). **No source file, migration, config, artifact or test was modified; no build, install, test run, device session, git mutation or hosted/DB access was performed.**
