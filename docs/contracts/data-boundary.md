# Beün Academy — Data Boundary & Compatibility Audit

**Contract Version:** `v2.0.0` (V5 Audit Update)  
**Audit Date:** `2026-11-26`  
**Owner:** `@data-audit` (`P00-DataAudit-V5`)  
**Status:** `LOCKED` (for D1, D2, B1–B4, F3–F5 handoff; Cloud target `DB_TARGET_UNVERIFIED_CLOUD` / `PRODUCTION_PENDING`)  
**Related V5 Contract:** [`five-courses-contract.md`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/docs/contracts/five-courses-contract.md)

---

## 1. Audit Scope & Verified Ground Truth

This audit inspected two existing desktop directories **read-only** without reading or logging any `.env` secrets, JWTs, service-role keys, passwords, or personal data (PII):

1. **`C:\Users\yusuf\Desktop\Axon`**
   - **Finding:** This directory is **not** a mobile LMS codebase; it is the **Axon (`.ax`) programming language & AXVM** C99/bytecode project (`ax.exe`, `axc.exe`, `axvm.exe`, `axm.exe`, `lib/`, `examples/`, `tests/`).
   - **Database/Supabase presence:** None. Zero `supabase/`, migrations, SQL schemas, RPCs, or `.env` files exist in `C:\Users\yusuf\Desktop\Axon`.
   - **Implication:** No legacy mobile SQLite or Supabase migration files exist on disk there; the shared data model ground truth resides in `AXON Academy Web`.

2. **`C:\Users\yusuf\Desktop\AXON Academy Web`**
   - **Finding:** Next.js + Supabase SSR (`@supabase/ssr`, `@supabase/supabase-js`) web application sharing a Supabase project intended for cross-platform parity (confirmed in `.env.example` comment: `"Supabase — aynı proje Android uygulamasıyla paylaşılır"` and `.argon/decisions/ADR-001-shared-supabase-schema.md`).
   - **Env Variable Names Only (`.env.example`):**
     - `NEXT_PUBLIC_SUPABASE_URL`
     - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
     - `SUPABASE_SERVICE_ROLE_KEY` (commented out, server-only maintenance only; prohibited in client bundles)
     - `NEXT_PUBLIC_SITE_URL`
   - **Migrations on Disk (`supabase/migrations/`):** 6 SQL files (`0001_schema.sql` through `0006_contact.sql`), verified against `@electric-sql/pglite` via `scripts/verify-sql.ts`.

---

## 2. Existing Supabase Schema Inventory (`0001`–`0006`)

### 2.1. Tables (32 Total)
| Domain | Table Name | PK Type | Key Columns / Constraints | RLS & Client Grants |
|---|---|---|---|---|
| Identity | `public.profiles` | `uuid` (`auth.users.id`) | `display_name`, `username` (unique), `avatar_id`, `avatar_url`, `bio`, `role` (`'user'\|'admin'`), `onboarding_completed`, `onboarding_step` | `authenticated`: `SELECT`, `INSERT`, `UPDATE`, `DELETE` own row; `is_admin()` read |
| Identity | `public.user_preferences` | `uuid` (`profiles.id`) | `theme_preference`, `language`, `daily_goal_minutes`, `level`, `interests_json`, `reminder_time`, `reminders_enabled`, `notify_*`, `reduce_motion`, `font_scale`, `high_contrast` | `authenticated`: CRUD own row |
| Catalog | `public.categories` | `text` | `slug` (unique), `name`, `description`, `accent`, `artwork_key`, `position` | Public `SELECT`; `is_admin()` write |
| Catalog | `public.courses` | `text` | `slug` (unique), `category_id`, `title`, `subtitle`, `description`, `cover_key`, `difficulty`, `language`, `estimated_minutes`, `outcomes_json`, `prerequisites_json`, `skills_json`, `target_audience`, `instructor_name`, `instructor_title`, `published`, `content_version`, `search_vector` (GIN) | `SELECT` if `published or is_admin()`; `is_admin()` write |
| Catalog | `public.learning_paths` | `text` | `slug` (unique), `title`, `objectives_json`, `completion_json`, `published` | `SELECT` if `published or is_admin()`; `is_admin()` write |
| Catalog | `public.learning_path_courses` | `(learning_path_id, course_id)` | `position` | `SELECT` via parent `published`; `is_admin()` write |
| Catalog | `public.course_modules` | `text` | `course_id`, `name`, `position`, `completion_requirement`, unique `(course_id, position)` | `SELECT` via parent `published`; `is_admin()` write |
| Catalog | `public.lessons` | `text` | `module_id`, `title`, `type`, `estimated_minutes`, `objective`, `blocks_version`, `completion_rule` (`'view'\|'quiz_pass'`), `preview`, `position`, `xp_reward`, unique `(module_id, position)` | `SELECT` via parent `published`; `is_admin()` write |
| Catalog | `public.lesson_blocks` | `text` | `lesson_id`, `type`, `position`, `payload_json`, unique `(lesson_id, position)` | `SELECT` via parent `published`; `is_admin()` write |
| Catalog | `public.lesson_assets` | `uuid` | `lesson_id`, `kind`, `uri`, `bytes`, `checksum` | `SELECT` via parent `published`; `is_admin()` write |
| Quiz | `public.quizzes` | `text` | `lesson_id`, `course_id`, `title`, `question_count`, `time_limit_seconds`, `pass_percent`, `xp_reward`, `position` | `SELECT` via parent `published`; `is_admin()` write |
| Quiz | `public.questions` | `text` | `quiz_id`, `type`, `prompt`, `payload_json`, `explanation`, `points`, `position` | `SELECT` via parent `published`; `is_admin()` write |
| Quiz | `public.answer_options` | `text` | `question_id`, `label`, `is_correct`, `match_key`, `position` | **Revoked from `anon`**. `authenticated` RLS `is_admin()` ONLY |
| Quiz | `public.quiz_attempts` | `uuid` | `profile_id`, `quiz_id`, `lesson_id`, `status`, `score`, `max_score`, `percent`, `passed`, `started_at`, `completed_at` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Quiz | `public.quiz_answers` | `(attempt_id, question_id)` | `response_json`, `is_correct`, `points_awarded` | `authenticated`: `SELECT` own via `quiz_attempts` (RPC-only writes) |
| Learning | `public.enrollments` | `uuid` | `profile_id`, `course_id`, `enrolled_at`, `completed_at`, unique `(profile_id, course_id)` | `authenticated`: `SELECT`, `INSERT`, `DELETE` own |
| Learning | `public.lesson_progress` | `uuid` | `profile_id`, `lesson_id`, `course_id`, `status`, `progress_percent`, `position_seconds`, `started_at`, `completed_at`, `last_position_json`, unique `(profile_id, lesson_id)` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Learning | `public.course_progress` | `uuid` | `profile_id`, `course_id`, `percent`, `completed_lessons`, `total_lessons`, `completed_modules`, `total_modules`, `last_lesson_id`, `last_activity_at`, `completed_at`, unique `(profile_id, course_id)` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Personal | `public.saved_items` | `uuid` | `profile_id`, `item_type`, `item_id`, unique `(profile_id, item_type, item_id)` | `authenticated`: CRUD own |
| Personal | `public.learning_notes` | `uuid` | `profile_id`, `lesson_id`, `body`, `created_at`, `updated_at` | `authenticated`: CRUD own |
| Personal | `public.learning_events` | `uuid` | `profile_id`, `title`, `notes`, `course_id`, `lesson_id`, `starts_at`, `duration_minutes`, `status` (`'planned'\|'completed'\|'cancelled'`) | `authenticated`: CRUD own |
| Gamification | `public.xp_transactions` | `uuid` | `profile_id`, `event_key`, `amount`, `reason`, `course_id`, unique `(profile_id, event_key)` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Gamification | `public.user_levels` | `uuid` (`profiles.id`) | `level`, `total_xp`, `title`, `updated_at` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Gamification | `public.missions` | `text` | `key` (unique), `title`, `type`, `target`, `xp_reward`, `active`, `period` | `SELECT` if `active`; `is_admin()` write |
| Gamification | `public.mission_progress` | `uuid` | `profile_id`, `mission_id`, `progress`, `completed`, `completed_at`, unique `(profile_id, mission_id)` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Gamification | `public.achievements` | `text` | `key` (unique), `condition_type`, `condition_target`, `xp_reward`, `tier` | Public `SELECT`; `is_admin()` write |
| Gamification | `public.user_achievements` | `uuid` | `profile_id`, `achievement_id`, `unlocked_at`, unique `(profile_id, achievement_id)` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Gamification | `public.streak_days` | `uuid` | `profile_id`, `day`, `minutes`, `lessons_completed`, `xp_earned`, `goal_met`, unique `(profile_id, day)` | `authenticated`: `SELECT` own only (RPC-only writes) |
| Gamification | `public.learning_activity` | `uuid` | `profile_id`, `course_id`, `lesson_id`, `type`, `minutes`, `xp`, `day` | `authenticated`: `SELECT` own only (RPC-only writes) |
| System | `public.notifications` | `uuid` | `profile_id`, `title`, `body`, `kind`, `screen_route`, `read`, `read_at` | `authenticated`: `SELECT`, `UPDATE`, `DELETE` own |
| System | `public.search_history` | `uuid` | `profile_id`, `query`, `result_count`, `created_at` | `authenticated`: CRUD own |
| System | `public.contact_messages` | `uuid` | `name`, `email`, `subject`, `message`, `profile_id` | `anon`/`authenticated` `INSERT`; `is_admin()` `SELECT` |

### 2.2. Views, Triggers & Functions (`0001`–`0005`)
- **Views:**
  - `public.answer_options_view` (`security_invoker = false`): Exposes `(id, question_id, label, position)` where `courses.published = true` and `questions.type <> 'fill'`. Strips `is_correct` and `match_key`.
  - `public.course_stats` (`security_invoker = true`): Exposes `(course_id, module_count, lesson_count, lesson_minutes)`.
- **Triggers:**
  - `touch_updated_at()` on `profiles`, `courses`, `learning_paths`, `learning_notes`.
  - `handle_new_user()` (`AFTER INSERT` on `auth.users`) -> creates `profiles`, `user_preferences`, `user_levels`.
  - `handle_new_profile()` (`AFTER INSERT` on `public.profiles`) -> ensures `user_preferences`, `user_levels`.
  - `guard_profile_role()` (`BEFORE UPDATE` on `public.profiles`) -> resets `new.role = old.role` if `auth.uid()` is non-null and not admin.
- **Internal Functions (`REVOKE ALL FROM public, anon, authenticated`):**
  - `award_xp(p_profile, p_event_key, p_amount, p_reason, p_course_id)`
  - `record_activity(p_profile, p_day, p_minutes, p_lessons, p_xp, p_course_id, p_lesson_id, p_type)`
  - `recalc_course_progress(p_profile, p_course_id, p_last_lesson)`
  - `sync_missions(p_profile)`
  - `sync_achievements(p_profile)`
- **Client-Callable `SECURITY DEFINER` RPCs (`set search_path = public`):**
  - `is_admin(uid)`
  - `current_streak(p_profile)`, `longest_streak(p_profile)`
  - `enroll_in_course(p_course_id)`
  - `record_study_minutes(p_minutes)`
  - `save_video_position(p_lesson_id, p_position, p_last)`
  - `mark_lesson_started(p_lesson_id)`
  - `complete_lesson(p_lesson_id)`
  - `submit_quiz(p_quiz_id, p_answers)`

### 2.3. Audit Gaps Discovered in Existing `AXON Academy Web` Migrations
1. **Missing `0007_hardening.sql` on disk:** `AXON Academy Web/tests/unit/security-policies.test.ts` references `supabase/migrations/0007_hardening.sql` (checking `guard_profile_role` on `INSERT`, `contact_messages.profile_id` spoofing, notification preference checks in `sync_achievements` / `complete_lesson`, `pg_advisory_xact_lock`, `quiz_empty` check, and `p_profile is distinct from auth.uid()`). That file does **not** exist in `AXON Academy Web/supabase/migrations/`. D1 must include these hardenings in the Beün Academy schema.
2. **No Storage buckets or Storage RLS policies:** `0001`–`0006` define zero `storage.buckets` or `storage.objects` policies. D1 must define separate public course covers vs. private user avatars / lesson media with signed URLs and MIME/size limits.
3. **No Quiz Idempotency / Receipt Table / Version Freeze:** Legacy `submit_quiz(text, jsonb)` creates a new `quiz_attempts` row on every network retry, lacks `client_attempt_id`, `request_hash`, `quiz_version`, `read_verified_receipt`, and swallows `complete_lesson` errors.
4. **6 Quiz Types vs. 7 Quiz Types:** Legacy schema/Web supports `single`, `multi`, `truefalse`, `fill`, `ordering`, `matching`. Beün Academy requires **7** canonical types: `single`, `multiple`, `boolean`, `fill`, `ordering`, `matching`, `image`.
5. **Turkish Normalization in SQL:** Legacy `normalize_answer(p text)` uses SQL `lower(...)`, which is locale-sensitive and does not perform explicit `tr-TR` `İ -> i` / `I -> ı` folding reliably across Postgres collations.
6. **Concurrency/Tombstone/Timezone Fields Missing:** `learning_notes`, `learning_events`, `saved_items`, and `lesson_progress` lack `revision` (`integer`), `deleted_at` (`timestamptz` tombstone), `tz` (`text` IANA timezone), and `operation_id` (`text`).
7. **Unverified RPC Caller Identity in Streak Functions:** `current_streak(p_profile)` and `longest_streak(p_profile)` are `SECURITY DEFINER` and `GRANT EXECUTE ... TO authenticated` without checking `p_profile = auth.uid()`, allowing a caller who passes another user's UUID to inspect their streak count.

---

## 3. Shared Web Compatibility Boundary

If Beün Academy shares a Supabase project with `AXON Academy Web` (staging or future unified deployment), **ALL schema and RPC changes MUST be strictly additive and backward-compatible**.

### 3.1. Immutable Contracts (DO NOT BREAK)
1. **Deterministic `text` primary keys** for catalog entities (`categories`, `courses`, `course_modules`, `lessons`, `lesson_blocks`, `quizzes`, `questions`, `answer_options`, `missions`, `achievements`) and **`uuid` `profile_id`** linked to `auth.users(id)` for user-scoped tables. Do not alter catalog PK types to UUID.
2. **Existing table & column names** read/written by Web (`src/lib/queries.ts`, `src/app/*/actions.ts`, `src/app/(admin)/actions.ts`): never rename, drop, or tighten NOT NULL without defaults on existing columns.
3. **Existing `public.answer_options_view` columns** (`id, question_id, label, position`) and `public.course_stats` columns (`course_id, module_count, lesson_count, lesson_minutes`): keep exact signatures and `q.type <> 'fill'` + `c.published` filtering.
4. **Legacy RPC signatures** called by Web (`enroll_in_course(text)`, `mark_lesson_started(text)`, `complete_lesson(text)`, `submit_quiz(text, jsonb)`, `save_video_position(text, integer, jsonb)`, `record_study_minutes(integer)`): keep existing signatures functional; introduce new capabilities as **new versioned RPCs** (e.g., `submit_quiz_verified`, `read_verified_receipt`, `complete_lesson_v2`, `save_video_position_v2`, `enroll_in_course_v2`) or optional defaulted parameters only if PostgREST overload resolution stays unambiguous (prefer distinct `*_v2` / `*_verified` names!).
5. **Quiz question `type` compatibility:** Existing Web recognizes `single`, `multi`, `truefalse`, `fill`, `ordering`, `matching`.
   - Mobile domain contract uses canonical names: `single | multiple | boolean | fill | ordering | matching | image`.
   - The Supabase adapter layer maps `'multi' <-> 'multiple'` and `'truefalse' <-> 'boolean'` bidirectionally at the DB boundary unless/until Web is updated in a separate coordinated release, while DB `CHECK` constraints (if added) must permit both legacy (`multi`, `truefalse`) and canonical (`multiple`, `boolean`, `image`) values or normalize in RPCs.
6. **Never modify historical migration files** (`0001`–`0006`) if targeting an already-migrated DB; append `0007+` additive migrations after inspecting `supabase_migrations.schema_migrations`.

### 3.2. Additive-Only Evolution Rules (Allowed for D1/D2)
- `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` with safe `DEFAULT` values (e.g., `revision integer not null default 1`, `deleted_at timestamptz`, `tz text not null default 'Europe/Istanbul'`, `client_attempt_id text`, `request_hash text`, `quiz_version integer not null default 1`).
- New tables (`quiz_receipts`, `user_devices`, `content_downloads`, `idempotency_keys` if separated) with RLS enabled by default.
- New `SECURITY DEFINER` RPCs (`submit_quiz_verified`, `read_verified_receipt`, etc.) with `set search_path = public` and restricted `GRANT EXECUTE`.
- New Storage buckets (`course-covers`, `user-avatars`, `lesson-media`) and `storage.objects` policies.

---

## 4. Security & Integrity Rules Inherited from AXON Audit

No implementation code is copied from `AXON Academy Web`. The following **rules** are mandatory in Beün Academy:
1. **Zero Client Trust for XP, Progress, Role, or Grading:** Clients never write `xp_transactions`, `user_levels`, `lesson_progress`, `course_progress`, `quiz_attempts`, `quiz_answers`, `quiz_receipts`, `mission_progress`, `user_achievements`, `streak_days`, or `learning_activity`. `authenticated` gets `SELECT` own-row only; writes happen strictly in `SECURITY DEFINER` RPCs.
2. **Answer Key Isolation:** `answer_options` (`is_correct`, `match_key`) and `image` target answer geometry must remain inaccessible to `anon` and non-admin `authenticated` users via both table grants and views. `fill` accepted strings are never returned to clients before grading. `ordering` options are shuffled deterministically (`seededShuffle(items, questionId)`). `matching` target labels come from `questions.payload_json.matchOptions`.
3. **Immutable Role & Trigger Hardening:** Guard `profiles.role` on **both `INSERT` and `UPDATE`** so non-service sessions cannot self-assign `'admin'` or `'moderator'`/`'creator'` at signup or update.
4. **Immutable Event Ledger vs. Resettable State (`BUG-001`–`BUG-003`):** Cumulative achievements count from immutable `xp_transactions`, never from daily/weekly resettable `mission_progress`. Weekly windows use ISO 8601 Monday (`date_trunc('week', ...)` / `weekStartsOn: 1`) in the user's configured IANA timezone (`Europe/Istanbul` default).
5. **Türkçe (`tr-TR`) Case Folding (`BUG-006`):** Client and server text search and `fill` answer normalization must handle Turkish `İ -> i` and `I -> ı` explicitly under NFC normalization, not naive ASCII `.toLowerCase()`.
6. **Auth Redirect & Callback Hardening:** Deep links and auth redirects must validate against an explicit allowlist and block backslash bypasses (`/\evil.com`). `SUPABASE_SERVICE_ROLE_KEY` is forbidden in mobile builds, Expo `EXPO_PUBLIC_*` variables, and logs.

---

## 5. Access Policy Decision (Registration & Account Scope)

Per `00_BASLA.md` and `05_BACKEND.md`, whether Beün Academy is open-registration or university-restricted (`@beun.edu.tr` / institutional SSO) is a **product/institutional governance decision**.

| Environment | Registration & Auth Policy | Justification |
|---|---|---|
| **Local Dev** | Pre-seeded local SQLite fixtures + optional PGlite test users (`student-a`, `student-b`, `admin`). No live PII. | Enables offline, negative cross-account, and RLS tests without cloud credentials. |
| **Staging (Default)** | **Closed public signup by default** (`ACCESS_POLICY_MODE = 'invite_or_allowlist'`). Authentication uses pre-provisioned isolated staging test accounts (`email + password` / PKCE callback) or explicit staging domain allowlist. | Safe default (`05_BACKEND.md`): prevents unauthenticated/arbitrary accounts from polluting staging until institutional policy is signed off. |
| **Production** | **GATE: `PRODUCTION_ACCESS_APPROVAL_PENDING`**. Public signup (`open`) OR university domain/SSO restriction (`university_domain` / `institutional_sso`) **must not** be enabled in production without explicit user/institution approval. No fake SSO/MFA providers in UI. | Prevents unauthorized institutional impersonation (`00_BASLA.md`: "Marka izni doğrulanana dek resmi üniversite ürünü olarak yayınlanmaz") and unapproved open registration. |

---

## 6. Connected Supabase Target & Environment Boundary Matrix (V5 Audit)

### 6.1. Read-Only Runtime, MCP, CLI & Env Verification (`2026-11-26`)
1. **Supabase MCP Server:** `C:\Users\yusuf\.gemini\config\plugins\supabase\mcp_config.json` points to `https://mcp.supabase.com/mcp` (`antigravity-plugin v0.1.17`), **however** no Supabase MCP tools (`execute_sql`, `get_advisors`, `list_projects`) are exposed or OAuth-authenticated in this worker runtime, and no workspace `.mcp.json` exists. `list_plugin_accounts` reports Google Workspace plugins only (`gdocs`, `gdrive`, `gmail`, `gsheets`, `gslides`).
2. **Supabase CLI & Docker:** Neither `supabase` CLI nor `docker` is installed in `PATH` (`NOT_FOUND`). `supabase/config.toml` and `supabase/.temp/` do not exist. Node.js `v26.13.1` is available.
3. **Environment Files (Names Only — Zero Secrets Read):** Both `BEUN Academy` and `AXON Academy Web` contain `.env.example` only; `.env` and `.env.local` are absent in the workspace. No live `EXPO_PUBLIC_SUPABASE_URL` project ref is bound in repo config.
4. **Target Classification (`DB_TARGET_UNVERIFIED_CLOUD` / `PRODUCTION_PENDING`):**
   - Because live target `project_ref`, owner, `dev`/`staging`/`prod` tier, `supabase_migrations.schema_migrations` ledger, and live row counts could **not** be verified read-only from this session, **no remote/cloud Supabase database is assumed or mutated**.
   - Local schema, RLS, transaction, and E2E tests execute exclusively against in-process `@electric-sql/pglite` (`npm run test:db`) and local `node:sqlite` / `expo-sqlite`.
   - **Hard Gate:** Any remote `catalog_5_courses.sql` import or `0008` migration requires prior read-only target inspection (`project_ref`, environment classification, existing course count), explicit operator confirmation if `prod`, and zero `supabase db reset --linked` / `TRUNCATE` / `DROP` / `DELETE` of existing courses.

### 6.2. Environment Isolation Rules
| Dimension | Local Dev / Test | Staging (Isolated Supabase) | Production (Live Supabase) |
|---|---|---|---|
| **Postgres Engine** | In-process `@electric-sql/pglite` (runs `0001`–`0008` cleanly without Docker/CLI) | Dedicated isolated Supabase staging project (`EXPO_PUBLIC_SUPABASE_URL` staging) | **TOUCH FORBIDDEN** without explicit approval, backup proof, and migration ledger check |
| **SQLite Engine** | Real `expo-sqlite` / Node SQLite DB on test fixture (never mocked away in D3 acceptance) | Real `expo-sqlite` per-account DB (`beun_user_<accountId>.db`) | Real `expo-sqlite` per-account DB + OS `SecureStore` for session tokens |
| **Curriculum & Seed** | `dev_seed.sql` (test-only fixture, guarded `NODE_ENV !== 'production'`) or `catalog_5_courses.sql` PGlite verification | `catalog_5_courses.sql` (after existing-content check); **zero demo XP/streaks**; isolated QA test accounts only | **NO `dev_seed.sql`, NO reset, NO demo users.** Additive `catalog_5_courses.sql` only after explicit approval & existing-content check |
| **Secrets & PII** | `.env.local` gitignored; `.env.example` contains variable names only. Zero real user PII. | Non-prod staging anon key only; `service_role` never in mobile bundle/logs | Encrypted platform storage (`SecureStore`); zero PII/tokens in JS logs, error reports, or `.argon/` |
| **Destructive Ops** | `reset` allowed only inside ephemeral PGlite / local SQLite test temp files | Reset only on explicit staging reset; never affect Web prod | **Strictly prohibited.** Rollbacks use additive compensating migrations after backup restore verification |

---

## 7. `dev_seed.sql` V5 Audit & `AXON Academy Web` Catalog Parity

1. **`AXON Academy Web` Catalog Parity (`C:\Users\yusuf\Desktop\AXON Academy Web\supabase\migrations\0004_seed.sql`):**
   - Existing Web seed defines `cat-ai` (`yapay-zeka`), `cat-data` (`veri-bilimi`), `course-axon-ai-101` (`yapay-zekaya-giris`), and `course-axon-data-101` (`sql-ile-veri-sorgulama`).
   - Beün Academy's 5 V5 starter slugs (`python-temelleri`, `web-gelistirme`, `sql-veritabani`, `siber-guvenlik`, `yapay-zeka-temelleri`) have **zero slug/ID collision** with `AXON Academy Web`. On a shared DB, both sets coexist additively without deleting Web rows.
2. **Defects Audited in Current `supabase/seed/dev_seed.sql`:**
   - **Insufficient Catalog:** Seeds only 2 published courses (`course-ai-101`, `course-rn-201`) + 1 draft (`course-draft-301`) instead of the 5 V5 starter courses (30 lessons + 15 module quizzes).
   - **Forbidden Fabricated Academic Names:** Contains `'Dr. Zeynep Kaya'` (`'Bilgisayar Mühendisliği Öğretim Üyesi'`) and `'Prof. Dr. Ahmet Yılmaz'` (`'Yazılım Mühendisliği'`), explicitly banned by `10_BES_KURS_SUPABASE.md` and `AGENTS.md`.
   - **Slug Collision Risk:** `course-ai-101` uses `slug = 'yapay-zeka-temelleri'`, which collides with V5 course #5 (`course-beun-ai-101`).
   - **Required Isolation Fix (`D1`):** Keep `dev_seed.sql` strictly for local PGlite/Jest test suites (`NODE_ENV !== 'production'`), rename `course-ai-101` slug in `dev_seed.sql` to `dev-ai-temelleri`, and scrub fake academic names to `NULL` / `'Test İçerik Hesabı'`. Deliver the real 5 courses separately via `content/` -> `supabase/seed/catalog_5_courses.sql` per [`five-courses-contract.md`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/docs/contracts/five-courses-contract.md).

---

## 8. B4/D2 Technical Integration Fixes & Ownership Lock (`0008` + B1–B4 + F3–F5)

Audit of [`b4-integration-report.md`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/docs/contracts/b4-integration-report.md) §6 against current `src/` and `supabase/migrations/0001..0007` locks these 5 required resolutions:

| # | Observed Gap (Verified in Code) | Locked Technical Resolution | Owner(s) |
|---|---|---|---|
| **1** | [`RootProviders.tsx`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/providers/RootProviders.tsx) now mounts `AppServicesProvider`, **but** UI screens (`AuthCallbackScreen`, `LoginScreen`, `RegisterScreen`, `ResetPasswordScreen`, `CalendarScreen`, `DownloadsSyncScreen`, `AchievementsScreen`, `NotificationsScreen`, `EditProfileScreen`, `ProfileScreen`, `StatisticsScreen`, `SettingsScreen`, `StudioScreen`, `src/app/studio/index.tsx`, `catalogUiHelpers.ts`, `learningUiHelpers.ts`) still instantiate standalone `new Supabase*Repository()`, bypassing SQLite `AccountDbManager`, `AccountScopedQuizDraftPort`, and `AccountScopeManager`. | All runtime screens/helpers MUST resolve repositories via `useAppServices()` / `useOptionalAppServices()` (`propRepo ?? appServices.<repo>`). Remove module-level un-scoped singletons in `catalogUiHelpers.ts` and `learningUiHelpers.ts`. `SupabasePersonalRepository` constructor fallbacks must share injected `accountScope`. | `F3`–`F5`, `B4` |
| **2** | `mark_lesson_started(p_lesson_id)` (`0004`) returns `public.lesson_progress` (incrementing `revision >= 1`), **but** `LearningRepository.markLessonStarted` returns `Result<void>`, discarding `revision`. `useVideoCheckpoint` starts at `initialRevision = 0`, causing the first `saveVideoPosition({ revision: 1 })` call to be ignored by `save_video_position_v2` (`IF FOUND AND v_existing.revision >= p_revision`). | **D2 (`0008`):** Add idempotent `mark_lesson_started_v2(p_lesson_id, p_operation_id)` returning `public.lesson_progress` via `operation_idempotency` (preserving `mark_lesson_started(text)` for Web). **B2:** Update `LearningRepository` / `SupabaseLearningRepository.markLessonStarted` (or additive `markLessonStarted` returning `LessonProgress` + `useVideoCheckpoint` `revisionRef` sync with `LessonDetail.progress?.revision` and `markStartedMutation.data?.revision`) so video checkpoints always send `revision > serverRevision`. | `D2`, `B2`, `F4` |
| **3** | `SupabaseCatalogRepository.enroll` (`src/features/courses/data/supabaseCatalogRepository.ts:795`) calls legacy `enroll_in_course(p_course_id)` instead of `enroll_in_course_v2(p_course_id, p_operation_id)` (used by `SupabaseLearningRepository.enroll`), and its in-memory dedup map omits `payloadHash` conflict checking. | Switch `SupabaseCatalogRepository.enroll` to `enroll_in_course_v2` with `sha256('enroll:' + courseId)` conflict detection (or delegate `useEnrollCourse` to `services.learning.enroll`), keeping `enroll_in_course(text)` in SQL solely for legacy `AXON Academy Web`. | `B1` |
| **4** | `SupabaseCalendarRepository`, `SupabaseNotificationRepository`, `SupabaseDownloadRepository`, and `SupabaseStudioRepository` do not accept `AccountScopeManager` in constructor options or check `isStale(epoch, signal)` mid-flight (`createAppServices` cannot pass `accountScope` to them). | Add `readonly accountScope?: AccountScopeManager` (default `defaultAccountScopeManager`) and `epoch`/`AbortSignal` staleness checks after every `await` in all 4 B3/Studio repositories, and wire `accountScope` in `createAppServices` (`appServices.ts`). | `B3`, `B4` |
| **5** | In `0006` (`1101`–`1143`) and `0007` (`591`–`632`), `submit_quiz_verified` / `submit_quiz` invoke `internal_complete_lesson` -> `sync_achievements` **before** `INSERT INTO public.quiz_receipts`, so `quizzes_passed` achievements (`ach-quiz-master`) miss the newly passed receipt in that transaction. | **Never edit `0006` or `0007`.** Author additive [`0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/supabase/migrations/0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql) (`CREATE OR REPLACE FUNCTION public.submit_quiz_verified` & `public.submit_quiz`) to insert `public.quiz_receipts` **before** `internal_complete_lesson` / `sync_missions` / `sync_achievements` within the same atomic transaction, plus PGlite concurrency/achievement regression test. | `D2`, `D4` |
