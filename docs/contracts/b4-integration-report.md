# Beün Academy — B4 Domain Integration, Hardening & E2E Report

**Package:** `B4` — Domain Integration, Service Hardening & End-to-End Learning Journey Verification  
**Owner:** `@backend-integration`  
**Runtime Entry:** [`src/services/integration/appServices.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/services/integration/appServices.ts) ([`index.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/services/integration/index.ts))  
**E2E Suite:** [`__tests__/backend/b4-e2e-integration.test.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/__tests__/backend/b4-e2e-integration.test.ts)

---

## 1. Unified Application Service Container (`createAppServices`)

`createAppServices(options)` wires B1–B3 domain repositories, D3 SQLite persistence, D3 `SyncCoordinator`, `AccountScopeManager`, TanStack `QueryClient`, and redacted telemetry into one lifecycle-managed container:

- **B1 Services:** `SupabaseAuthRepository`, `SupabaseCatalogRepository`
- **B2 Services:** `SupabaseLearningRepository`, `SupabaseAssessmentRepository`, `SupabaseGamificationRepository`
- **B3 Services:** `SupabaseBookmarkRepository`, `SupabaseCalendarRepository`, `SupabaseNotificationRepository`, `SupabaseProfileRepository`, `SupabaseDownloadRepository`, `SupabasePersonalRepository`, `SupabaseStudioRepository`
- **D3 SQLite & Sync Bridges:**
  - `AccountDbManager` isolates `beun_public.db` from per-account `beun_user_<sanitizedAccountId>.db` and runs atomic `runMigrations` (`v1 -> v2`) on open.
  - `AccountScopedQuizDraftPort` binds `AssessmentRepository` durable drafts directly to the active account's `LocalStore` (`quiz_drafts`).
  - `AccountScopedSyncOutboxPort` binds `LearningRepository` and `AssessmentRepository` offline enqueueing to the active account's `SqliteOutboxRepository`, rejecting cross-account writes with `FORBIDDEN` (`ACCOUNT_OUTBOX_ISOLATED`).
  - `SyncCoordinator` runs a single per-account `SyncTransport` dispatching `enroll`, `lesson_start`, `lesson_complete`, `video_position`, `note_upsert`, `note_delete`, `quiz_submit` (including `readReceipt` replay and atomic `saveVerifiedReceiptInTx` + `markVerifiedInTx`), `bookmark_set`, `plan_upsert`, `plan_delete`, and `study_minutes`.
- **Account Switch / Sign-Out Orchestration (`transitionAccount`, `signOutAndCleanup`):**
  1. Unregisters the tracked device push token via `notifications.unregisterDeviceToken` **before** clearing the Supabase session (preserving `auth.uid()` RLS permission).
  2. Signs out Supabase Auth (`auth.signOut`).
  3. Cancels any active `SyncCoordinator` run and unregisters cancel handlers.
  4. Aborts in-flight requests (`AbortController`) and purges private `QueryClient` entries via `AccountScopeManager.transitionAccount(nextId, queryClient)`.
  5. Switches/closes outgoing private SQLite database handles via `AccountDbManager.switchAccount(nextId)`.

---

## 2. Request Lifecycle, Cancellation, Timeout & Retry Classification

| Mechanism | Symbol | Behavior |
|---|---|---|
| **In-flight Cancellation** | `withRequestLifecycle`, `AccountScopeManager` | Combines `AccountScopeManager.getAbortSignal()`, optional caller `AbortSignal`, and epoch check. Account transition or caller abort maps to `AppError({ code: 'NETWORK', causeCode: 'ABORT_ERR', retryable: false })`. |
| **Bounded Timeout** | `withRequestLifecycle` (`timeoutMs`) | Timeout aborts transport wait and returns `AppError({ code: 'UNKNOWN', causeCode: 'REQUEST_TIMEOUT', retryable: true })` without rotating `operationId` or `clientAttemptId`. |
| **Retry Classification** | `classifyErrorRetry(error)` | `NETWORK`, `RATE_LIMIT`, `UNKNOWN`, `PENDING` -> `TRANSIENT` (`retryable: error.retryable`, `rotateIdempotencyKey: false`); `AUTH_REQUIRED` -> `AUTH`; `CONFLICT` -> `CONFLICT`; `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`, `ABORT_ERR` -> `TERMINAL`. |

---

## 3. Security Hardening: PII/Secret Redaction & Production Seed Guard

1. **Production Seed Guard (`assertNoDevSeedInProduction`):**
   - Rejects dev/test fixture injection whenever `NODE_ENV === 'production'` or `EXPO_PUBLIC_APP_ENV === 'production'` with `AppError({ code: 'FORBIDDEN', causeCode: 'DEV_SEED_FORBIDDEN_IN_PROD', retryable: false })`.
   - Enforced automatically inside `createAppServices` when `devSeed` is provided.
2. **Telemetry & Logger Redaction (`redactTelemetry`, `createStructuredLogger`):**
   - Masks credential/secret keys (`email`, `password`, `newPassword`, `reauthTokenOrPassword`, `access_token`, `refresh_token`, `oauth_token`, `id_token`, `push_token`, `jwt`, `authorization`, `apikey`, `service_role`, `supabase_service_role_key`, `is_correct`, `match_key`) as `[REDACTED]`.
   - Masks quiz answer structures (`answers`, `p_answers`, `answers_json`, `response_json`, `selectedOptionId`, `selectedOptionIds`, `orderedOptionIds`, `pairs`, and quiz answer `text`/`selection` fields) as `[REDACTED_QUIZ_ANSWERS]`.
   - Scrubs embedded string patterns: JWTs (`[REDACTED_JWT]`), `Bearer` tokens, `sb_secret_*` keys, email addresses (`[REDACTED_EMAIL]`), and auth callback URL query parameters (`code`, `access_token`, `refresh_token`, `token`, `id_token`).

---

## 4. Shared Supabase / AXON Web RPC Compatibility Summary

Verified in [`supabase/migrations/0004_rls_grants_views_and_triggers.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0004_rls_grants_views_and_triggers.sql), [`supabase/migrations/0006_quiz_receipts_and_atomic_rpcs.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0006_quiz_receipts_and_atomic_rpcs.sql), [`supabase/migrations/0007_d4_security_patch.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0007_d4_security_patch.sql), and [`supabase/migrations/0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql), and executed in PGlite:

- **Legacy Web Signatures Preserved:** `enroll_in_course(p_course_id)`, `mark_lesson_started(p_lesson_id)`, `save_video_position(p_lesson_id, p_position, p_last)`, `complete_lesson(p_lesson_id)`, `submit_quiz(p_quiz_id, p_answers)`, `record_study_minutes(p_minutes)`, `current_streak(p_profile)`, `longest_streak(p_profile)`, plus views `answer_options_view` and `course_stats`.
- **Additive Mobile v2 Atomic RPCs:** `enroll_in_course_v2`, `mark_lesson_started_v2`, `complete_lesson_v2`, `save_video_position_v2`, `submit_quiz_verified`, `read_verified_receipt`, `set_bookmark_v2`, and `normalize_tr_answer` coexist without breaking legacy Web callers.

---

## 5. Screen CTA -> Hook -> Repository Coverage

| Flow / Screens | Hooks | Repository / Service |
|---|---|---|
| Auth (`LoginScreen`, `RegisterScreen`, `ResetPasswordScreen`, `AuthCallbackScreen`) | `useSession`, `useSignIn`, `useSignUp`, `useResetPassword`, `useExchangeAuthCode` | `SupabaseAuthRepository` (`auth`) |
| Discovery & Courses (`HomeScreen`, `ExploreScreen`, `SearchScreen`, `CategoryDetailScreen`, `CourseDetailScreen`, `CurriculumScreen`) | `useCategories`, `useCourses`, `useCourseDetail`, `useEnrollCourse` | `SupabaseCatalogRepository` (`catalog`) |
| Learning & Video & Notes (`LessonScreen`, `LessonVideoPlayer`, `LessonNotesSheet`) | `useLessonDetail`, `useMarkLessonStarted`, `useCompleteLesson`, `useVideoCheckpoint`, `useLessonNotes`, `useSaveNote`, `useDeleteNote` | `SupabaseCatalogRepository` + `SupabaseLearningRepository` (`learning`) + SQLite outbox |
| Assessment (`QuizScreen`, `QuizResultScreen`) | `useQuiz`, `useQuizAttempt` | `SupabaseAssessmentRepository` (`assessment`) + SQLite `quiz_drafts` / `outbox` / `verified_receipts` |
| Progress & Gamification (`AchievementsScreen`, `ProfileScreen`, `StatisticsScreen`) | `useProgressSummary`, `useStreakSummary`, `useMissions`, `useAchievements`, `useXpLedger` | `SupabaseGamificationRepository` (`gamification`) / `PersonalRepository` |
| Saved & Calendar (`SavedScreen`, `CourseDetailScreen`, `CalendarScreen`, `StudyPlanSheet`) | `useBookmarks`, `useSetBookmark`, `useStudyPlans`, `useSaveStudyPlan`, `useDeleteStudyPlan` | `SupabaseBookmarkRepository` (`bookmarks`) + `SupabaseCalendarRepository` (`calendar`) |
| Profile, Notifications, Downloads, Settings, Studio | `useProfile`, `useUpdateProfile`, `usePreferences`, `useUpdatePreferences`, `useNotifications`, `useMarkNotificationRead`, `useMarkAllNotificationsRead`, `useDownloadEntitlements`, `useSignOut`, `useManagedCourses`, `useSaveStudioDraft`, `useSetCoursePublished` | `SupabaseProfileRepository`, `SupabaseNotificationRepository`, `SupabaseDownloadRepository`, `SupabaseAuthRepository`, `SupabaseStudioRepository` |

---

## 6. Observed Integration & Contract Findings (V5 Resolution Status)

1. **UI Container Wiring (Phase F — F3–F5 Handoff):** [`RootProviders.tsx`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/providers/RootProviders.tsx) mounts `AppServicesProvider`, and `useAppServices()` / `useOptionalAppServices()` expose all B1–B3 + Studio repositories (`auth`, `catalog`, `learning`, `assessment`, `gamification`, `bookmarks`, `calendar`, `notifications`, `profile`, `downloads`, `personal`, `studio`, `draftPort`, `outboxPort`). Remaining `new Supabase*Repository()` fallbacks inside `src/features/**/ui/` screens and `catalogUiHelpers.ts` / `learningUiHelpers.ts` belong to `@frontend-screens` (`F3`–`F5`).
2. **`mark_lesson_started_v2` & `useVideoCheckpoint` Revision Sync (RESOLVED in `0008` + B2):** `SupabaseLearningRepository.markLessonStarted` now calls `mark_lesson_started_v2(p_lesson_id, p_operation_id)` returning `Result<LessonProgress>` (`revision >= 1`), and `useVideoCheckpoint` synchronizes `revisionRef` monotonically via `initialRevision`, `serverRevision`, and `syncServerRevision(...)` so the first `saveVideoPosition` sends `revision + 1`.
3. **`CatalogRepository.enroll` Idempotency & Payload Conflict (RESOLVED in B1):** `SupabaseCatalogRepository.enroll` now calls `enroll_in_course_v2(p_course_id, p_operation_id)` with `sha256('enroll:' + courseId)` payload-conflict detection (`23505` / `operation_payload_conflict` -> `CONFLICT`).
4. **Full `AccountScopeManager` Adoption Across B3 & Studio (RESOLVED in B3/B4):** `SupabaseCalendarRepository`, `SupabaseNotificationRepository`, `SupabaseDownloadRepository`, `SupabaseStudioRepository`, `SupabaseBookmarkRepository`, `SupabaseProfileRepository`, and `SupabasePersonalRepository` accept `accountScope?: AccountScopeManager`, share the single `AppServices.accountScope` instance, and cancel/discard stale mid-flight calls (`ABORT_ERR`) across `student-a` -> `student-b` transitions.
5. **Pre-Submit `explanation` Isolation & Same-Transaction `ach-quiz-master` Unlock (RESOLVED in `0008` + B2):** `SupabaseAssessmentRepository.getQuiz` projects only `(id, quiz_id, type, prompt, payload_json, points, position)` (never `SELECT *` or `explanation`), and `0008` inserts `quiz_receipts` before `internal_complete_lesson` / `sync_missions` / `sync_achievements` so `ach-quiz-master` unlocks atomically inside `submit_quiz_verified`.

---

## 7. Verification Evidence

Executed against real **PGlite** (`0001`–`0008` + `dev_seed.sql` + real RLS/JWT context) and real disk **SQLite** (`NodeSqliteDriver` / `node:sqlite`):

- `npx jest __tests__/backend __tests__/storage --runInBand` (and `--forceExit`): **5/5 suites, 53/53 tests PASS** (`b1-auth-catalog.test.ts`, `b2-learning-quiz.test.ts`, `b3-personal-services.test.ts`, `b4-e2e-integration.test.ts` 4/4 PASS, `d3-sqlite-sync.test.ts`).
- `npx eslint src/contracts src/features/assessment/data src/features/bookmarks/data src/features/calendar/data src/features/courses/data src/features/downloads/data src/features/learning/data src/features/learning/hooks src/features/notifications/data src/features/personal/data src/features/profile/data src/features/studio/data src/services src/providers/AppServicesProvider.tsx __tests__/backend`: **0 errors, 0 warnings** (exit `0`).
- `npm run typecheck` (`tsc --noEmit`): **0 errors** (exit `0`).
