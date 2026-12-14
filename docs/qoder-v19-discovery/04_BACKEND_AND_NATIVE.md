# BEÜN Academy — V19 Discovery 04: Backend & Native (A02)

- Repo: `C:\Users\yusuf\Desktop\BEUN Academy`, HEAD `bb68eb3` (verified `git rev-parse --short HEAD`).
- Mode: read-only analysis. No source/migration/config/artifact edits, no installs, no builds, no
  test runs, no git mutations, **zero hosted/DB queries**. All SQL evidence is from local
  `supabase/migrations/**`; hosted-state claims are marked UNVERIFIED.
- `src/app/dev/**` excluded from every finding (intentional demo defects).
- Graphify not used: the graph is stale at `8379da3d` (5 commits behind HEAD); discovery was done
  with `rg`/Grep + targeted reads, which is authoritative over a stale index here.
- This file completes the four TODO sections of the prior partial audit. Sections the earlier pass
  had already established (offline persistence, SecureStore adapter, known defects, expo-sqlite
  pinning, client RPC/table counts, release-gate design) are cited, not re-derived.

---

## 1. State-changing mutation inventory (repositories not previously covered)

Legend for **Idempotency**: `none` = no dedupe key at any layer · `local` = client-generated UUID
that only survives within one in-memory session · `natural` = PK/unique-index collision makes a
replay fail or converge · `CAS` = optimistic-concurrency guard sent to the server.

### 1.1 `src/features/studio/data/supabaseStudioRepository.ts`

| file:line | RPC / table | kind | idempotency | return coercion | mapSupabaseError | retryable |
|---|---|---|---|---|---|---|
| :146 | `courses.update` (updateCoursePolicy) | update by PK | natural | `Result<void>` | yes (via `mapStudioError`→`:1442`) | safe to replay |
| :213 | `mini_projects.upsert` (saveProject) | insert-or-replace | **local** (`proj-`+`randomUUID` :212) | `ok({id})` client-side id | yes | replay **duplicates** a project once the id is lost |
| :232 | `mini_projects.upsert({id,published})` | partial upsert | natural | `Result<void>` | yes | replay converges; **partial payload can INSERT** a stub row if id absent |
| :284 | `learning_paths.upsert` (savePath) | insert-or-replace | **local** (`path-`+UUID :283) | `ok({id})` | yes | replay duplicates a path |
| :294 | `learning_path_courses.delete` | bulk delete | none (unconditional by path_id) | — | yes | **destructive on replay**; not in a transaction with :284/:297 |
| :297 | `learning_path_courses.insert` (N-loop) | insert per row | none | — | yes | non-atomic loop: partial link set on failure; duplicate-key on double-replay |
| :332 | `content_reports.upsert({id,status,note})` | partial upsert | natural | `Result<void>` | yes | replay converges; **resurrects a deleted report as a malformed row** |
| :421 | `course_finals.upsert` (saveFinal) | insert-or-replace | **local** (`final-`+UUID :420, else read-back :418) | `ok({finalId,…})` | yes | read-then-write race: two saves mint two finals |
| :429 | `final_questions.delete` | bulk delete | none | — | yes | destructive on replay, outside any transaction |
| :436 / :443 | `final_questions.insert` / `final_answer_options.insert` (nested loops) | insert per row | **local** (`fq-`/`fo-`+UUID) | — | yes | mid-loop failure leaves a final with half its questions/options |
| :459 | `course_finals.upsert({id,published})` | partial upsert | natural | `Result<void>` | yes | replay converges; partial-insert hazard as :232 |
| :645 | `admin_review_course` | update (review transition) | **CAS only if caller passes it** (`p_expected_revision` omitted :649) | `data === false` → NOT_FOUND (:656) | yes (:655) | stale-panel replay re-applies a decision |
| :667 | `instructor_submit_review` | state transition | none (no expected-revision arg at all) | ignored (`void`) | yes (:671) | replay converges only if server guards status |
| :708 | `courses.update` (saveCourseDraft, existing) | update by PK | natural | `mapCourseRow` | yes (:720) | safe |
| :709 | `courses.insert` (saveCourseDraft, new) | insert | **local** (`course-`+UUID :711) | `mapCourseRow` | yes | replay **duplicates a course row** (catalog-visible) |
| :746 | `api_publish_course` | publish transition | none needed (server `FOR UPDATE`, 0038:375) | error-only | yes (:747→:772) | replay converges |
| :753 | `courses.update({published:false})` | update by PK | natural | post-read conflict check :762 | yes | safe |
| :897 | `courses.update` (updateCourse) | update by PK | natural | `mapCourseRow` | yes | safe |
| :920 | `course_modules.insert` (addModule) | insert | **local** (`mod-`+UUID) + read-then-compute `position` :917-920 | `ok({id})` | yes | duplicate module **and** `UNIQUE(course_id,position)` collision (constraint proven by 0042:9-10) |
| :930 | `api_reorder_course_modules` | bulk reposition | transactional + `FOR UPDATE NOWAIT` (0042:30) | — | yes | **done right** |
| :943 | `lessons.insert` (addLesson) | insert | **local** (`lesson-`+UUID) + position read :940 | `ok({id})` | yes | as :920 |
| :956 | `api_reorder_module_lessons` | bulk reposition | transactional (0042) | — | yes | done right |
| :985 | `lessons.update({preview})` | update by PK | natural | `Result<void>` | yes | safe |
| :1118 | `announcements.insert` (createAnnouncement) | insert, no client id | **none** | row read-back; `notFound` if absent | yes | replay **creates a second broadcast announcement** |
| :1143 | `announcements.update({published,publish_at})` | update by PK | natural | `Result<void>` | yes | safe |
| :1233 | `api_restore_course` | **destructive** content overwrite | **none**, and no `PGRST202` handling (unlike siblings :1310, courseRevision:147) | error-only | yes | worst case in this file (see ranking #2) |
| :1251 | `lesson_blocks.insert` (addMaterial) | insert | **local** (`blk-`+UUID) + `nextBlockPosition` read :1457-1463 | echoes the client-built object (:1256), not the row | yes | duplicate block + position race; success is reported from local values |
| :1262 | `lesson_blocks.delete` | delete by id+lesson | natural | `Result<void>` | yes | safe (idempotent delete) |
| :1304 | `api_save_lesson_blocks` | full block-set replace | **CAS** `p_expected_version` :1307 (0040 atomic) | `typeof data !== 'number'` → raw throw :1315 | yes (:1314→:1442) | **done right** |
| :1383 | `quizzes.insert` (saveQuizQuestions) | insert after existence read :1376 | **local** (`quiz-`+UUID) | — | yes | read-then-write race → two quizzes per lesson |
| :1391 | `quizzes.update` | update by PK | natural | — | yes | safe |
| :1400 | `api_save_quiz_questions` | delete+insert in one fn (0038:409-…) | none needed; single transaction, server mints ids | `ok({questionCount})` client count | yes | replay converges (new question ids each time) |

`studioAdminRepository.ts` is a pure interface (no mutations). `courseCoverService.ts:50-55` is a
storage mutation: `upload(... upsert:false)` with a `randomUUID` key (:47) → every retry writes a
new immutable object, so a lost response leaks an **orphan storage object** (never deleted, never
referenced); errors from `storage.upload` are mapped (:55) but the `fetch(input.uri)` failure (:37)
and every size/MIME rejection (:33,:40,:44) throw **raw `Error`**, bypassing `mapSupabaseError`.

### 1.2 `src/features/studio/data/instructorAdminRepository.ts`

| file:line | RPC / table | kind | idempotency | return coercion | mapSupabaseError | retryable |
|---|---|---|---|---|---|---|
| :137 | `admin_promote_instructor` | role update | none; effect-convergent | **`String(data ?? 'unknown')`** :141 | yes :140 | safe |
| :147 | `admin_revoke_instructor` | role update | none; convergent | `String(data ?? 'unknown')` :151 | yes | safe |
| :157 | `admin_set_account_status` | status update | natural (target state) | **`Boolean(data)`** :162 — a `false` row-count is indistinguishable from no-op | yes | safe |
| :174 | `admin_create_instructor_invitation` | insert + audit | **natural**: advisory xact lock (0037:240) + `ux_instructor_invitations_pending_email` (0035:692) | row shape → `denied()` if no id (:184) — an **authorization error code for a shape failure** | yes :182 | replay collides on the unique index (23505); no mail inside the RPC |
| :195 | `admin_update_instructor_profile` | update by id | natural | `Boolean(data)` :202 | yes | safe |
| :208 / :219 | `admin_assign_course_instructor` / `admin_remove_course_instructor` | link/unlink | natural (pair) | `Boolean(data)` :213/:224 | yes | safe |
| :230 | edge fn `admin-invite-instructor` (resend) | mail send | **delivery-state machine**: `invitation_already_delivered` / `invite_delivery_unconfirmed` / `invite_rate_limited` mapped at :235-246 | `ok(undefined)` | fallback :247 | **done right** (the only write path that sets `retryable` explicitly) |
| :255 | `admin_cancel_instructor_invitation` | status update | natural | **`data !== true` → NOT_FOUND** :259 (third distinct coercion style in one file) | yes | safe |

Loose typing confirmed: `LooseRpc`/`LooseClient` at :43-52 bypass `database.types.ts`; the same
three admin RPCs are re-implemented untyped a second time in `adminUsersRepository.ts`
(:114, :125, :133) with identical coercions — two independent clients for one contract.

### 1.3 `src/features/studio/data/courseRevisionRepository.ts`

All writes funnel through one `request()` helper (:133-164): routed errors (:157), explicit
`PGRST202` pending (:147), `40001`/`55P03` → CONFLICT (:151), Zod-parsed response, and every
mutation carries `p_course_id` + `p_revision` + **`p_expected_updated_at`** (:200-202).

| file:line | RPC | kind | idempotency |
|---|---|---|---|
| :167 | `api_get_or_create_course_revision_draft` | get-or-create | natural |
| :181 | `api_save_course_revision_draft` | draft write | **CAS** |
| :187 | `api_submit_course_revision_draft` | transition | **CAS** |
| :191 | `api_review_course_revision` | transition | **CAS** |
| :197 | `api_publish_course_revision` | transition | **CAS** |

This is the reference-quality surface in `studio/data`. Caveat: the CAS token is a timestamp, not a
monotonic revision counter, and it is a `throw`-based API — a caller that forgets `try/catch` leaks
an exception instead of a `Result`.

### 1.4 `src/features/notifications/**`

| file:line | RPC / table | kind | idempotency | return coercion | mapSupabaseError | retryable |
|---|---|---|---|---|---|---|
| :227 (via :183/:204) | `notification_reads.upsert(rows,{onConflict:'profile_id,notification_id', ignoreDuplicates:true})` | bulk insert | **natural only if that unique index exists** — no DDL for `notification_reads` in `supabase/migrations/**` (only an FK index at 0016:30), so it is UNVERIFIED | `Result<void>` | yes :234 | if the index is missing, `ignoreDuplicates:true` silently **duplicates a row per retry** |
| :283 | `register_push_device` | insert | **natural**: `on conflict (installation_id)` (20261213120000:80) + `push_devices_installation_unique` (:26) | void | yes :291 | safe — done right |
| :308 | `revoke_push_device` | delete by installation id | natural | void | yes :311 | safe |
| :196 | `notifications.select().range(0,499)` feeding the write | read | n/a | — | yes | **`markAllNotificationsRead` silently covers only the first 500 rows**; "mark all" then reports success |

Structural note: this repository captures `{epoch, signal}` (:119,:190,:217) but **never attaches
the signal to any request** — unlike every `studio`/`learning` call site. Staleness is only checked
*after* the write (:231), so an account switch during an in-flight upsert has already committed; and
`registerDeviceToken` (:245) issues its write without any account-scope epoch check at all.
`announcementsRepository.ts` has no mutations (read-only :17-21) but exposes `throw` instead of
`Result` (:22).

### 1.5 `src/features/assessment/**` (submit / grade paths)

| file:line | RPC / table | kind | idempotency | return coercion | mapSupabaseError | retryable |
|---|---|---|---|---|---|---|
| supabaseAssessmentRepository.ts:744 | `api_quiz_start` | insert attempt | **natural** `UNIQUE(profile_id, client_attempt_id)` (0015:87) + prior-row reuse (:175) | `typeof started.id !== 'string'` → err | yes (:750) | safe |
| :759 | `api_quiz_submit` | grade + receipt | **natural** (server attempt id; replay returns the stored result) | `buildSharedReceipt` shape-guard → err | yes (:767) | safe; guarded in-process by `inFlightSubmissions` (:723-737, cleared :822) and `verifiedSubmissions` cache (:720,:801) |
| :769 / :809 | `outbox.enqueue('quiz_submit')` | offline retry | operationId = clientAttemptId | — | — | **depends on an injected outbox that has no implementation** in this repo → when `this.outbox` is undefined a NETWORK/UNKNOWN submit is simply lost (answers discarded, not duplicated) |
| supabaseAssessmentExtrasRepository.ts:210 | `api_practice_start` | insert attempt | **natural** `UNIQUE(profile_id, client_attempt_id)` (0015:336, prior-row :374) | missing `attemptId` → err | via `guard`→`mapSharedQuizError` (:198) | safe |
| :232 | `api_practice_submit` | grade | **natural** (`status='completed'` short-circuit 0015:405) | **`status:'completed'` hardcoded :240; `num(obj.score)` defaults to 0** | :198 | replay is idempotent **but returns a different shape** (see ranking #8) |
| :275 | `api_final_start` | insert attempt | **natural** (0015:87/:175) | missing `attemptId` → err | :198 | safe |
| :296 | `api_final_submit` | grade, XP/completion side effects | **natural** (0015:203 completed → `api_final_result`) | `mapFinalResult` defaults everything to 0/'' | :198 | safe |
| :351 | `api_final_receipt_by_client` | read | n/a | falls back to caller-supplied ids (:360-371) | :198 | n/a |
| supabaseFinalPort.ts:33-58 | `startFinal` then `submitFinal` (2-request sequence) | composite | local `clientAttemptId` from caller | **synthesizes the receipt**: `finalVersion: input.finalVersion`, `requestHash: input.requestHash`, `verifiedAt: … ?? new Date().toISOString()` (:47-56) | inherits :198 | no server attestation of version/hash; a replay re-derives `verifiedAt` locally |
| supabaseFinalPort.ts:64 | `readFinalReceipt` | read | n/a | **`requestHash: '0'.repeat(64)`** placeholder receipt | — | returns a receipt-shaped object with a fabricated hash |

### 1.6 `src/features/auth/data/supabaseAuthRepository.ts`

| file:line | RPC / table | kind | idempotency | return coercion | mapSupabaseError | retryable |
|---|---|---|---|---|---|---|
| :57-62 (`accept_instructor_invitation`) | role grant | **none needed**: `FOR UPDATE OF i`, pending+unexpired+email-confirmed+password-set predicate (0037:361-366), already-accepted replay branch returns `EXISTS(...)` (0037:367-373), profile update guarded by `role IN ('user','instructor') AND account_status IN ('active','invited')` (:374-383) | natural + row lock | **`ok(data === true)`** :61 — an unexpected `null`/`void` reads as "not accepted" with **no error** | yes :61 | safe to replay — done right |
| :1011 | `privacy_requests.insert` (deleteAccount) | insert | **none** — DDL (0021:68-77) has only `id uuid pk default gen_random_uuid()` and a non-unique `(user_id, created_at desc)` index; no `(user_id,request_type,status)` constraint | `Result<void>` | yes :1022 | **replay inserts a duplicate deletion/export request**; only guard is the confirmation-phrase check (:953) and an interactive re-auth (:994) that a background transition cannot re-satisfy |

### 1.7 RANKED — missing keys that could actually double-execute under retry / background transition

Ranked by reachable blast radius × absence of any dedupe layer × whether a replay is *additive*
(junk rows) or *destructive* (lost user/admin data).

1. **`announcements.insert` — supabaseStudioRepository.ts:1118.** No key of any kind, no unique
   index, no in-flight guard, and `publish_at: new Date()` makes every attempt a distinct row. A
   double-tap or a retry after a dropped response broadcasts **two identical system-wide
   announcements**, which then fan out into every student's notification list; cleanup is a manual
   delete. Only write in this file whose blast radius is every user.
2. **`api_restore_course` — supabaseStudioRepository.ts:1233.** Destructive overwrite of live
   course content with **no idempotency key, no expected-revision/CAS argument, and no `PGRST202`
   handling** (both sibling RPC call sites have one). Compounding defect: `api_restore_course` has
   **no definition in any file under `supabase/migrations/**`** (grep `restore_course` → 0 hits;
   0044 introduces `api_publish_course_revision` but no restore counterpart), so its hosted
   behavior is unproven from this repo — a replayed or interleaved restore cannot be shown to be
   conflict-rejected. Highest-severity entry: irreversible content loss on a *retry of a successful
   restore* while an instructor edits concurrently.
3. **`saveFinal` :421→:429→:436→:443 and `savePath` :284→:294→:297.** Multi-request
   read-modify-write chains across 3-4 tables with no transaction boundary. The retry is **not a
   replay**: the unconditional `delete` (:429/:294) destroys whatever the first attempt committed,
   then a mid-loop failure (or a background transition killing the JS thread) leaves a final with
   missing questions, or a path with missing courses — a state the admin cannot see because success
   is only reported at the end. Double-execution hazard is silent data loss, not duplication.
4. **Client-UUID identity writes: `courses.insert` :709, `addModule` :920, `addLesson` :943,
   `addMaterial` :1251, `saveProject` :213, `savePath` :283, `saveFinal` :420, `quizzes.insert`
   :1383.** The id is generated in the JS frame, so it dedupes only within one screen session; if
   the response is lost to a background transition the next save mints a **new** id → duplicate
   catalog entities that are user-visible. `addModule`/`addLesson`/`addMaterial` additionally do a
   `max(position)+1` read immediately before the insert, which races against
   `UNIQUE(parent_id, position)` (that constraint's existence is proven by the workaround documented
   at 0042:8-10) — concurrent writers collide instead of duplicating, and the error is surfaced as a
   generic failure.
5. **`privacy_requests.insert` — supabaseAuthRepository.ts:1011.** No key, no unique index, and the
   re-auth step means a resumed flow may reach the insert again. Duplicate *deletion* requests are a
   GDPR-queue integrity problem (an operator may act twice) even though the client cannot execute the
   deletion itself.
6. **`admin_review_course` — :645 with `expectedRevision` omitted (:649).** The CAS exists but is
   optional at the call site, so a stale admin panel (or a replayed tap) can re-apply approve/reject
   over a course the author changed in the meantime. `instructor_submit_review` :667 has no such
   parameter at all.
7. **Partial-payload upserts: `mini_projects` :232, `content_reports` :332, `course_finals` :459
   (and `learning_paths` :284).** Postgres `upsert` = insert-on-missing. Sending only
   `{id,status}`/`{id,published}` means a mistyped or already-deleted id **creates** a row with
   default/absent content rather than failing. Whether it succeeds depends on NOT NULL/column
   defaults, which I could not check without hosted access → hazard CONFIRMED in code, effect
   UNVERIFIED.
8. **`api_practice_submit` replay-shape defect — extras:232 + 0015:405.** Server-side idempotency is
   correct, but the completed-replay object omits `score`/`maxScore`/`percent`/`review`, and the
   client hardcodes `status:'completed'` (:240) with `num()` defaults (:107-109) → a retry after a
   lost response renders a **fabricated 0% result screen**. Damage is display-level and no key is
   missing, so it ranks below the write-integrity items — but it is the most likely to be hit by a
   real user on flaky mobile networking.
9. **`notification_reads.upsert` — :227.** Safe *if* the `(profile_id, notification_id)` unique
   index exists; that index is not in any local migration, so under a retry `ignoreDuplicates:true`
   would duplicate read rows without erroring. Needs one hosted `pg_indexes` query to resolve.
10. **`uploadCourseCover` — courseCoverService.ts:50.** Not a double-*execution* risk (`upsert:false`
    + UUID key means the second upload cannot overwrite), but every retry leaks an unreferenced,
    permanent storage object (`cacheControl: '31536000'`), i.e. unbounded orphan growth from an
    unstable connection.

Confirmed **done right** in this pass (no action): `api_save_lesson_blocks` (`p_expected_version`),
`api_reorder_course_modules`/`api_reorder_module_lessons` (single transaction, `FOR UPDATE NOWAIT`,
all-or-nothing), `api_save_quiz_questions` (delete+insert inside one function,
`QUIZ_HAS_ATTEMPTS`/`course_content_frozen` guards), the whole `courseRevisionRepository` CAS
surface, `accept_instructor_invitation`, `admin_create_instructor_invitation` (advisory lock +
pending-email unique index), the invitation-resend delivery-state machine, `register_push_device`
(`ON CONFLICT installation_id`), and the `api_quiz_*` / `api_final_*` / `api_practice_start`
attempt family (`UNIQUE(profile_id, client_attempt_id)` + completed-replay short circuits).
This matches the previously established `record_study_session` / `api_submit_support_request` cases.

---

## 2. Android toolchain presence probe (read-only; no builds run)

**The brief's premise is stale.** `ANDROID_HOME` is already set and the SDK is complete — the
toolchain is not the blocker for either script.

| Component | Present | Path / version evidence |
|---|---|---|
| `ANDROID_HOME` | yes | `C:\Users\yusuf\AppData\Local\Android\Sdk` |
| `ANDROID_SDK_ROOT` | yes | same value |
| platform-tools | yes | `…\Sdk\platform-tools\adb.exe` → `adb 1.0.41`, `Version 37.0.3-16887417` (**not on PATH**; the PATH hit is scrcpy's) |
| build-tools | yes, 2 revisions | `…\Sdk\build-tools\{36.0.0, 37.0.0}`, each with `aapt.exe`, `aapt2.exe`, `apksigner.bat`, `zipalign.exe`, `d8.bat`, `dexdump.exe`, `lib/`, `lib64/` |
| NDK | yes | `…\Sdk\ndk\27.1.12297006` |
| platforms | yes | `…\Sdk\platforms\{android-36, android-37.0}` |
| cmdline-tools / licenses / cmake | yes | `…\Sdk\cmdline-tools\latest`, `…\Sdk\licenses`, `cmake\{3.22.1, 3.31.6}` |
| JDK | yes, two | `JAVA_HOME=C:\Users\yusuf\AppData\Local\AXON-Tools\jdk-17` (has `bin/keytool.exe`); PATH `java`/`javac` resolve to `C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot\bin` (also has `keytool.exe`) |
| Gradle | wrapper only | no `gradle` on PATH; `android/gradlew` + `gradlew.bat` present, `distributionUrl=…gradle-9.4.1-bin.zip`, and **`~/.gradle/wrapper/dists/gradle-9.4.1-bin` is already cached** → offline-capable |
| `C:\Program Files\Android` | no | directory does not exist (no second SDK) |
| `artifacts/tools/**` | no SDK | only `postgresql-17.12-portable` (no aapt2/apksigner copies) |
| `node_modules` native dirs | no sqlite | `expo-sqlite` **NOT INSTALLED**; no `@react-native-tvos`; `node_modules/expo`, `@react-native`, `@react-native-masked-view` present; local modules `modules/{beun-apk-inspector,beun-liquid-glass,beun-widgets}` |
| Python (needed by verify-apk) | yes | `python` → 3.12.10 (`apk_native_compat.py` is invoked at verify-apk.cjs:68) |
| PowerShell (needed by verify-apk) | yes | `powershell.exe` (5.1) on PATH; **`pwsh` is not**; `build-internal-qa.ps1` has no `#Requires`/`pwsh` guard, so 5.1 can host it |
| debug keystore | yes | `android/app/debug.keystore` (verify-apk.cjs:83 reads it) |

Gate-by-gate readiness (by inspection, **not executed**):

- `scripts/release/verify-apk.cjs` — every hard requirement resolves today: `SDK` (:16), latest
  build-tools `37.0.0` with all three binaries (:20-22 — confirmed present), the default APK path
  `android/app/build/outputs/apk/internal/app-internal.apk` (exists, 100,732,883 B), `python` (:68),
  `powershell` (:110), `keytool` via `JAVA_HOME` (:85). `BEUN_ABI_CONTRACT`/`BEUN_EXPECTED_ABIS`
  are optional (:52-54) and, when unset, the contract file is simply not consulted — worth setting
  explicitly, since the ABI contract is the declared single source of truth.
  **NOT_RUN** — and it must not be run in an analysis task: it *writes*, copying the APK to
  `artifacts/release/BEUN-Academy.apk` and rewriting `SHA256SUMS.txt` plus
  `artifacts/verification/{verification.json,report.md}` (:140-143, :168, :170).
- `scripts/android/build-internal-qa.ps1` — toolchain-satisfied (SDK, cached Gradle, JDK);
  `packaging == "universal"` matches `scripts/android/native-abi-contract.json` (no throw).
  **NOT_RUN** because it executes `expo prebuild` + a full Gradle build, which this task forbids.
- Cross-check that the tools actually work on the real artifact: `aapt2 37.0.0 dump badging`
  and `dump xmltree` both exited 0 on `artifacts/release/BEUN-Academy.apk`, and the parsed
  `native-code:` line yields all four ABIs (`aapt2 dump badging | grep native-code` → `native-code:
  'arm64-v8a' 'armeabi-v7a' 'x86' 'x86_64'`), consistent with `parseNativeAbis`
  (`scripts/release/apk-badging.cjs:2`) and with an independent zip listing
  (26 entries each under `lib/arm64-v8a|armeabi-v7a|x86|x86_64/`). So the r37 badging format change
  does **not** break the verifier's ABI parsing.

**Single minimum addition to make both scripts runnable: none.** No install is required; both were
already runnable on this machine before this task. The only remaining prerequisites are
*authorization*, not tooling: (a) verify-apk mutates `artifacts/**`, (b) build-internal-qa performs
a native build, and (c) a production-signed output additionally needs the four
`BEUN_RELEASE_STORE_*`/`BEUN_RELEASE_KEY_*` environment values, whose absence the
`plugins/with-release-signing.js` guard fails closed on.

---

## 3. Distribution risk triage

### 3(a) Can `artifacts/release/update-manifest.json` reach a shipped client today? → **P3**

The manifest is `versionName 0.1.2`, `versionCode 8`, `packageName dev.beun.academy.qa`,
`channel internal-test`, `apkFileName "BEUN-Academy.apk"`, `sha256 42ea63a9…`,
`sizeBytes 39090412`, `supportedAbis ["arm64-v8a"]`, `publishedAt 2026-12-08T11:31Z`. It is blocked
by five independent, individually fatal conditions:

1. **It describes a different binary than its own directory contains.** The APK beside it is
   100,732,883 B / sha256 `a0998f96b2944230059a19f6e1b8eb4a928a7b7918c3c5b8bf63e0049de965b1`
   (`sha256sum`, matching `SHA256SUMS.txt` in the same folder). The manifest's `42ea63a9…`/39,090,412
   are a Dec-8 artifact. `githubReleaseRepository.ts:79-81` compares declared size and would fail
   even if the stale manifest were published next to the new APK.
2. **Version gate is inverted.** The installed build in that same directory reports
   `versionCode='9'` (`aapt2 dump badging`, package `dev.beun.academy.qa`, `targetSdkVersion:'36'`,
   label `BEUN Academy`), and `app.config.ts:119` sets `versionCode: 9`.
   `evaluateUpdateGate` (releaseManifest.ts:51) requires `manifest.versionCode > current` → `8 > 9`
   is false → never an update.
3. **Channel/package identity is filtered out.** `UpdateProvider.tsx:150` only treats a release as
   compatible when `manifest.packageName === applicationId && manifest.channel === 'stable'`.
   `internal-test` is parseable but never offerable, to any installation.
4. **The manifest would not even parse.** `ReleaseManifestSchema` is `.strict()` with
   `apkFileName: z.string().regex(/^BEUN-Academy-v\d+\.\d+\.\d+\.apk$/)` (releaseManifest.ts:12);
   `"BEUN-Academy.apk"` fails it → `parseReleaseManifest` throws →
   client reports the non-retryable *"Güncelleme manifesti geçersiz."*
5. **The in-app check is channel-gated off for shipped stores.** `fetchLatestStableRelease` returns
   a hard error unless `isInAppApkUpdateSupported()` (githubReleaseRepository.ts:34), which is true
   only for `development`/`github` channels (distributionCore.ts:35-37), and
   `resolveDistributionChannel` refuses to default in production (:22). A `play` build never asks.

Trace of the read path: `UPDATE_REPOSITORY = {yusufaliaskin, BEUNACADEMY}` →
`https://api.github.com/…/releases/latest` (:5) → the **latest non-draft, non-prerelease** release
(:56) → asset `update-manifest.json` plus an APK asset matching `^BEUN-Academy-v\d+\.\d+\.\d+\.apk$`
(:59) → both URLs must be `https://github.com/.../releases/download/...` (:63, :68-75). The local
file is never read by the app; only a published GitHub release asset can reach a client.

Verdict: **P3** as a distribution risk — the file on disk is unreachable by construction, and it is
also stale relative to its own sibling APK, so there is no user-facing exposure. No local git tags
exist (`git tag -l` → empty) and I made no network calls, so *what is actually published* is
UNVERIFIED/NOT_RUN; that does not change the verdict, because conditions 3 and 4 hold for any
publication of this file.

**Two separate release-pipeline defects surfaced by the same trace (not P3):**

- **P1 (pipeline cannot produce a publishable stable manifest).** `.github/workflows/release.yml:60`
  builds with `-PreactNativeArchitectures=arm64-v8a` (single ABI), while
  `generate-update-manifest.mjs:84-93` loads `scripts/android/native-abi-contract.json` by default
  and `update-manifest-build.cjs:98-104` **throws** on ABI deviation when
  `resolvedChannel === 'stable'` — and the channel is derived from the package name
  (`update-manifest-build.cjs:77`), so a `dev.beun.academy` build resolves to `stable`. The manifest
  step of the release job therefore aborts before anything is uploaded.
- **P2 (published assets are misnamed for the client).** release.yml:74/76 upload the hardcoded path
  `artifacts/release/BEUN-Academy.apk`, but the generator writes the versioned name
  (`generate-update-manifest.mjs:141-143`, `copyFileSync(apkPath, outDir/manifest.apkFileName)`) and
  its SHA256SUMS entry uses that versioned name (:145). The unversioned name in that directory is
  the *verifier's* copy (`verify-apk.cjs:140-142`), which is exactly the mismatch observed on disk.
  Consequence: `gh release create` either fails on a missing file or publishes an APK whose name the
  client's asset regex (:59) rejects → permanent non-retryable *"Sürüm dosyaları eksik (manifest
  veya APK)."* The first real update could not be delivered even after the P1 ABI fix.

### 3(b) Is the missing `network_security_config` exploitable? → **P3**

Not exploitable on the current endpoint set; the defense-in-depth gap is real but has no reachable
cleartext target.

- **No config exists anywhere**: `find` for `network_security_config*` outside `node_modules` → 0;
  `Grep` for `networkSecurityConfig|usesCleartextTraffic|cleartext` across tracked files → only
  `docs/SECURITY.md:8` (an assertion), plus two generated trees.
- **The shipped manifest is clean**: `aapt2 dump xmltree --file AndroidManifest.xml` on
  `artifacts/release/BEUN-Academy.apk` (exit 0, 388 lines) contains **no** `usesCleartextTraffic`
  and **no** `networkSecurityConfig` attribute (case-insensitive grep count `0`); with
  `targetSdkVersion:'36'` the platform default denies cleartext (API 28+).
- Cleartext is enabled **only** in generated debug source sets:
  `android/app/src/debug/AndroidManifest.xml:6` and `…/debugOptimized/AndroidManifest.xml:6` set
  `usesCleartextTraffic="true"` — and `android/` is gitignored (`.gitignore:16 /android`), generated
  by prebuild, so it is not configuration truth and cannot reach a release artifact.
- **No configured endpoint is http**: `Grep 'http://'` over `src/**` → *no matches*; `.env.example:5`
  is `https://<ref>.supabase.co`; the update path is
  `https://api.github.com/...` with a `https:`+`github.com` require
  (`githubReleaseRepository.ts:5`, `releaseManifest.ts:68-75`). The only `http://` literals in the
  tree are Android XML *namespace URIs* (`plugins/with-internal-qa.js:28-29`,
  `plugins/with-native-product.js:14`) and prebuilt `modules/**/android/build/**` intermediates —
  not network targets.
- **Runtime scheme enforcement exists**: `isSecureSupabaseUrl` (src/config/env.ts:90-107) rejects
  credentials/query/hash, allows `https:` outright, and permits `http:` **only** when
  `appEnv === 'development'` **and** the host is in `LOOPBACK_HOSTNAMES`; the schema superRefine
  (:149-158) turns a violation into an `EXPO_PUBLIC_SUPABASE_URL` issue, and
  `usableSupabaseKeyKind` (:115-119) additionally refuses anon keys off-loopback.
  The build-time check in `app.config.ts:77-87` is weaker (valid URL, no credentials/params, but
  **no scheme rule**) — so a `http://` URL survives config evaluation and is only neutralized at
  runtime. Worth one additive line in `app.config.ts`, but it is a hardening nit, not a live hole.

Verdict: **P3**. Add `network_security_config` (with `cleartextTrafficPermitted="false"` plus
`base-config`) via an Expo config plugin and/or set `usesCleartextTraffic={false}` for release, as
defense-in-depth against a future operator-supplied http origin, a debug-build leak, or a
user-supplied self-hosted URL — not as an urgent fix. Do not spend a V19 slot on it ahead of the
P1/P2 release-pipeline breaks in 3(a).

---

## 4. Confidence register

### CONFIRMED (read from files, or from a read-only native tool run, at HEAD `bb68eb3`)

- The whole of §1: every file:line in the tables was opened and read, including the coercion sites
  (`String(data ?? 'unknown')` instructorAdmin:141,151 / `Boolean(data)` :162,202,213,224 /
  `data !== true` :259 / `data === false` studio:656 / `ok(data === true)` auth:61), the
  mapSupabaseError routing (`mapStudioError` falls through at studio:1442), the absence of
  `abortSignal` on notification writes, and the loop-structure/non-atomicity of `saveFinal`/`savePath`.
- Server-side idempotency claims quoted from `supabase/migrations/**`: 0037:240 advisory lock and
  :361-383 accept-predicate, 0035:692 pending-email unique index, 0015:87/:336
  `UNIQUE(profile_id, client_attempt_id)` and :203/:405 completed-replay branches,
  20261213120000:26/:80 `push_devices` uniqueness + `ON CONFLICT`, 0021:68-77 `privacy_requests`
  DDL with no dedupe constraint, 0040 atomic lesson blocks, 0042:8-10 the `UNIQUE(parent_id,
  position)` rationale, 0038:367-383 `api_publish_course`.
- `api_restore_course` is **absent from every local migration** (grep `restore_course` → 0 hits).
- §2 table rows: env values, SDK component listing, both build-tools contents, `adb 37.0.3`,
  `JAVA_HOME` + Adoptium `keytool.exe` presence, cached `gradle-9.4.1-bin`, `expo-sqlite` absent,
  Python 3.12.10, `pwsh` absent / `powershell` present, `C:\Program Files\Android` absent,
  `artifacts/tools` holds only the PostgreSQL portable.
- APK facts from `aapt2` (exit 0): package `dev.beun.academy.qa`, `versionCode='9'`,
  `versionName='0.1.2'`, `targetSdkVersion:'36'`, `native-code:` four ABIs, and no
  cleartext/networkSecurityConfig attribute; independently, the zip carries 26 libs per ABI.
  `sha256sum`/`stat` on `artifacts/release/BEUN-Academy.apk` → `a0998f96…`, 100,732,883 B.
- §3(a) read-path and gate logic; §3(b) "no `http://` in `src/`", the env.ts loopback-only rule, and
  the app.config.ts scheme-validation gap.
- Duplication hazard (new, §2-adjacent): the push-device registry is defined **twice** —
  `supabase/migrations/v16_push_devices.sql` and `supabase/migrations/20261213120000_v16_push_device_registry.sql`
  both create `push_devices`/`register_push_device`/`revoke_push_device`. The unprefixed filename is
  outside the Supabase CLI timestamp convention, so replay ordering vs the timestamped file is not
  provable from the repo; one of the two should be retired by an additive follow-up (not applied here).

### UNVERIFIED (would need hosted/DB or network access, which this task forbids)

- Whether `notification_reads` has the `(profile_id, notification_id)` unique index that
  `supabaseNotificationRepository.ts:227` relies on (no DDL in `supabase/migrations/**`).
- Whether hosted defines `api_restore_course` (client calls it at studio:1233) and whether it
  rejects stale/concurrent restores.
- Column nullability/defaults that decide whether the partial-payload upserts (§1.7 #7) can
  physically insert a stub row.
- Whether `course_modules`/`lessons`/`lesson_blocks` actually carry `UNIQUE(parent_id, position)` in
  the hosted schema (only inferred from the 0042 comment).
- What is currently published on GitHub (`releases/latest`): existence, tag, draft/prerelease state,
  and asset names. Local `git tag -l` is empty and no remote call was made.
- The real signing certificate of the installed QA build vs `fac61745…` in the stale manifest.
- Whether the update flow is reachable on any device today (needs a `github`-channel build plus a
  published stable release).

### NOT_RUN

- `node scripts/release/verify-apk.cjs` — prerequisites verified by inspection only; not executed
  because it writes `artifacts/release/{BEUN-Academy.apk,SHA256SUMS.txt}` and
  `artifacts/verification/*` (verify-apk.cjs:140-143, :168, :170). **Exit code: never obtained.**
- `scripts/android/build-internal-qa.ps1`, `npx expo prebuild`, any Gradle/`assembleRelease` task —
  build operations forbidden by this brief. **NOT_RUN.**
- `scripts/android/verify-internal-qa.ps1`, `scripts/release/apk_native_compat.py`,
  `validate-update-manifest.mts`, all Jest/Playwright suites, `npm run typecheck`/`lint` — **NOT_RUN.**
- Any Supabase/hosted query (`execute_sql`, `list_tables`, MCP) — **NOT_RUN**, zero calls, per brief.
- Any network fetch to GitHub/the hosted project — **NOT_RUN**.
- `graphify` (any mode) — **NOT_RUN**; index is 5 commits stale, so `rg` + direct reads were used.
- `apksigner verify --print-certs` on the APK — **NOT_RUN** (would be read-only; skipped to keep this
  pass to inspection + aapt2 metadata only, so the cert comparison stays UNVERIFIED).

### SKILL EVIDENCE

- Opened and applied: `superpowers/6.3.0/skills/verification-before-completion/SKILL.md`
  (`C:\Users\yusuf\.qoder\plugins\cache\qoder-marketplace\superpowers\6.3.0\skills\…`) — governed
  §4's CONFIRMED/UNVERIFIED/NOT_RUN discipline and the refusal to claim any gate passes without an
  observed exit code.
- Opened, judged **not applicable**, and therefore not followed: `~/.qoder/skills/mobile-toolchain/SKILL.md`
  (289 lines) — it is greenfield stack-selection guidance (Expo vs bare RN vs Tauri); it prescribes
  no audit or read-only probe procedure for an existing Expo+Supabase repo, so applying it would
  have added no evidence here.
- **Not loaded** (deliberately, as out of scope for a read-only analysis): `react-native-best-practices`,
  `mobile-app-debugging`, `mobile-verify`, `eas-*`, `supabase`/`supabase-postgres-best-practices`
  (no schema work performed), `security-review`, `code-review`, `android-cli`, `qgraphflow:q-flow`,
  `superpowers:brainstorming` / `systematic-debugging` (no feature work, no defect being fixed), and
  `superpowers:using-superpowers`' platform-adaptation references beyond its delegated-subagent note.
  No skill was applied that I did not read.

### Model identity

My runtime does **not** expose a model identifier to me, and no tool in this session reports it:
there is no `model` field in my environment (`env | grep -i model` returned only
`QODER_MCP_CLIENT_CAPABILITIES` and the CPU `PROCESSOR_IDENTIFIER`), and the Agent/Bash tool surfaces
give me no self-metadata. So: **`efficient` is known only from this brief, not verified from inside
the session — I cannot confirm or deny it.** I am not inventing a name for it.
