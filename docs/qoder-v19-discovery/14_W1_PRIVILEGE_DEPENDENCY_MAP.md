# V19.1 W1 — Privilege / Dependency Map (A02, read-only)

- **Mode:** read-only inventory gating A03's additive hardening migration. No source/migration/config/test edit, no hosted write, no install, no git commit, zero hosted queries. Graph used fresh (status = FRESH, head `bb68eb3`), NOT rebuilt.
- **Model binding honesty:** dispatched as **efficient** (per brief). **Runtime-verified: NO** — no session API exposes the effective model identifier to me; the value is taken from the directive only.
- **Tooling:** `graphify surface-query.cjs db <table>` + `grep` + bounded `Read`. Project ref masked as `<ref>`.
- **Taxonomy:** VERIFIED (command in this session) · WORKER-SELF-REPORT (prior agent) · UNVERIFIED (needs hosted/catalog read) · BLOCKED-EXTERNAL.

## §1 Direct-DML inventory (mobile client → table, no RPC)

**50 direct-DML call sites** (1 verb = insert/update/delete/upsert; JS `Map/Set/file.delete()` and the local `CourseRevisionEditor` state `.update` excluded). The Supabase client reaches tables as role `authenticated` over PostgREST — these paths need BOTH the table privilege AND a matching policy.

Student role (own-row scope):
| table | site(s) |
|---|---|
| privacy_requests | authRepository.ts:1012 (account-deletion consent) · privacyRepository.ts:61 |
| course_bookmarks | supabaseBookmarkRepository.ts:156 upsert · :160 delete |
| search_history | searchHistoryRepository.ts:15 insert |
| support_requests | supportRepository.ts:202 insert · :225 update(admin) |
| user_privacy_preferences | privacyRepository.ts:34 upsert |
| profiles | profileRepository.ts:171/280/309 update |
| user_settings | profileRepository.ts:211 update |
| user_legal_acceptances | legalRepository.ts:65 upsert |
| notification_reads | supabaseNotificationRepository.ts:227 upsert |
| lesson_bookmarks | lessonBookmarksRepository.ts:51 upsert · :61 delete |
| lesson_highlights | lessonHighlightsRepository.ts:51 upsert · :64 delete |
| study_plans | studyPlanRepository.ts:31 upsert |
| learning_notes | learningNotesRepository.ts:107/120/141 |
| content_reports | supabaseStudentExtras.ts:423 insert |

Instructor/admin role (all via `SupabaseStudioRepository.withAdmin` → `requireStudioRole` reads profiles.role at :497):
| table | site(s) |
|---|---|
| courses | studio:146,708/709,753,898 |
| course_modules | studio:920 (reorder via loop) |
| lessons | studio:943,985 |
| categories | studio:1056,1075 |
| mini_projects | studio:213,232 |
| learning_paths | studio:284 |
| learning_path_courses | studio:294 del,297 ins |
| course_finals | studio:421,459 |
| final_questions | studio:429 del,436 ins |
| final_answer_options | studio:443 ins |
| announcements | studio:1118,1143 |
| lesson_blocks | studio:1251 ins,1262 del |
| quizzes | studio:1383 ins,1391 upd |
| content_reports | studio:332 upsert (status) |

Anonymous: no direct DML (anon is select-only; contact_messages INSERT grant at 0004:308 is unused by mobile). Push + likes are NOT direct DML: register_push_device/revoke_push_device go via RPC (NotificationRepository.ts:283/308) and course_likes holds SELECT only (20261213150000:61) — the existing safe pattern.

## §2 Grant surface

**Authority source:** explicit `GRANT/REVOKE … TO authenticated/anon` lines (grep over supabase/migrations). Platform `ALTER DEFAULT PRIVILEGES` (Supabase-provisioned) additionally auto-grants ALL on every public table to anon/authenticated/service_role — VERIFIED via memory `c0b4174` (417 default rows in hosted), so courses/lessons/categories/profiles show `grant(0)` from explicit lines yet still carry authenticated DML through defaults. **A repo revoke that lists only explicit grants leaves those default-privilege DML paths intact.**

DML→authenticated grants and backing policy:
| grant (SQL object) | policy backs it? | caller in mobile? |
|---|---|---|
| 0004:296 answer_options S/I/U/D | (RLS via 0004 loop) | **NO caller** → revoke-safe |
| 0004:304 enrollments S/I/D | enrollments_insert_own | yes (studentExtras:89, RPC-adjacent) |
| 0004:305 notifications S/U/D | notify policy | client reads only → DML partial |
| 0004:308/309 contact_messages I/S/D | legacy | **NO caller** → revoke-safe |
| 0015:676-687 course_finals, final_questions, final_answer_options, final_attempts, final_answers, practice_attempts, practice_answers, mini_projects, mini_project_progress, learning_paths, learning_path_courses, content_reports S/I/U/D | p_*_write / p_*_admin_all (is_admin) | studio yes; final_answers/practice_answers/practice_attempts **NO caller** → revoke-safe; final_attempts & mini_project_progress SELECT-only → partial |
| 0021 user_legal_acceptances S/I, user_privacy_preferences S/I/U, privacy_requests S/I, support_requests S/I(+upd) | *_own_insert | yes (student) |
| 0022 lesson_bookmarks S/I/D · 0023 study_plans S/I/U/D · 0024 lesson_highlights S/I/D | *_own | yes |
| 0035:1212 instructor_invitations S/I/U/D | — | **0037:215 already REVOKED I/U/D**; select+RPC only |
| 0037:58 profiles | **0037:58 already REVOKED INSERT/DELETE**; update-with-policy remains |
| service_role | 0004:319 GRANT ALL ON ALL TABLES | server secret — not a client path |

**Revocation-safe without an RPC migration (VERIFIED no mobile caller):** `answer_options`, `contact_messages`, `final_answers`, `practice_answers`, `practice_attempts` = **5 tables (full DML revoke)**. Plus **3 partial** (drop I/U/D, keep SELECT used by client): `final_attempts`, `mini_project_progress`, `notifications`. Already-least-privilege precedents to copy: `instructor_invitations`, `study_sessions` (0025:25 revoke-then-select), `profiles`.

## §3 Studio server-side authorization — M3 DEFINITIVE ANSWER

**Not client-only.** The `ADMIN_ROUTES`/`INSTRUCTOR_ROUTES` gate in `src/app/studio/_layout.tsx` and `requireStudioRole` (studio:474-523) are UX; every studio mutation is independently enforced by a role/ownership RLS predicate (VERIFIED from migration SQL):
- courses: `p_courses_insert ... to authenticated with check (is_admin())` and update/delete `using (is_admin())` (v14f:46-48); plus 0035/0037 `courses_admin_write`/`courses_owner_write`/`courses_assigned_instructor_update`.
- lessons / course_modules / categories: 0004 `*_manager_write` + 0035 `*_admin_write`/`*_owner_write`.
- course_finals / final_questions / final_answer_options: `p_finals_admin_all USING(is_admin())` (0015:119-120) + `p_finals_owner_write USING(is_content_manager(auth.uid()) AND can_edit_course(course_id,auth.uid()))` (0035:565-567).
- mini_projects: `p_projects_write USING(is_admin())` (0015:569-570); learning_paths `p_paths_write` (0015:636); learning_path_courses `p_path_courses_write`/`*_admin_write USING(is_admin_uuid(auth.uid()))` (0015:643, 0035:452).
- content_reports: `p_reports_insert WITH CHECK(profile_id=auth.uid())` (0015:664) — student report path; admin status update gated separately.

So **CLIENT_ONLY count = 0 routes for writes**. M3 residual is reclassified: enforcement is RLS-backed with role predicates; what remains UNVERIFIED is only the *live catalog state* (zero hosted queries here) and `is_admin()`/`can_edit_course()` function bodies (SECURITY DEFINER, hardened by 0060). Carry as "policy-enforced, live-state unproven," not "client-only."

## §4 final_answer_options / 0051 effective posture

- Repo (VERIFIED via surface + grep): created 0015 with admin+owner policies; `0051_final_answer_options_rls.sql:23 REVOKE ALL … FROM PUBLIC, anon`; enables RLS idempotently. 0015 carries a **duplicate grant** (both :127 and :678 → authenticated S/I/U/D).
- Live (WORKER-SELF-REPORT, A04 2026-12-14): hosted `final_answer_options.relrowsecurity = true`; 55/55 RLS — the "live answer-key exposure" P0 is **refuted**; the real item is repo/ledger parity (0051 has no schema_migrations row).
- If 0051 is ordered into the rollout batch, what must stay true: (a) enable is a hosted no-op but add the ledger row so the effect is tracked; (b) `REVOKE … FROM PUBLIC, anon` is safe (anon never needs it); (c) do **NOT** widen 0051 to revoke `authenticated` DML — studio still writes final_answer_options at :443, so that revoke breaks the final-exam editor until RPC-backed. Answer-key confidentiality itself is preserved by `0018:6 revoke select(explanation) on final_questions` + learner reads via api_final_* (excludes is_correct). No change to that framing.

## §5 A03 handoff — ordered additive actions (migration **0062**, continue numeric sequence after 0061)

SAFE now (revoke, caller-evidence above), pure additive REVOKE, no client change:
1. `REVOKE INSERT,UPDATE,DELETE,SELECT ON answer_options FROM authenticated;` (no caller; closes the least-privilege gap the plan flagged).
2. `REVOKE … ON contact_messages FROM authenticated, anon;` (legacy, no caller).
3. `REVOKE INSERT,UPDATE,DELETE ON final_answers, practice_answers, practice_attempts FROM authenticated;` keep SELECT where reads exist (practice_attempts/final_answers have none → full revoke).
4. `REVOKE INSERT,UPDATE,DELETE ON final_attempts, mini_project_progress, notifications FROM authenticated;` **keep SELECT** (client reads at assessment:414/518/533, studentExtras:308/380).
5. Add the 0051 ledger row via the reconciliation mechanism (no DDL re-run) — closes parity without touching live privileges.

BLOCKED until a server-side equivalent exists (would break a named live caller):
- courses/lessons/course_modules/categories, mini_projects, learning_paths, learning_path_courses, course_finals, final_questions, **final_answer_options (:443)**, content_reports(admin status) — these are the 27 studio DML sites. Do NOT revoke their authenticated DML in 0062.
- **Required equivalent contract first:** per-domain `SECURITY DEFINER` RPCs (pattern: existing `api_publish_course_revision`, `register_push_device`) that re-check `is_admin()`/`is_content_manager(uid) AND can_edit_course(...)` internally, then switch `supabaseStudioRepository` to `.rpc(...)`, then a **later** migration revokes the DML grant. Also neutralise the `ALTER DEFAULT PRIVILEGES` auto-grant (defaclrole postgres) for these tables, else an explicit revoke is silently re-granted on next table create.

Student own-row writes (profiles update, bookmarks, highlights, notes, study_plans, legal, privacy, support) stay — each is policy-gated `profile_id/owner = auth.uid()` and is the intended access path; only the *partial-payload upsert* insert-on-missing hazard and the studio multi-call non-transactional partial-write risk (memory a5ce3863) remain as correctness follow-ups, not privilege revokes.

## §6 Two W1 items decided now

- **network_security_config = purely defence-in-depth (P3).** Release build blocks cleartext by platform default for targetSdk≥28 (QA read targetSdk 36, `APK-QA.json`); every mobile endpoint is `https://<ref>.supabase.co` and storage serves https object URLs. No cleartext path reachable in a release build → the added config is a belt-and-suspenders hardening, no functional dependency, safe to keep as low-priority.
- **Backup-exclusion deferral.** expo-sqlite is **not a dependency** (no local persistent DB file exists yet), so there is nothing to exclude. Defer any `android:allowBackup`/`fullBackupContent`/`dataExtractionRules` outbox-DB exclusion to the wave that introduces the SQLite outbox; until then keep the existing auth-storage backup policy only.

## §7 Skill evidence

- Read: `C:\Users\yusuf\.qoder\skills\supabase-postgres-best-practices\references\security-privileges.md` (Least Privilege: grant only minimum; no superuser for app queries) → applied to §2/§5, driving "revoke unused DML, keep select-only, add RPC before revoke."
- Read: `…\security-rls-basics.md` (CRITICAL: DB-enforced RLS, not app-level filtering; `to authenticated using (auth.uid())`) → applied to §3, confirming studio writes are policy-enforced not client-filtered.
- **Not read:** `security-rls-performance.md` (index/PERF angle — out of scope for a privilege map); `security-review` and office skills (irrelevant to this read-only SQL inventory).
- Verifying artifacts: this file + the grep/surface outputs cited per row (all reproducible, read-only).

## Correction to graph
`db <table>` under-reports `loose()`/`looseRows()` string-literal table args → `final_questions`, `final_answer_options`, `course_assignments`, `learning_path_courses`, `mini_project_progress`, `content_reports`, `notification_reads` showed `kullanım 0` but ARE written/read (VERIFIED by grep). Do not treat `kullanım 0` as "unused" for any studio or loose()-routed table.

## §8 Out-of-tree sibling-repo dependency in the DB gates (A02 verified, no-execution)

`grep -rln BEUN_SHARED_MIGRATIONS scripts/` → **8 files**. Every one resolves a web-repo migration
directory *outside this repository* and applies it as the schema baseline. Default is
`path.resolve(root,'../BEUN Academy Web/supabase/migrations')`; that sibling tree is **untracked and
absent from a fresh clone of this repo alone**. Present here (5 files). Classified by *how* each fails
when the sibling is missing — all are **hard boot-blockers** (they cannot assemble a usable schema
without the web baseline), differing only in message quality:

| script | default line | failure mode when sibling absent | kind |
|---|---|---|---|
| `replay-to-real-pg.cjs` | :29 | `fs.readdirSync` :87 **raw ENOENT at load**, no guard | hard / unguarded |
| `test-course-revision-drafts.cjs` | :8 | `readdirSync` :9 **ENOENT at load**; `apply` slices :67/:74 | hard / unguarded |
| `test-invite-delivery-lifecycle.cjs` | :12 | `readdirSync` :13 **ENOENT at load**; `apply` :55 | hard / unguarded |
| `test-invite-delivery-security.cjs` | :15 | `readdirSync` :16 **ENOENT at load**; `apply` :69 | hard / unguarded |
| `test-migration-security-audit.cjs` | :69 | `readdirSync` :100 **ENOENT at load**; `apply` :171/:178 | hard / unguarded |
| `test-role-and-content.cjs` | :8 | `readdirSync` :9 **ENOENT at load**; `apply` :56 | hard / unguarded |
| `test-restore-parity.cjs` | :30 | **guarded** :147 `if(!existsSync) throw 'shared web migrations missing at …'` | hard / clean msg |
| `test-twice-apply.cjs` | :34 | **guarded** :39 `if(!existsSync) fail('shared web baseline dir missing: …')`; `apply` :60/:67 | hard / clean msg |

**6 of 8** throw a bare ENOENT at module load (the `readdirSync` runs before `main()`), so the run
dies with no `PASS/FAIL` line at all — **loud, not a false green**. **2** (restore-parity, twice-apply)
guard with `existsSync` and emit a clear precondition message.

Consequence: **(a) a fresh-clone CI run of this repo alone cannot execute any of these 8 gates** —
they all require the untracked sibling web repo (none are wired into `.github`, so CI never runs them;
they are local-only). **(b) the claim "a repository-derived PostgreSQL rehearsal reproduces hosted
schema" is FALSE for this repo alone** — the rehearsal is a **two-repo** reconstruction; the web chain
supplies `profiles`, `courses`, `categories`, `course_revisions`, etc. that the mobile chain only
*references*, never creates. Note: the **twice-apply harness demanded as V19-84 acceptance evidence is
itself in this list** (`test-twice-apply.cjs`), so its "PASS" is valid only on a machine that happens
to hold both repos side-by-side. **UNVERIFIED:** whether that sibling is version-pinned to this repo
(checked out at a specific commit); it is not, so the web baseline content can drift silently.

## §9 `public.course_revisions` cross-chain parity (V19-81 apply-time-vs-body classification)

`grep` across `supabase/migrations/**`: **no mobile migration CREATEs `course_revisions`** (created
only by web `202611300001_web_core.sql:371`). Dollar-quote parity (top-level apply-time vs deferred
function body) on every mobile reference:

| mobile step | in 29-batch? | reference kind | mobile-only replay sufficient? |
|---|---|---|---|
| `0016_fk_indexes.sql:14` | base (pre-batch) | **DDL** `CREATE INDEX … ON course_revisions` | NO — ENOENT at apply |
| `0038…:232/:234/:336` | yes | function **body** (deferred) | applies, runtime-unsafe |
| `0038…:509` | yes | **DDL** `REVOKE … ON course_revisions` (top-level) | NO — ENOENT at apply |
| `0041…:5` + `:16` | yes | **DDL** `ALTER TABLE` **and** top-level `UPDATE` backfill (2 stmts) | NO — ENOENT at apply |
| `0044…:116/:126/:184` | yes | function **body** only | applies, runtime-unsafe |
| `0045…:22/105/107/192/201/623` | yes | function **body** only | applies, runtime-unsafe |
| `0047…:37/:54` | yes | function **body** (deferred) | applies, runtime-unsafe |
| `0047…:85` `:119/120/142/143` | yes | **DDL**: `REFERENCES course_revisions(id)` FK + `CREATE TRIGGER … ON course_revisions` | NO — ENOENT at apply |
| `0054…:27` | yes | **DDL** `CREATE INDEX … ON course_revisions` | NO — ENOENT at apply |
| `v14f…:119-122` | base | **DDL** `DROP/CREATE POLICY ON course_revisions` | NO (already-hosted baseline) |

**CONFIRMED:** the batch steps that *both* touch the web-owned `course_revisions` *at apply time* are
**0038(:509), 0041(:5 + :16), 0047(:85 + triggers :119/120/142/143), 0054(:27)** — four steps, not the
two the initial read suggested (0041=1, 0054=1; 0038/0047 "body only"). 0044 and 0045 are the only
pure-function-body files. Those four **cannot replay against a mobile-chain-only schema** — they fail
at apply with `relation "public.course_revisions" does not exist`. They are **fine on hosted** because
the web chain already ran there (restore-parity memory confirms a 65-file replay *including* the shared
web baseline reaches PASS). Therefore **the mobile repository alone is not a restore-complete source**;
a mobile-only rehearsal of the held batch would abort at 0038, and even the earlier base step 0016
already depends on the web table. This is the exact case where a repository-derived rehearsal ≠ hosted
equivalent.

*End of 14_W1_PRIVILEGE_DEPENDENCY_MAP.md — A02, 2026-12-14.*
