# Beün Academy — D2 Atomic Transactions, Quiz Receipts & Concurrency Contract

**Contract Version:** `v1.1.0` (V5 `0008` Update)  
**Owner:** `@postgres-transactions` (`D2`)  
**Migrations:** [`0006_quiz_receipts_and_atomic_rpcs.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0006_quiz_receipts_and_atomic_rpcs.sql), [`0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql)  
**Typed Contract:** [`src/data/supabase/database.types.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/data/supabase/database.types.ts)  
**Verification Suite:** [`supabase/tests/d2-transactions.test.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/tests/d2-transactions.test.ts) (`npm run test:db`)

---

## 1. Atomic RPC Inventory & Access Grants

| Function | Caller Access | Purpose & Invariants |
|---|---|---|
| `public.normalize_tr_answer(p_text, p_case_sensitive)` | `anon`, `authenticated`, `service_role` | `tr-nfc-v1` policy: Unicode `NFC`, `btrim`, internal `\s+` collapse, Turkish `İ->i` & `I->ı` folding when `!case_sensitive`. |
| `public.submit_quiz_verified(p_quiz_id, p_quiz_version, p_client_attempt_id, p_request_hash, p_answers)` | `authenticated`, `service_role` | Atomic claim (`pg_advisory_xact_lock` + `UNIQUE (profile_id, client_attempt_id)`), 7-type server grading, writes `quiz_receipts` **before** `internal_complete_lesson` / `sync_missions` / `sync_achievements` so `ach-quiz-master` (`quizzes_passed`) unlocks in the same transaction; immutable receipts & business-unique XP. |
| `public.read_verified_receipt(p_client_attempt_id)` | `authenticated`, `service_role` | Owner-only (`profile_id = auth.uid()`); returns stored `VerifiedQuizReceipt` JSONB or `NULL` (cross-user returns `NULL`). |
| `public.enroll_in_course_v2(p_course_id, p_operation_id)` | `authenticated`, `service_role` | Idempotent enrollment via `operation_idempotency` (`23505` on payload conflict); initializes `course_progress`. |
| `public.mark_lesson_started_v2(p_lesson_id, p_operation_id)` | `authenticated`, `service_role` | `SECURITY DEFINER` (`SET search_path = public`); verifies `auth.uid()`, published course, and active enrollment (`42501 not_enrolled`); idempotent via `operation_idempotency` (`23505 operation_payload_conflict` on different `p_lesson_id`); upserts `lesson_progress` preserving `completed` status and returning full row with current `revision`. Legacy `mark_lesson_started(text)` preserved for Web. |
| `public.complete_lesson_v2(p_lesson_id, p_operation_id)` | `authenticated`, `service_role` | Idempotent completion via `operation_idempotency`; enforces `quiz_pass` (`42501 quiz_required`); monotonic (`completed` never downgraded). |
| `public.complete_lesson(p_lesson_id)` | `authenticated`, `service_role` | Legacy Web signature preserved via `internal_complete_lesson`. |
| `public.save_video_position_v2(p_lesson_id, p_position_seconds, p_revision, p_last_position_json)` | `authenticated`, `service_role` | Monotonic revision winner (`p_revision > existing.revision`); stale responses ignored; supports backward seeks; never completes lesson. |
| `public.set_bookmark_v2(p_item_type, p_item_id, p_desired_state, p_expected_revision, p_operation_id)` | `authenticated`, `service_role` | Desired-state bookmarking with `operation_idempotency` + optimistic concurrency (`40001 revision_conflict` on stale `expected_revision`). |
| `award_xp`, `record_activity`, `recalc_course_progress`, `sync_missions`, `sync_achievements`, `internal_complete_lesson` | **`service_role` ONLY** | Explicitly `REVOKE ALL FROM PUBLIC, anon, authenticated`. |

---

## 2. Quiz Idempotency, Concurrency & Rollback Matrix

| Scenario | Server Behavior | SQLSTATE / Return |
|---|---|---|
| Unauthenticated caller | Rejected before DB writes | `28000` (`auth_required`) |
| Unenrolled caller | Rejected before claim | `42501` (`not_enrolled`) |
| Unpublished quiz or missing quiz | Rejected | `P0002` (`quiz_not_found`) |
| Stale/mismatched `quiz_version` | Rejected | `P0001` (`quiz_version_mismatch`) |
| Quiz with 0 questions | Rejected | `P0001` (`quiz_empty`) |
| Same `(profile_id, client_attempt_id)` + **same** `request_hash` (`completed`) | Returns stored receipt; 0 extra `quiz_attempts`, 0 extra `xp_transactions` | `{ status: 'VERIFIED', receipt }` |
| Same `(profile_id, client_attempt_id)` + **different** `request_hash` | Aborted via conflict guard | `23505` (`attempt_payload_conflict`) |
| Concurrent claim while `status = 'in_progress'` | Returns pending signal without double-execution | `{ status: 'PENDING_REMOTE', reason: 'attempt_in_progress' }` |
| Distinct valid retake (`client_attempt_id` #2) | New `quiz_attempts` & `quiz_receipts` row created; XP business key `quiz:<id>:passed:v1` yields `xpAwarded = 0` | `{ status: 'VERIFIED', receipt }` (`xpAwarded: 0`) |
| Mid-transaction failure (e.g. constraint/trigger fault on `quiz_receipts`) | Full Postgres transaction rollback: 0 partial `quiz_attempts`, `quiz_answers`, `lesson_progress`, or `xp_transactions` | Error propagated cleanly |
| `read_verified_receipt` by foreign user (`student-b` for `student-a` attempt) | Zero leakage | `NULL` |

---

## 3. Seven-Type Server Grading Rules

1. `single` (`selectedOptionId`): validates option belongs to `question_id`; checks `answer_options.is_correct`.
2. `multiple` / `multi` (`selectedOptionIds`): validates non-empty unique option IDs within `minSelections..maxSelections`; exact set match against `is_correct = true`.
3. `boolean` / `truefalse` (`selectedOptionId`): validates option belongs to `question_id`; checks `is_correct`.
4. `fill` (`text`): validates length `<= maxLength`; compares `normalize_tr_answer(text, caseSensitive)` against private `answer_options.label` (`is_correct = true`).
5. `ordering` (`orderedOptionIds`): validates exact permutation of all question option IDs; compares against canonical order (`coalesce(match_key::int, position)`).
6. `matching` (`pairs`): validates every prompt option ID is mapped to an allowlisted `questions.payload_json.matchOptions` label; checks `(pairs ->> option_id) = answer_options.match_key`.
7. `image` (`selection`):
   - `region` mode: validates `regionId` exists in `questions.payload_json.regions`; checks `answer_options.match_key = regionId`.
   - `point` mode: validates `xNorm`, `yNorm` in `[0, 1]`; checks Euclidean distance `<= radiusNorm` against private `answer_options.match_key` JSON target.

---

## 4. Verification Evidence (`@electric-sql/pglite`)

- **Command:** `npm run test:db` (`tsx supabase/tests/run-db-tests.ts`, running `0001`–`0008`)
- **D1 Suite:** `14/14` PASS
- **D2 Suite:** `11/11` PASS (`D2-01` through `D2-11`, covering `normalize_tr_answer`, internal helper revocation, auth/enrollment/version/empty guards, `quiz_pass` enforcement, all 7 quiz types + `image` point mode + immediate same-tx `ach-quiz-master` unlock, idempotent replay row counts, `23505` altered-payload conflict, `PENDING_REMOTE` `in_progress` claim, retake history vs 1x XP, mid-tx rollback atomicity, `complete_lesson_v2` / `save_video_position_v2` / `set_bookmark_v2` concurrency & idempotency, failed quiz 0 XP, `mark_lesson_started_v2` idempotency/conflict/enrollment + `save_video_position_v2(revision + 1)` first-try success, and `0006`/`0008` re-run idempotency).
- **D4 Suite:** `5/5` PASS (`30/30` total DB tests).

---

## 5. B2 / F4 Handoff Notes

- **Quiz Submit (`AssessmentRepository`):**
  1. Compute canonical `requestHash` (lowercase hex SHA-256 over deterministic sorted payload) and generate `clientAttemptId` once per attempt before sending.
  2. Call `supabase.rpc('submit_quiz_verified', { p_quiz_id, p_quiz_version, p_client_attempt_id, p_request_hash, p_answers })`.
  3. On `UNKNOWN`/timeout/network drop after send, **do not rotate `clientAttemptId`** — call `supabase.rpc('read_verified_receipt', { p_client_attempt_id })` or replay `submit_quiz_verified` with the identical key and hash.
  4. Map `23505` (`attempt_payload_conflict` / `operation_payload_conflict`) and `40001` (`revision_conflict`) to `AppErrorCode.CONFLICT`, `42501` (`not_enrolled` / `quiz_required`) to `AppErrorCode.FORBIDDEN`, and `PENDING_REMOTE` to `PENDING`.
- **Learning, Lesson Start & Bookmarks (`LearningRepository` / `PersonalRepository` / `useVideoCheckpoint`):**
  - Call `enroll_in_course_v2`, `mark_lesson_started_v2`, `complete_lesson_v2`, `save_video_position_v2`, and `set_bookmark_v2` using the typed signatures in `src/data/supabase/database.types.ts`.
  - `mark_lesson_started_v2(p_lesson_id, p_operation_id)` returns the `public.lesson_progress` row including server `revision` (`>= 1`). B2 `LearningRepository.markLessonStarted` should return `LessonProgress` and F4 `useVideoCheckpoint` should sync `revisionRef` with both `LessonDetail.progress?.revision` and `markStartedMutation.data?.revision` so the first `save_video_position_v2` sends `revision + 1`.
