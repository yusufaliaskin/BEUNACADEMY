# Beün Academy — D1 Schema Freeze & B1/D2 Handoff

**Contract Version:** `v1.0.0`  
**Owner:** `@postgres-rls` (`D1`)  
**Status:** `FROZEN` (for B1 & D2 handoff; additive changes only in `0006+`)  
**Typed Contract:** [`src/data/supabase/database.types.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/data/supabase/database.types.ts)

---

## 1. Migration Artifacts (Idempotent, PostgreSQL 15/16 + PGlite Verified)

| File | Scope | Notes |
|---|---|---|
| [`0001_core_identity_and_catalog.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0001_core_identity_and_catalog.sql) | `touch_updated_at`, `tr_normalize_text`, `profiles`, `user_preferences`, `categories`, `courses`, `learning_paths`, `learning_path_courses`, `course_modules`, `lessons`, `lesson_blocks`, `lesson_assets` | Built-in `gen_random_uuid()`, Turkish NFC `İ->i`/`I->ı` folding, GIN `search_vector` (`fastupdate = off`) |
| [`0002_learning_quiz_and_gamification.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0002_learning_quiz_and_gamification.sql) | `quizzes`, `questions`, `answer_options`, `quiz_attempts`, `quiz_answers`, `quiz_receipts`, `enrollments`, `lesson_progress`, `course_progress`, `xp_transactions`, `user_levels`, `missions`, `mission_progress`, `achievements`, `user_achievements`, `streak_days`, `learning_activity` | 7 canonical quiz types + legacy `'multi'`/`'truefalse'`; `unique (profile_id, client_attempt_id)` on `quiz_attempts` & `quiz_receipts` |
| [`0003_personal_notifications_and_sync_fields.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0003_personal_notifications_and_sync_fields.sql) | `saved_items`, `learning_notes`, `learning_events`, `notifications`, `search_history`, `contact_messages`, `user_devices`, `content_downloads`, `operation_idempotency` | `revision`, `deleted_at` tombstones, `tz` (`'Europe/Istanbul'` default), `operation_id`, safe `screen_route` check |
| [`0004_rls_grants_views_and_triggers.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0004_rls_grants_views_and_triggers.sql) | RLS on all 36 tables, `REVOKE ALL` + least-privilege `GRANT`s, `answer_options_view`, `course_stats`, `guard_profile_role` (INSERT+UPDATE), `handle_new_user`, `handle_new_profile`, D1 RPCs | Caller-checked `current_streak` / `longest_streak`, `enroll_in_course`, `mark_lesson_started`, `save_video_position` |
| [`0005_storage_buckets_and_policies.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0005_storage_buckets_and_policies.sql) | `course-covers` (public), `user-avatars` (private), `lesson-media` (private) | MIME/size limits + `storage.objects` RLS policies |
| [`dev_seed.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/seed/dev_seed.sql) | Dev/test-only curriculum seed (outside `migrations/`) | 3 categories, 2 published + 1 draft course, 7 quiz types, zero fake user XP |

---

## 2. Security Hardening Summary (Audit Gaps Closed)

1. **`guard_profile_role()` (`BEFORE INSERT OR UPDATE` on `public.profiles`):** Runs as `SECURITY INVOKER` and raises SQLSTATE `42501` (`role_escalation_forbidden`) if an `anon` or non-admin `authenticated` session tries to insert `role <> 'user'` or mutate `role`.
2. **Answer Key Isolation:**
   - `public.answer_options` is completely revoked from `anon` (`42501`) and RLS-gated to `is_content_manager(auth.uid())` for `authenticated` (`0` rows returned to students, `42501` on writes).
   - `public.answer_options_view` (`security_invoker = false`) exposes only `(id, question_id, label, position)` for `courses.published = true` and `questions.type NOT IN ('fill', 'image')` — stripping `is_correct` and `match_key` and never leaking `fill` accepted strings or `image` targets.
3. **Server-Authoritative Ledger & Progress Writes:** `authenticated` receives `SELECT` own-row only (no `INSERT`/`UPDATE`/`DELETE` grants) on `quiz_attempts`, `quiz_answers`, `quiz_receipts`, `lesson_progress`, `course_progress`, `xp_transactions`, `user_levels`, `mission_progress`, `user_achievements`, `streak_days`, `learning_activity`, and `operation_idempotency`.
4. **`contact_messages` Anti-Spoofing:** `anon` can only insert `profile_id IS NULL`; `authenticated` can only insert `profile_id IS NULL OR profile_id = auth.uid()`. Reads are restricted to `is_admin(auth.uid())`.
5. **Cross-User Streak Guard:** `current_streak(p_profile)` and `longest_streak(p_profile)` reject calls (`42501`) whenever `p_profile IS DISTINCT FROM auth.uid()` and caller is neither `admin` nor `service_role`.
6. **Deep-Link Route Safety:** `notifications.screen_route` rejects `//...` and `/\...` bypass patterns via `CHECK`.
7. **Storage Isolation:**
   - `course-covers`: public `SELECT`; write restricted to `is_content_manager(auth.uid())`; 5 MB (`image/jpeg`, `image/png`, `image/webp`).
   - `user-avatars`: private; owner folder `(storage.foldername(name))[1] = auth.uid()::text`; 2 MB image whitelist.
   - `lesson-media`: private; `SELECT` requires `is_content_manager(auth.uid())` or active enrollment in a published course matching `(storage.foldername(name))[1]`; 100 MB media whitelist.

---

## 3. Verified Index & `EXPLAIN` Coverage (`npm run test:db`)

Verified on `@electric-sql/pglite` against representative synthetic rows (`ANALYZE public.courses`, `SET LOCAL enable_seqscan = off`):

| Access Pattern | Index Verified in `EXPLAIN` |
|---|---|
| Published catalog by category & recency | `idx_courses_published_category_created` |
| Catalog Turkish-normalized full-text search | `idx_courses_search_vector_gin` |
| Enrollments by user | `idx_enrollments_profile_enrolled` |
| Lesson progress by user & course | `idx_lesson_progress_profile_course` |
| Quiz receipt lookup by `(profile_id, client_attempt_id)` | `idx_quiz_receipts_profile_attempt` |
| XP ledger pagination by user & timestamp | `idx_xp_transactions_profile_created` |
| Active calendar plans by user & `starts_at` (`deleted_at IS NULL`) | `idx_learning_events_profile_starts` |
| Unread notifications by user & recency | `idx_notifications_profile_read` |
| Bookmarks by `(profile_id, item_type, item_id)` | `idx_saved_items_profile_item` |
| Active lesson notes (`deleted_at IS NULL`) | `idx_learning_notes_profile_lesson` |

---

## 4. RLS & Storage Negative Matrix (`anon`, `student-a`, `student-b`, `admin`)

| Target / Operation | `anon` | `student-a` (owner) | `student-b` (foreign) | `admin` |
|---|---|---|---|---|
| `courses` (`published = true`) `SELECT` | PASS (2) | PASS (2) | PASS (2) | PASS (all 3) |
| `courses` (`published = false`) `SELECT` | 0 rows | 0 rows | 0 rows | PASS |
| `answer_options` `SELECT` | `42501` | 0 rows | 0 rows | PASS |
| `answer_options` `INSERT/UPDATE/DELETE` | `42501` | `42501` | `42501` | PASS |
| `answer_options_view` (`fill` / `image`) | 0 rows | 0 rows | 0 rows | 0 rows |
| `profiles.role` `INSERT/UPDATE` escalation | `42501` | `42501` | `42501` | PASS |
| `xp_transactions` / `user_levels` / `quiz_receipts` direct write | `42501` | `42501` | `42501` | `42501` (RPC/service only) |
| `learning_notes` / `learning_events` / `saved_items` own vs foreign | `42501` | PASS own | 0 rows / `42501` spoof | N/A (owner-scoped) |
| `contact_messages` foreign `profile_id` spoof | `42501` | `42501` (if `student-b`) | `42501` (if `student-a`) | `SELECT` PASS |
| `current_streak(student-b)` | `42501` | `42501` | PASS own | PASS |
| `storage.objects` (`user-avatars/<student-a>/...`) | 0 rows | PASS own | 0 rows / `42501` upload | `SELECT/DELETE` PASS |
| `storage.objects` (`lesson-media/<enrolled-course>/...`) | 0 rows | PASS enrolled | 0 rows (not enrolled) | PASS |

---

## 5. `AXON Academy Web` Additive Compatibility

- All catalog primary keys remain deterministic `text` (`categories`, `courses`, `course_modules`, `lessons`, `lesson_blocks`, `quizzes`, `questions`, `answer_options`, `missions`, `achievements`).
- All user-scoped tables use `uuid` `profile_id -> auth.users(id)` (or `profiles(id)`).
- Existing view shapes (`answer_options_view(id, question_id, label, position)` and `course_stats(course_id, module_count, lesson_count, lesson_minutes)`) and D1 RPC names (`enroll_in_course`, `mark_lesson_started`, `save_video_position`, `current_streak`, `longest_streak`) are preserved.
- `questions.type` permits both canonical (`multiple`, `boolean`, `image`) and legacy Web (`multi`, `truefalse`) types.
- **Additive Rule:** If targeting a shared staging/Web DB that already has `0001`–`0006` applied, never overwrite historical migrations; apply only additive `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` / new tables / new `*_verified` or `*_v2` RPCs after inspecting `supabase_migrations.schema_migrations`.

---

## 6. B1 & D2 Handoff Notes

- **For `B1` (`Supabase Client & Repositories`):**
  - Import `Database`, `Tables`, `TablesInsert`, `TablesUpdate`, `Views` from `src/data/supabase/database.types.ts` with `createClient<Database>(...)`.
  - Read quiz choices from `public.answer_options_view` (never `public.answer_options`), and map `'multi' <-> 'multiple'` / `'truefalse' <-> 'boolean'` at the adapter boundary if legacy Web rows exist.
  - Use `storage.from('user-avatars')` under `${userId}/...` and `storage.from('lesson-media')` via short-lived signed URLs for enrolled courses only.
- **For `D2` (`0006+` Atomic Quiz & XP Transactions):**
  - Build `submit_quiz_verified(p_quiz_id, p_quiz_version, p_client_attempt_id, p_request_hash, p_answers)`, `read_verified_receipt(p_client_attempt_id)`, `complete_lesson_v2`, and `record_study_minutes_v2` in `0006_*.sql` on top of `quiz_receipts`, `quiz_attempts`, `xp_transactions`, `operation_idempotency`, and `tr_normalize_text`.
  - Keep all writes inside a single transaction using `unique (profile_id, client_attempt_id)` + `pg_advisory_xact_lock`, and `REVOKE ALL FROM PUBLIC, anon` on all internal helper functions (`award_xp`, `record_activity`, `recalc_course_progress`, `sync_missions`, `sync_achievements`).
