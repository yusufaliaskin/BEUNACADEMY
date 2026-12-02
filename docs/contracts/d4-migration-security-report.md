# Beün Academy — D4 Migration Safety, Shared Web Compatibility, Backup/Restore & Security Audit Report

**Contract Version:** `v1.1.0` (V5 `0008` + `dev_seed.sql` Isolation Update)  
**Owner:** `@postgres-transactions` (`D1`/`D2`/`D4` V5)  
**Status:** `VERIFIED_LOCAL_PGLITE` / **`PRODUCTION_PENDING`**  
**Verification Suite:** [`supabase/tests/d4-compatibility-security.test.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/tests/d4-compatibility-security.test.ts) (`npm run test:db`)  
**Additive Patch Migrations:** [`supabase/migrations/0007_d4_security_patch.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0007_d4_security_patch.sql), [`supabase/migrations/0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql)

---

## 1. Shared `AXON Academy Web` Impact & Compatibility Audit

Read-only inspection of `C:\Users\yusuf\Desktop\AXON Academy Web` (`supabase/migrations/*.sql`, `src/lib/queries.ts`, `src/app/**/actions.ts`) against Beün Academy (`0001`–`0006`) identified **4 real backward-compatibility gaps** that would fail if `AXON Academy Web` shared a Supabase project with Beün Academy without an additive patch. All 4 were resolved additively in [`0007_d4_security_patch.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0007_d4_security_patch.sql) without modifying `0001`–`0006`:

| Surface | Gap Discovered in `0001`–`0006` | Additive Resolution in `0007_d4_security_patch.sql` | Verification |
|---|---|---|---|
| `public.submit_quiz(text, jsonb)` | Missing in `0001`–`0006` (Web `submitQuizAction` calls it) | Added `SECURITY DEFINER` RPC supporting legacy & canonical answer payloads, `tr-nfc-v1` normalization, `quiz_receipts` audit rows, and shared XP key `quiz:<id>:passed:v1` (prevents Web+Mobile XP farming) | `D4-01` PASS |
| `public.record_study_minutes(integer)` | Missing in `0001`–`0006` (Web `recordStudyMinutesAction` calls it) | Added `SECURITY DEFINER` RPC clamping `1..60` min, using user IANA `tz`, updating `streak_days` / `learning_activity`, syncing missions/achievements | `D4-01` PASS |
| `public.complete_lesson(text)` | Returned nested camelCase (`courseProgress.*`), breaking Web `completeLessonAction` snake_case fields (`percent`, `completed_lessons`, `xp_awarded`, `streak`, etc.) | Updated `complete_lesson(text)` to return exact Web flat snake_case JSONB while preserving `complete_lesson_v2(text, text)` camelCase contract untouched for mobile | `D4-01` PASS |
| Pre-existing Web schema parity | `contact_messages.subject` was `NOT NULL` (Web sends `NULL`); `learning_paths` lacked `cover_key` / `estimated_minutes`; existing Web tables lacked v2 sync columns (`revision`, `deleted_at`, `tz`, `operation_id`, `quiz_version`, `client_attempt_id`) needed before `0003` partial indexes | `ALTER COLUMN subject DROP NOT NULL`, `ADD COLUMN IF NOT EXISTS` Part 1 legacy expansion block (`ADDITIVE_LEGACY_EXPANSION_START..END`), and `estimated_minutes SET DEFAULT 0` | `D4-01`, `D4-02` PASS |

### Verified Legacy Web Surface Parity & V5 `0008` Additive Fixes
- **6/6 Legacy Web RPCs:** `enroll_in_course(text)`, `mark_lesson_started(text)`, `save_video_position(text, integer, jsonb)`, `complete_lesson(text)`, `submit_quiz(text, jsonb)`, `record_study_minutes(integer)` — all verified working under `authenticated` (`D4-01`) and denied to `anon` / unenrolled callers.
- **V5 `0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql` Fixes (`data-boundary.md` §8 #2 & #5):**
  - **#5 Atomic Quiz Receipt & Achievement Sync:** Both `submit_quiz_verified` and legacy `submit_quiz` now insert `public.quiz_receipts` **before** `internal_complete_lesson` / `sync_missions` / `sync_achievements` inside the same transaction, ensuring `ach-quiz-master` (`quizzes_passed`) unlocks on the exact passing submission (`D2-05` & `D4-01` PASS).
  - **#2 `mark_lesson_started_v2(text, text)`:** Added idempotent `SECURITY DEFINER` (`SET search_path = public`) RPC using `operation_idempotency` and returning the full `public.lesson_progress` row with current `revision`, while preserving legacy `mark_lesson_started(text)` untouched for `AXON Academy Web` (`D2-11` & `D4-04` PASS).
- **Views:** `public.answer_options_view(id, question_id, label, position)` (`security_invoker = false`, filters `c.published = true` and `q.type NOT IN ('fill', 'image')`) and `public.course_stats(course_id, module_count, lesson_count, lesson_minutes)` (`security_invoker = true`) match Web column signatures exactly.

### `dev_seed.sql` Test Isolation & Slug Compatibility (`data-boundary.md` §7.2)
- Scrubbed all forbidden fabricated academic names (`'Dr. Zeynep Kaya'`, `'Bilgisayar Mühendisliği Öğretim Üyesi'`, `'Prof. Dr. Ahmet Yılmaz'`, `'Yazılım Mühendisliği'`) in [`supabase/seed/dev_seed.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/seed/dev_seed.sql) to `'Beün Academy İçerik Ekibi'` and `NULL`, verified by `0`-count assertions in `D1-02` and `D4-04`.
- **Intentional Test-Only Slug Preservation (`course-ai-101` -> `'yapay-zeka-temelleri'`):** [`__tests__/backend/b4-e2e-integration.test.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/__tests__/backend/b4-e2e-integration.test.ts#L967) queries `services.catalog.getCourse('yapay-zeka-temelleri')` against `dev_seed.sql`. Because `dev_seed.sql` is strictly test-only (`NODE_ENV !== 'production'`) and is **never** loaded into the same database alongside `supabase/seed/catalog_5_courses.sql`, preserving `'yapay-zeka-temelleri'` in `dev_seed.sql` keeps all `40/40` backend Jest tests green while `catalog_5_courses.sql` owns the real 5-course curriculum (`course-beun-ai-101`) in staging/production (`ON CONFLICT (id)` / `ON CONFLICT (slug)` pre-flight guard required before any remote apply).
- **Five Starter Courses Idempotent Verification (`D4-06`):** Isolated `PGlite` (`0001`–`0008` + pre-existing `AXON Academy Web` rows + **2 consecutive runs** of `supabase/seed/catalog_5_courses.sql`) verified `5` Beün courses (`python-temelleri`, `web-gelistirme`, `sql-veritabani`, `siber-guvenlik`, `yapay-zeka-temelleri`), `15` modules, `30` lessons, `15` quizzes, `60` questions across all `7` canonical types, `0` duplicates on re-import, intact `AXON Web` courses (`course-axon-ai-101`, `course-axon-data-101`), `0` fake academic names/XP, and `0` `answer_options` rows visible to `anon`/`student-a`.

---

## 2. Additive Migration Strategy, Release Order & Compensating Rollback Plan

### 2.1. Release Order (DB First, Compatible App Second)
1. **Pre-flight Check (Read-Only):** Inspect `supabase_migrations.schema_migrations` on target environment. Never rewrite already-applied historical migrations (`0001`–`0006`).
2. **Pre-migration Backup:** Create logical/physical snapshot and record per-table row counts + SHA-256 manifest before running DDL.
3. **Migration Execution:**
   - **Fresh Beün Academy DB:** Apply `0001` -> `0002` -> `0003` -> `0004` -> `0005` -> `0006` -> `0007` -> `0008` sequentially.
   - **Existing Shared `AXON Academy Web` DB:** Apply `0007` Part 1 (`ADDITIVE_LEGACY_EXPANSION_START..END` `ADD COLUMN IF NOT EXISTS` statements) first so `learning_notes.deleted_at` / `learning_events.deleted_at` / `quiz_attempts.client_attempt_id` exist before `0002`–`0006` partial indexes and triggers, then apply `0001`–`0008` idempotently (proven in `D4-02` with zero loss of legacy `profiles.id`, `quiz_attempts`, `xp_transactions`, `learning_notes`, or `saved_items`).
4. **Post-migration Verification:** Confirm row count preservation on existing tables, `36/36` RLS enabled, and execute smoke RPC calls before releasing compatible mobile (`v2` RPCs) and Web clients.

### 2.2. Lock Impact & Runtime Characteristics
- `ADD COLUMN ... NOT NULL DEFAULT <constant>` on PostgreSQL 11+ (15/16) is a fast metadata-only catalog update without full table rewrite.
- `CREATE INDEX IF NOT EXISTS` statements are safe for small-to-medium staging datasets; for high-traffic production tables (`quiz_attempts`, `learning_activity`), schedule `CREATE INDEX CONCURRENTLY` outside transaction blocks if table size exceeds maintenance thresholds.

### 2.3. Non-Destructive Compensating Rollback Plan
- **Rule:** Never `DROP TABLE` or `DROP COLUMN` on user data tables during rollback (`quiz_receipts`, `operation_idempotency`, `learning_notes`, `xp_transactions` remain intact).
- **RPC/Policy Rollback:** Deploy an additive `0008_compensating_rollback_*.sql` containing `CREATE OR REPLACE FUNCTION` / `DROP POLICY IF EXISTS` + `CREATE POLICY` to restore prior behavior without discarding mobile v2 attempts, receipts, or notes.
- **Full Point-in-Time Recovery:** Only if an unanticipated catalog corruption occurs, restore the pre-migration verified backup snapshot into an isolated instance, validate checksum parity, and promote per operator runbook.

---

## 3. Isolated Backup & Restore Verification (`@electric-sql/pglite`)

Test `D4-03` populated a source `PGlite` database (`0001`–`0008` + `dev_seed.sql` + 3 test users + enrollments, completions, 7-type verified quiz attempt/receipt, XP ledger, bookmarks, notes, calendar events, devices, search history, downloads, and storage objects), extracted a full logical snapshot across all `36` `public.*` tables + `auth.users` + `storage.objects`, and restored into a brand-new empty `PGlite` instance (schema only, zero seed):

- **Restored Scope:** `36` `public.*` tables + `auth.users` + `storage.objects` (`97` total `public.*` rows)
- **Manifest SHA-256 (Source === Target per run):** `18557b0eb0f2133340ee0bc294dd04d8d145a34ab5b0064dd32fd38c9560f2d4` (verified identical between source PGlite and fresh restored target PGlite)
- **Post-Restore Checks:** `0` orphan FK rows (`quiz_receipts -> quiz_attempts`), `read_verified_receipt('att-bk-1')` verified as `student-a` on restored target DB.

---

## 4. Full RLS, Grants, Views, Storage & `SECURITY DEFINER` Security Audit

Verified in `D4-04` (plus `D1` `01`–`14` and `D2` `01`–`11`):
- **RLS Coverage:** `36/36` exposed `public.*` tables have `pg_tables.rowsecurity = true`.
- **Anon Least-Privilege:** `0` privileges (`SELECT`/`INSERT`/`UPDATE`/`DELETE`) on all 23 private tables (`contact_messages` has `INSERT` only, with anti-spoofing `profile_id IS NULL` policy).
- **Authenticated Least-Privilege:** `SELECT` own-row only (`0` `INSERT`/`UPDATE`/`DELETE` table grants) on all 12 server-authoritative tables (`quiz_attempts`, `quiz_answers`, `quiz_receipts`, `lesson_progress`, `course_progress`, `xp_transactions`, `user_levels`, `mission_progress`, `user_achievements`, `streak_days`, `learning_activity`, `operation_idempotency`).
- **Role Escalation Guard:** `guard_profile_role()` blocks non-admin `INSERT` or `UPDATE` of `profiles.role` (`42501`).
- **`SECURITY DEFINER` Audit:** `26/26` `SECURITY DEFINER` functions in `public` schema explicitly lock `search_path` (`search_path=public` or `search_path=public, auth`; zero unset, zero `pg_temp`), and `mark_lesson_started_v2(text,text)` is granted strictly to `authenticated, service_role` (revoked from `PUBLIC, anon`).
- **Internal Helper Revocation:** `6/6` internal helpers (`award_xp`, `record_activity`, `recalc_course_progress`, `sync_missions`, `sync_achievements`, `internal_complete_lesson`) have `EXECUTE` revoked from `PUBLIC`, `anon`, and `authenticated`.
- **Storage & Download Entitlement:** `course-covers` (public read, manager write), `user-avatars` (private `<uid>/...` folder), `lesson-media` (private enrolled published course read), and `0007` hardened `content_downloads` policy requiring `public.is_course_published(course_id)` (`42501` on unpublished draft courses).

---

## 5. Secret & PII Leak Scan

- **Automated Scan (`D4-05`):** Scanned `266` files across `src/`, `modules/`, `supabase/`, `docs/`, `app.config.ts`, and `.env.example`.
  - Hardcoded JWTs (`eyJ...`): `0`
  - `SUPABASE_SERVICE_ROLE_KEY` / `PRIVATE_KEY` / `API_SECRET` hardcoded assignments: `0`
  - Provider secret/API key patterns (`sb_secret_`, `sk_live_`, `AKIA`, `AIza`): `0`
  - PEM private keys: `0`
  - `EXPO_PUBLIC_*SERVICE_ROLE*`: `0`
- **Local Storage Boundary (D3):** SQLite files are explicitly documented as plain OS-sandboxed databases (`assertNoForbiddenSecrets` blocks answer keys, `service_role`, passwords, and tokens from SQLite; auth tokens remain in `expo-secure-store`).

---

## 6. Jest vs. PGlite Test Runner Separation

- Updated [`jest.config.js`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/jest.config.js) `testPathIgnorePatterns` to include `<rootDir>/supabase/tests/`.
- `npx jest --listTests` now discovers only the `14` Jest test suites under `__tests__/` without invoking `tsx` PGlite standalone scripts (`process.exit(1)` worker crashes eliminated).
- Database integration, compatibility, backup/restore, and security tests execute cleanly via `npm run test:db` (`tsx supabase/tests/run-db-tests.ts`).

---

## 7. Production Approval Gate (`PRODUCTION_PENDING`)

No production Supabase database was touched or modified during D1–D4. The following actions remain **explicitly blocked (`PRODUCTION_PENDING`)** until separate user/operator approval and safely provided operator credentials:
1. **Production Migration Ledger Inspection & Apply:** Inspect `supabase_migrations.schema_migrations` on live Supabase and apply `0001`–`0008` (with Part 1 additive expansion first if sharing live `AXON Academy Web` DB).
2. **Production Backup Verification:** Execute and verify live `pg_dump` / Supabase PITR snapshot restore checksum on an isolated staging clone prior to production DDL.
3. **Production Access Policy Sign-Off:** Confirm `open` registration vs `@beun.edu.tr` / institutional SSO allowlist and brand/store release authorization before opening production signup.
