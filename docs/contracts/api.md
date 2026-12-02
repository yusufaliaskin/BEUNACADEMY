# Beün Academy — Shared API, Quiz Receipt & Sync Outbox Contract

**Contract Version:** `v1.1.0` (V5 5-Course & B4/D2 Integration Update)  
**Locked By:** `@data-audit` (`P00-DataAudit-V5`)  
**Consumers:** Phase F (`F1`–`F5`), Phase B (`B1`–`B4`), Phase D (`D1`–`D4`)  
**Typed Source of Truth:** [`src/contracts/`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/contracts/index.ts)  
**V5 Catalog Contract:** [`five-courses-contract.md`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/docs/contracts/five-courses-contract.md)

---

## 1. Architectural Boundary & Invariants

1. **Layer Flow:** `UI (src/features/*/ui)` → `Hooks` → `Use Cases` → `Repository Interfaces (src/contracts/repositories.ts)` → `Supabase Adapter / SQLite Outbox Adapter`. UI components MUST NEVER import or call Supabase directly.
2. **Root Container Injection (`AppServicesProvider`):** [`RootProviders`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/providers/RootProviders.tsx) wraps [`AppServicesProvider`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/providers/AppServicesProvider.tsx). Runtime screens (`src/features/**/ui/` and `src/app/`) MUST resolve repositories via `useAppServices()` / `useOptionalAppServices()` when optional `*Repo` test props are omitted — direct `new Supabase*Repository()` instantiation or module-level un-scoped singleton helpers (`catalogUiHelpers.ts`, `learningUiHelpers.ts`) are prohibited in production UI paths.
3. **Account Scoping:** Every query key, cache entry, SQLite database/partition, outbox record, and repository adapter (`auth`, `catalog`, `learning`, `assessment`, `gamification`, `bookmarks`, `profile`, `calendar`, `notifications`, `downloads`, `studio`) is scoped to `accountId` (`auth.users.id`) via `AccountScopeManager` (epoch + `AbortSignal`). Switching or signing out an account MUST cancel in-flight requests, discard stale `epoch` responses, isolate/clear visible private state, and never replay Account A's outbox queue under Account B.
4. **Server Authority:** User identity (`auth.uid()`), timestamps (`now()`), quiz grading, XP ledger writes, streak calculation, course completion, and role checks are strictly server-authoritative.
5. **Idempotency Keys (`operationId` / `clientAttemptId`):** Every mutation intent generates a stable UUID/ULID **once** when the user initiates the action and persists it locally before network transmission. Retries reuse the same key. Timeout yields `UNKNOWN` or `PENDING`, never a new key.
6. **No Fabricated Defaults or Fake Attribution:** Missing course/lesson metadata (e.g., `subtitle`, `estimatedMinutes`) MUST remain `null` and never be fabricated in UI or adapters. `instructorName` MUST be `null` or `'Beün Academy İçerik Ekibi'` (zero fabricated academic names, ratings, prices, or certificates per [`five-courses-contract.md`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/docs/contracts/five-courses-contract.md)).

---

## 2. Error Semantics & Mapping

All repository methods return `Result<T, AppError>` (`{ ok: true, data } | { ok: false, error }`) or throw normalized `AppError` at hook boundaries per B-phase policy, using the canonical `AppErrorCode` enum:

| `AppErrorCode` | Semantics | Retryable? | Postgres SQLSTATE / Trigger Source |
|---|---|---|---|
| `AUTH_REQUIRED` | Missing, expired, or invalid session | No (re-auth/refresh) | `28000`, `PGRST301`, expired JWT |
| `FORBIDDEN` | Authenticated user lacks enrollment, entitlement, role, or ownership | No | `42501`, RLS violation, `not_enrolled`, `quiz_required` |
| `NOT_FOUND` | Course, lesson, quiz, receipt, or entity missing/unpublished | No | `P0002`, `PGRST116` (`course_not_found`, `lesson_not_found`, `quiz_not_found`) |
| `VALIDATION` | Malformed input, invalid option IDs, cardinality error, payload mismatch | No (until fixed) | `22023`, `23514`, `P0001`, `quiz_empty`, `payload_mismatch` |
| `CONFLICT` | Revision mismatch, duplicate attempt with altered payload, unique collision | Conditional (reconcile) | `23505`, `40001`, `revision_conflict`, `attempt_payload_conflict` |
| `RATE_LIMIT` | Auth/API rate limit exceeded | Yes (backoff) | HTTP `429`, Auth rate limit |
| `NETWORK` | Offline, DNS/TLS/socket failure before server ack | Yes (outbox/backoff) | `TypeError: Network request failed`, offline state |
| `PENDING` | Operation queued offline or server-side attempt still `in_progress` | Yes (poll/replay) | Outbox `PENDING`/`IN_FLIGHT` or RPC `attempt_in_progress` |
| `UNKNOWN` | Timeout after send or unexpected server failure; **do not rotate key** | Yes (replay same key) | HTTP `5xx`, request timeout |

**Security & UX Rules:**
- Auth errors (`signIn`, `requestPasswordReset`) MUST normalize messages to prevent account enumeration.
- Logs record `correlationId` and `code` only — NEVER secrets, tokens, emails, passwords, or answer payloads.

---

## 3. Repository Operations Contract

### 3.1. `AuthRepository`
| Method | Input | Output / Behavior | Notes |
|---|---|---|---|
| `getSession()` | — | `Result<AuthSession \| null>` | Restores session from `SecureStore` / Supabase Auth; validates expiry boundary. |
| `onAuthStateChange(cb)` | Listener callback | Unsubscribe function | Emits session transitions; triggers query/cache reset on account change. |
| `signInWithPassword(input)` | `{ email, password }` | `Result<AuthSession>` | Normalized error text; rate-limit & double-submit safe. |
| `signUp(input)` | `{ email, password, displayName, acceptTerms }` | `Result<SignUpOutcome>` | **Policy-gated** (`data-boundary.md` §5): disabled unless `ACCESS_POLICY_MODE` permits. |
| `requestPasswordReset(input)` | `{ email, redirectUrl }` | `Result<void>` | `redirectUrl` checked against PKCE deep-link allowlist. |
| `updatePassword(input)` | `{ newPassword }` | `Result<void>` | Requires valid recovery or active session. |
| `exchangeAuthCode(input)` | `{ callbackUrl }` | `Result<AuthSession>` | Validates PKCE code/state; rejects expired/replayed/malformed tokens. |
| `signOut(options)` | `{ clearPendingOnConfirm?: boolean }` | `Result<void>` | Clears private visible cache & device push registration; handles pending outbox safely. |
| `deleteAccount(input)` | `{ reauthPasswordOrToken, confirmationPhrase }` | `Result<void>` | Requires fresh re-auth and explicit irreversible consent; gated by authorized backend workflow. |

### 3.2. `CatalogRepository`
| Method | Input | Output / Behavior | Notes |
|---|---|---|---|
| `listCategories()` | — | `Result<Category[]>` | Ordered by `position`. |
| `listCourses(query)` | `{ query?, category?, difficulty?, sort?, cursor?, limit? }` | `Result<PaginatedResult<CourseSummary>>` | `category` accepts both `id` and `slug` (`BUG-007`). `query` uses `tr-TR` locale-aware matching including `skills`. `sort` allowlisted: `'newest' \| 'duration' \| 'title'`. Cursor pagination (`limit` bounded 1..50). |
| `getCourse(input)` | `{ courseIdOrSlug }` | `Result<CourseDetail>` | Published courses only (unless authorized creator/admin); includes modules, ordered lessons, `course_stats` (`0` = `0`, never fabricated), enrollment & bookmark state. `instructorName` is `null` or `'Beün Academy İçerik Ekibi'`. |
| `getLesson(input)` | `{ courseId, lessonId }` | `Result<LessonDetail>` | Cross-checks `module.course_id === courseId`. Returns known `LessonBlock` union, `LessonAsset[]`, linked `QuizSummaryDto \| null` (`quizzes.lesson_id = lessonId`), `previous`/`next` lesson pointers. |
| `enroll(input)` *(if exposed on Catalog adapter for `useEnrollCourse`)* | `{ courseId, operationId }` | `Result<Enrollment>` | Calls `enroll_in_course_v2(p_course_id, p_operation_id)` with `sha256('enroll:' + courseId)` payload-conflict (`CONFLICT` / `23505`) checking. |

### 3.3. `LearningRepository`
| Method | Input | Output / Behavior | Notes |
|---|---|---|---|
| `enroll(input)` | `{ courseId, operationId }` | `Result<Enrollment>` | Idempotent RPC (`enroll_in_course_v2`). Unique `(profile_id, course_id)`. |
| `markLessonStarted(input)` | `{ lessonId, operationId }` | `Result<LessonProgress>` *(returns server `revision >= 1`)* | Calls `mark_lesson_started_v2(p_lesson_id, p_operation_id)` (preserving `mark_lesson_started` for Web) so duplicate `operationId` retries do not spuriously bump `revision` and `operation_payload_conflict` returns `CONFLICT`. Marks `in_progress` if not `completed`; returns authoritative `LessonProgress` (`revision`) so `useVideoCheckpoint` synchronizes `revisionRef` via `initialRevision`, `serverRevision`, or `syncServerRevision(...)` before the first `saveVideoPosition` call. |
| `completeLesson(input)` | `{ lessonId, operationId }` | `Result<CompleteLessonOutcome>` | Checks enrollment & `completion_rule` (`'quiz_pass'` requires verified passing receipt). Idempotent XP (`lesson:<id>:done`). Updates `course_progress` & `enrollments.completed_at`. |
| `saveVideoPosition(input)` | `{ lessonId, positionSeconds, revision, lastPositionMeta? }` | `Result<VideoCheckpoint>` | Debounced/lifecycle checkpoint via `save_video_position_v2`; **separate from completion**. `useVideoCheckpoint` initializes/syncs `revisionRef` monotonically from `max(revisionRef, initialRevision, serverRevision, syncServerRevision)` and sends `revisionRef + 1`. |
| `listNotes(input)` | `{ lessonId }` | `Result<LearningNote[]>` | Excludes tombstoned notes (`deletedAt !== null`). |
| `saveNote(input)` | `{ noteId?, lessonId, body, expectedRevision, operationId }` | `Result<LearningNote>` | Offline-capable via outbox; detects revision `CONFLICT` instead of silent overwrite. |
| `deleteNote(input)` | `{ noteId, expectedRevision, operationId }` | `Result<void>` | Uses `deletedAt` tombstone; partial server sync never deletes unseen local notes. |
| `recordStudyMinutes(input)` | `{ minutes, operationId, clientDay? }` | `Result<StudyMinutesOutcome>` | Clamped `1..60` per event; server derives authoritative day from user IANA `tz`. |

### 3.4. `AssessmentRepository` & 7-Type Quiz Contract
| Method | Input | Output / Behavior | Notes |
|---|---|---|---|
| `getQuiz(input)` | `{ quizId }` | `Result<QuizDetailDto>` | Reads `quizzes`, public `questions` columns **only** (`id, quiz_id, type, prompt, payload_json, points, position` — **explicitly excluding `explanation`**), and `public.answer_options_view`. **Zero answer keys** (`is_correct`, `match_key`, `fill` targets, `image` hotspot answer rects, or pre-submit explanations ever sent). |
| `loadDraft(input)` | `{ quizId, quizVersion }` | `Result<QuizDraft \| null>` | Reads durable SQLite draft scoped by `(accountId, quizId, quizVersion)`. |
| `saveDraft(input)` | `QuizDraft` | `Result<QuizDraft>` | Transactional SQLite write; deleted answers stay deleted across app kill. |
| `submitQuiz(input)` | `CanonicalQuizSubmission` | `Result<SubmitQuizOutcome>` | Locks immutable payload + `SHA-256` `requestHash` + `clientAttemptId` in SQLite/outbox before calling `submit_quiz_verified`. |
| `readReceipt(input)` | `{ clientAttemptId }` | `Result<VerifiedQuizReceipt \| null>` | Calls `read_verified_receipt(p_client_attempt_id)`. Owner-only (`auth.uid()`). Safe for lost-response replay. |

#### 3.4.1. Seven Canonical Quiz Question Types (`PublicQuestionDto` & `QuizAnswerPayload`)
Every question in `BEUN Academy` belongs to a strict discriminated union on `type`:

1. **`single`** (legacy alias `'single'`):
   - Public DTO: `{ type: 'single', options: PublicOption[] }`
   - Answer Payload: `{ type: 'single', selectedOptionId: string }`
   - Validation: `selectedOptionId` must belong to question's published option IDs.
2. **`multiple`** (legacy Web alias `'multi'`):
   - Public DTO: `{ type: 'multiple', options: PublicOption[], minSelections?: number, maxSelections?: number }`
   - Answer Payload: `{ type: 'multiple', selectedOptionIds: string[] }` (deduplicated, sorted in canonical hash)
   - Validation: non-empty unique subset of valid option IDs within bounds.
3. **`boolean`** (legacy Web alias `'truefalse'`):
   - Public DTO: `{ type: 'boolean', options: PublicOption[] }` (2 options: True/False labels)
   - Answer Payload: `{ type: 'boolean', selectedOptionId: string }` (adapter may map boolean <-> option ID if needed, canonical DTO binds to option ID for view consistency)
4. **`fill`**:
   - Public DTO: `{ type: 'fill', placeholder: string | null, maxLength: number, caseSensitive: boolean, normalizationPolicyVersion: 'tr-nfc-v1' }` (**zero options exposed**, matching `q.type <> 'fill'` in `answer_options_view`!)
   - Answer Payload: `{ type: 'fill', text: string }`
   - **Turkish Normalization Policy (`tr-nfc-v1`):** Apply Unicode `NFC`, trim leading/trailing whitespace, collapse internal `\s+` to single `' '`, and if `!caseSensitive`, fold using Turkish locale rules (`I -> ı`, `İ -> i`, `toLocaleLowerCase('tr-TR')` in TS / explicit `translate` + `lower` in Postgres).
5. **`ordering`**:
   - Public DTO: `{ type: 'ordering', items: PublicOption[] }` (client displays via deterministic `seededShuffle(items, question.id)` so initial order never leaks solution)
   - Answer Payload: `{ type: 'ordering', orderedOptionIds: string[] }`
   - Validation: exact permutation of all question option IDs (no duplicates, no omissions).
6. **`matching`**:
   - Public DTO: `{ type: 'matching', prompts: PublicOption[], targetLabels: string[] }` (`targetLabels` read from `questions.payload_json.matchOptions`, NEVER `answer_options.match_key`)
   - Answer Payload: `{ type: 'matching', pairs: Record<string, string> }` (`optionId -> chosenTargetLabel`)
   - Validation: every prompt `optionId` mapped to a label within `targetLabels`.
7. **`image`** (new in BEUN Academy):
   - Public DTO: `{ type: 'image', imageUrl: string, imageAlt: string, aspectRatio: number, selectionMode: 'point' | 'region', regions?: ImageRegionPrompt[] }` (regions show selectable labels/shapes if discrete, NEVER `is_correct` or secret target bounding box!)
   - Answer Payload: `{ type: 'image', selection: { kind: 'point', xNorm: number, yNorm: number } | { kind: 'region', regionId: string } }` (`xNorm`/`yNorm` clamped `0..1`)
   - Validation: normalized coordinates in `[0, 1]` or `regionId` in published `regions`.

#### 3.4.2. Attempt State Machine & `submit_quiz_verified` Atomic Contract
```
DRAFT ──(all required valid)──▶ READY ──(user taps submit; lock payload + SHA256 + clientAttemptId)──▶ SUBMITTING
  ▲                                                                                                      │
  │                                                                         ┌────────────────────────────┴──────────────────────┐
  │                                                                         ▼                                                   ▼
  └────────────(validation/editable retry only on new clientAttemptId)  PENDING_REMOTE ──(replay readReceipt / submit)──▶ VERIFIED
                                                                            │                                                   │
                                                                            └──(retryable network/5xx)──▶ ERROR                 └──(permanent 4xx / payload_mismatch)──▶ REJECTED
```
- **Canonical Payload Hash (`requestHash`):** Lowercase hex `SHA-256` over deterministic JSON `{ quizId, quizVersion, answers: sortedByQuestionId(...) }` where `multiple` arrays are sorted lexicographically and `matching` keys are sorted lexicographically.
- **D2 Server RPC `submit_quiz_verified(p_quiz_id, p_quiz_version, p_client_attempt_id, p_request_hash, p_answers)`:**
  1. Derive `v_uid := auth.uid()`; reject `28000` (`AUTH_REQUIRED`) if null.
  2. Verify enrollment (`42501` `FORBIDDEN`) and published quiz + matching `quiz_version` (`P0002`/`P0001`). Reject empty quizzes (`quiz_empty`).
  3. Validate `p_client_attempt_id` (non-empty UUID/ULID) and `p_request_hash`.
  4. **Atomic Claim:** Acquire `unique (profile_id, client_attempt_id)` insert/claim inside the single Postgres transaction (supplemented by `pg_advisory_xact_lock` on `(profile_id, client_attempt_id)`):
     - If row exists with `status = 'completed'` and **same** `request_hash`: immediately return the **stored `VerifiedQuizReceipt`** (no re-scoring, no extra XP).
     - If row exists with **different** `request_hash`: raise `CONFLICT` (`attempt_payload_conflict` / `23505`).
     - If row exists with `status = 'in_progress'`: return `PENDING` (`attempt_in_progress`) so concurrent double-taps do not execute twice.
  5. Validate every question answer shape/bounds; score server-side against private `answer_options` / `questions.payload_json`; never trust client score/XP.
  6. Persist `quiz_attempts`, `quiz_answers`, immutable `quiz_receipts` row, `award_xp(...)` (using business-unique key e.g. `quiz:<quiz_id>:passed:v1`, independent of `client_attempt_id` so distinct failed/passed attempts don't farm XP), `internal_complete_lesson` (if passed and linked lesson exists), `sync_missions`, `sync_achievements` — **all in one transaction** (all-or-nothing rollback on failure).
     - **`0008` Ordering Invariant:** `INSERT INTO public.quiz_receipts` MUST execute **before** `internal_complete_lesson` / `sync_missions` / `sync_achievements` (in both `submit_quiz_verified` and legacy `submit_quiz`) so `quizzes_passed` achievements (`ach-quiz-master`) observe the newly inserted receipt in the same transaction.
- **D2 Server RPC `read_verified_receipt(p_client_attempt_id)`:**
  - Derives `auth.uid()`, returns stored `VerifiedQuizReceipt` only when `profile_id = auth.uid()`, or `null` if not found. Reveals per-question `explanation` (covering both correct answer reasoning and distractor pedagogical rationales) only post-verification.

### 3.5. `PersonalRepository`, Progress, Gamification & Optional Studio
All B3/Studio repositories (`SupabaseCalendarRepository`, `SupabaseNotificationRepository`, `SupabaseDownloadRepository`, `SupabaseStudioRepository`, `SupabaseBookmarkRepository`, `SupabaseProfileRepository`, `SupabasePersonalRepository`) MUST accept `accountScope?: AccountScopeManager` and reject stale responses across account switches (`epoch`/`AbortSignal` check -> `NETWORK` / `ABORT_ERR`).
| Domain | Methods | Key Rules |
|---|---|---|
| **Gamification** | `getProgressSummary()`, `getXpLedger(cursor, limit)`, `getStreakSummary()`, `getMissions()`, `getAchievements()` | Read-only from server-verified tables/views; weekly windows start ISO Monday in user's IANA `tz`. |
| **Bookmarks** | `listBookmarks()`, `setBookmark({ itemId, itemType, desiredState, expectedRevision, operationId })` | Desired-state (`true`/`false`), NEVER blind toggle on retry. |
| **Calendar** | `listStudyPlans({ fromUtc, toUtc })`, `saveStudyPlan({ id?, title, notes?, courseId?, lessonId?, startsAtUtc, durationMinutes, timezone, status, expectedRevision, operationId })`, `deleteStudyPlan({ id, expectedRevision, operationId })` | UTC instant + intended IANA `tz`; `start < end` / duration `5..480`; tombstone on delete; partial range response never deletes out-of-range local records. |
| **Notifications** | `listNotifications({ cursor, limit })`, `markNotificationRead({ notificationId })`, `markAllNotificationsRead()`, `registerDeviceToken({ token, platform })`, `unregisterDeviceToken({ token })` | Safe `screen_route` allowlist validation; unregister token on logout; no cloud push enabled without explicit credentials/opt-in. |
| **Profile & Prefs** | `getProfile()`, `updateProfile(allowedFields)`, `getPreferences()`, `updatePreferences(allowedFields)` | Strict field allowlists (`display_name`, `username`, `bio`, `avatar_id`, `avatar_url`); `role`, `total_xp`, `level` immutable. |
| **Downloads (Entitled)** | `listDownloads()`, `requestSignedAssetUrl({ assetId })` | Authorized enrollment/entitlement check + short-lived signed URLs + checksum/version. |
| **Studio (Optional Role-Gated)** | `getStudioCourse(courseId)`, `saveStudioDraft(...)`, `publishStudioCourse(...)` | Gated by server `role in ('admin', 'creator', 'moderator')`; student UI never escalates. |

---

## 4. SQLite Local-First & Outbox Contract (`D3`)

- **Per-Account Isolation:** Separate SQLite database file per authenticated user (`beun_user_<accountId>.db`) + separate guest/public catalog cache DB (`beun_public.db`). WAL mode + `PRAGMA foreign_keys = ON`.
- **Outbox Status Enum (`OutboxStatus`):**
  - `PENDING`: Queued locally in same SQLite transaction as the draft/mutation; ready to dispatch.
  - `IN_FLIGHT`: Claimed by the single per-account sync coordinator. Stale `IN_FLIGHT` records (e.g., after app crash) recover to `RETRYABLE` using the **same `operation_id`** and **`payload_hash`**.
  - `RETRYABLE`: Transient failure (`NETWORK`, `RATE_LIMIT`, `UNKNOWN`, `PENDING`) awaiting exponential backoff + jitter (`next_retry_at`).
  - `CONFLICT`: Server reported revision/payload conflict (`CONFLICT`); surfaced to user/domain resolver, not auto-retried blindly.
  - `TERMINAL`: Permanent rejection (`FORBIDDEN`, `VALIDATION`, `NOT_FOUND`, `REJECTED`); stops retrying and surfaces honest error state.
  - `VERIFIED`: Server-confirmed completion/receipt; persisted atomically with durable receipt/state ack (deleting/marking only matching `operation_id` + `expected_revision` so newer local edits survive).
- **Mandatory Outbox Fields:** `operation_id`, `account_id`, `entity_id`, `kind`, `payload`, `payload_hash`, `revision`, `created_at`, `status`, `attempt_count`, `next_retry_at`, `last_error_code`, `depends_on_operation_id`.
- **Forbidden in SQLite:** Private answer keys, `SUPABASE_SERVICE_ROLE_KEY`, raw passwords, OAuth/refresh tokens (tokens belong in `expo-secure-store` only).

### 3.6. Course Final Assessment (`FinalAssessmentPort`, local authority)

- **Scope:** one optional final assessment per course (`local_course_finals.course_id UNIQUE`). It is a course-level graded assessment, stored separately from module quizzes (`local_quizzes`) and from practice attempts, so the three can never be confused.
- **Success rule (explicit):** the minimum pass percentage is applied **per required assessment, never as an average**.
  - The final's own `pass_percent` applies to the final attempt (percent = earned points / total points, rounded).
  - The course `min_quiz_percent` applies to the learner's **latest graded attempt of every module quiz** (skipped when 0).
  - Course completion additionally requires every published lesson complete and, when `requires_projects = 1`, every published mini project complete.
  - When `requires_final = 1`, a **passed graded final attempt** is required. Practice attempts and module-quiz attempts never satisfy the final.
- **Attempts:** graded only, no XP and no lesson completion side effects. Exactly one row per `(profile_id, operation_id)`; replay returns the stored receipt; the history keeps failed attempts so retakes stay honest.
- **Privacy:** public questions never expose answer keys; explanations are returned only inside the learner's own verified receipt.
- **Routes (loopback authority + native dispatch + Metro proxy allowlist):**
  - `GET /api/courses/:courseId/final` — enrolled learner; `null` when the course has no published final.
  - `GET /api/finals/:finalId` — enrolled learner; published final definition.
  - `POST /api/finals/:finalId/attempts` — `{ operationId, finalVersion, requestHash, answers }`.
  - `GET /api/final-attempts/:operationId` — the caller's own receipt only.
  - `GET /api/me/final-attempts` — newest-first history for the caller.
- **Admin:** `saveFinal`, `getFinalEditor`, `listCourseFinals`, `setFinalPublished` studio actions; `updateCoursePolicy` accepts `requiresFinal` and refuses to require a final that is not published.
