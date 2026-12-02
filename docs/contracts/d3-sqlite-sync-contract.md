# Beün Academy — D3 SQLite Local-First, Outbox & Sync Contract

**Contract Version:** `v1.0.0`  
**Owner:** `@sqlite-sync` (`D3`)  
**Consumers:** Phase B (`B2`, `B3`), Phase F (`F4`, `F5`), Phase D (`D4`)  
**Source Modules:** [`src/storage/index.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/storage/index.ts), [`src/sync/index.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/src/sync/index.ts)  
**Verification Suite:** [`__tests__/storage/d3-sqlite-sync.test.ts`](file:///c:/Users/yusuf/Desktop/BEUN%20Academy/__tests__/storage/d3-sqlite-sync.test.ts)

---

## 1. Per-Account Isolation & Security Boundaries

1. **Database File Topology (`AccountDbManager`):**
   - Public/guest catalog cache: `beun_public.db`
   - Authenticated user private DB: `beun_user_<sanitizedAccountId>.db`
   - Both drivers (`ExpoSqliteDriver` for React Native `expo-sqlite`, `NodeSqliteDriver` for Node v26 `node:sqlite` tests) enforce `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`.
2. **Logout / Account Switch:**
   - Calling `switchAccount(nextId)` or `logout()` invokes registered cancellation handlers for the outgoing account (`SyncCoordinator.cancel()`), closes the outgoing SQLite handle, and prevents Account A's queued outbox items from ever executing under Account B.
3. **Plain SQLite Notice & Secret Guard:**
   - SQLite files are **plain (unencrypted)** OS-sandboxed databases; never claim they are encrypted.
   - `assertNoForbiddenSecrets` rejects any attempt to persist `is_correct`, `match_key`, `SUPABASE_SERVICE_ROLE_KEY`, `service_role`, `refresh_token`, `oauth_token`, `access_token`, or `password` into SQLite. Auth tokens belong exclusively in `expo-secure-store`.
4. **Disk-Full Boundary (`SQLITE_FULL`):**
   - `mapSqliteError` normalizes `SQLITE_FULL` / `database or disk is full` into `AppError({ code: 'UNKNOWN', causeCode: 'SQLITE_FULL', retryable: false })`.

---

## 2. Versioned Atomic Migrations (`src/storage/sqlite/migrations.ts`)

- Migrations (`v1` -> `v2`, `CURRENT_SCHEMA_VERSION = 2`) execute atomically inside `driver.withTransaction(...)` and record applied versions in `schema_migrations`.
- Upgrades use additive `CREATE TABLE IF NOT EXISTS` and guarded `ALTER TABLE ... ADD COLUMN` checks — **zero destructive resets**.
- `runMigrations` runs `PRAGMA integrity_check` after migrating and throws `storage.integrity_failed` if integrity fails.

---

## 3. Durable Outbox & Sync Coordinator (`src/sync/`)

- **`SqliteOutboxRepository` (`implements SyncOutboxPort`):**
  - Persists `operation_id`, `account_id`, `entity_id`, `kind`, `payload_json`, `payload_hash`, `revision`, `created_at`, `updated_at`, `status` (`PENDING | IN_FLIGHT | RETRYABLE | CONFLICT | TERMINAL | VERIFIED`), `attempt_count`, `next_retry_at`, `last_error_code`, `depends_on_operation_id`.
  - `enqueueInTx` shares the caller's SQLite transaction with domain writes (e.g., `upsertNoteInTx`, `lockQuizSubmissionInTx`) so both commit or roll back atomically.
  - `markVerified` / `markVerifiedInTx` requires **both** `operation_id` and `revision = expectedRevision` — a stale `rev=1` ack never overwrites or deletes a newer local `rev=2` mutation.
- **`SyncCoordinator`:**
  - Single active run per account (`activeRun` coalescing).
  - Recovers stale `IN_FLIGHT` rows back to `RETRYABLE` preserving the exact `operation_id` and `payload_hash`.
  - Applies exponential backoff (`1s..300s`) + jitter (`0..25%`) for transient errors (`NETWORK`, `RATE_LIMIT`, `UNKNOWN`, `PENDING`), marks `CONFLICT` for `CONFLICT`, and halts retries (`TERMINAL`) for `FORBIDDEN`, `VALIDATION`, `NOT_FOUND`.
  - For `quiz_submit`, persists `VerifiedQuizReceipt` and marks outbox `VERIFIED` in **one SQLite transaction**.

---

## 4. Domain Conflict & Eviction Policies (`src/sync/conflictResolvers.ts`, `LocalStore`)

| Domain | Policy |
|---|---|
| **Quiz** | Immutable `quiz_submissions` locked before send; server `VerifiedQuizReceipt` is sole authority; 0 fabricated local XP. |
| **Notes** | Newer local revision never lost; equal-revision divergent edits produce explicit conflict copy (`<id>__conflict_<rev>`); `deleted_at` tombstone preserved; partial server batch never deletes unseen local notes. |
| **Calendar (`StudyPlanEvent`)** | Versioned with IANA `timezone` and `deleted_at` tombstone; `mergeServerStudyPlansPartial` never deletes out-of-range/unseen local plans. |
| **Video Checkpoints** | Higher `revision` wins (`WHERE excluded.revision > video_checkpoints.revision`); backward seeks allowed on newer revision. |
| **Lesson Completion** | Monotonic (`not_started < in_progress < completed`); never regresses locally. |
| **Bookmarks** | Desired-state (`bookmarked` boolean) reconciled by `revision`. |
| **Safe Cache Eviction** | `evictNonDurableCache` evicts only oldest `downloads_metadata` / `catalog_courses`; never touches `outbox`, `quiz_drafts`, `quiz_submissions`, `learning_notes`, `study_plans`, or `verified_receipts`. |

---

## 5. Handoff Notes for `B2`, `B3`, `F4`, `F5`

- **`B2` (Learning & Assessment Repositories):** Use `LocalStore.saveQuizDraft` / `loadQuizDraft` / `clearQuizDraft` for durable drafts, and `db.withTransaction` + `localStore.lockQuizSubmissionInTx` + `outbox.enqueueInTx` before invoking `submit_quiz_verified`.
- **`B3` (Personal & Sync Lifecycle):** Instantiate one `AccountDbManager` at app root; wire auth state changes to `manager.switchAccount(userId)` / `manager.logout()`; drive `SyncCoordinator.syncOnce()` on foreground resume, connectivity restore, and manual retry.
- **`F4` / `F5` (UI Sync Badges & Offline Indicators):** Read `outbox.getStatusSnapshot(accountId)` for honest `pendingCount` (`PENDING + RETRYABLE`), `conflictCount`, and `terminalErrorCount`.
