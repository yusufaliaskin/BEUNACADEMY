# BEÜN Academy V19 — 05 · Database & Migrations (A03)

> **[SUPERSESSION BANNER — added 2026-12-14 @W1.7 (A03). Everything below is preserved verbatim as dated discovery; treat these specific spots as history, not instructions:]**
> - `:3` HEAD `bb68eb3` and the `:6` live-state reads are per-HEAD snapshots; current tree is `9d1f193`-era with 75 migration files (0001–**0062**).
> - `:63` the "27 checksum entries / `f7354f24…`" bundle and `:64` "**DEFECT RE-CONFIRMED IN SOURCE at `scripts/db/gen-rollout-manifest.cjs:172`**" are **no longer true**: the pending classifier was generalised to `/^00(?:3[7-9]|[4-9]\d)_/` (`gen-rollout-manifest.cjs:125`) and the live frozen bundle is **29 sources, `bundle_sha256 = da34ab5057cce550d67ea23205c3bdf4ea14828cde2bd28e1889e630a93970ed`** (moved from `d5c9cb4b…c34a` at `3a8c32b` — the V19-84 guard commit changed twelve staged migration bytes by design; proven re-run-safe by `node scripts/db/test-twice-apply.cjs`) (producing command + caveats: `docs/qoder-v19-discovery/11_MASTER_HANDOFF.md` §4-W1 annotation and `22_W1_6_REPAIR.md`; re-proved 2026-12-14 at `9d1f193`).
> - Anywhere this doc cites the old regex `00(?:3[7-9]|[45][0-9]|60)`, `28 == 28 == 28`, "17 checks", or a 28-step batch: superseded → 29 steps, 29==29==29, audit now **21 checks** (+13-check contract suite), safe scratch-report default since `b8ec633`.
> - The "`final_answer_options` authenticated DML revoke as a numeric migration" instruction: **DO-NOT-EXECUTE** — W1 decided audit allowlist enforcement (0062 rule, `test-migration-security-audit.cjs:150/:637`); 0051 stays as-is; V19-01 is parity/hardening, not a confirmed live exposure.

- Written: 2026-12-14 · HEAD `bb68eb3` · A03 (database/Supabase/toolchain), dispatched on the free `efficient` model per explicit user decision.
- Mode: **ANALYSIS ONLY.** Zero hosted queries issued by A03 in this pass. Zero source/migration/script/test files modified. No installs, builds, test runs or git mutations.
- Live-state inputs (cited as **A04 evidence**, measured read-only 2026-12-14, plus the frozen local catalog captures below):
  - A04: RLS enabled on 55/55 public tables incl. `final_answer_options`; `answer_options` has no `authenticated` table grant; `quiz_answers` self-scoped; `final_answers`/`practice_answers` RLS-enabled; `final_answer_options` still grants `authenticated` SELECT/INSERT/UPDATE/DELETE with only content-manager-gated + per-command admin policies; `push_devices` absent; ledger = ~30 rows, newest `20261206132044`, no staged versions.
  - Local captures (read-only snapshots, not fresh probes): `artifacts/verification/hosted-migration-manifest/hosted-2026-12-12/` (tables/routines/policies/triggers/effective-grants/buckets/ledger), `hosted-2026-12-13/` (definer-auth, caller-map, policies-quals), `artifacts/backup-20261213/hosted-guard-state.json` (12-13 20:58, per-object hosted applicability), `hosted-routine-signatures.json` (12-13), `hosted-schema-fingerprint.json` (158 indexes as digest only), `hosted-grants-authenticated-20261214.json` (**A04 evidence**).
- Graphify: not used (stale at `8379da3d`; no read-mode query was needed to complete this pass).

---

## 1. PENDING-BATCH RECONCILIATION — the 28 steps vs live state

### 1.1 Why the manifest's "pending" labels mislead

`supabase/ROLLOUT_MANIFEST.md` asserts "NOTHING applied" and lists 28 pending steps, but the ledger (30 rows, newest `20261206132044`) coexists with **out-of-band historical applies** (0021–0024 via `db query --remote`, the 0035 case, and — proven by A04 — the 0051 RLS enable). "Pending" therefore means *"no ledger row"*, never *"effect absent"*. Every one of the 28 steps needs a ledger row regardless; the question this table answers is which steps would also **change live state**.

Classifications: **ABSENT** = effect genuinely missing, must execute · **PRESENT→LEDGER-ONLY** = effect live, only the row is missing · **ABSENT-ADDITIVE** = partially present, named remainder is new · **UNKNOWN** = local evidence cannot settle it.

### 1.2 Step-by-step table

| # | migration (staged version) | declared mode | inferred live effect | classification | evidence | must verify before apply |
|---|---|---|---|---|---|---|
| 1 | 0037 role/invitation integrity (090001) | DIRECT_SQL+LEDGER_INSERT | **Nothing present.** 7 functions (admin_*_invitation, finish_, accept_, guard_profile_role, guard_active_account_write), trg_profiles_guard_role, ux_…pending_auth_user, 5 new instructor_invitations columns, courses_assigned_instructor_update, active_account_profile_update all absent; the legacy trg_profiles_role_guard IS present → the batch's one hosted-visible destructive step (guard swap, tightening-only per guard-state verdict); profiles + instructor_invitations still carry authenticated INSERT/UPDATE/DELETE (0037 revokes them); course_assignments has NO authenticated SELECT (0037 grants it) | **ABSENT** | 12-13 routine-signature list (all 0037 fns absent); `hosted-guard-state.json` (both triggers, fn presence); A04 12-14 grant snapshot (profiles/instructor_invitations INSERT+UPDATE+DELETE=true, course_assignments SELECT=false) | **P1**: `select column_name from information_schema.columns where table_schema='public' and table_name='instructor_invitations' and column_name in ('auth_user_id','delivery_id','delivery_requested_at','last_sent_at','delivery_attempts');` — bare `ADD COLUMN` (0037:204-211) aborts the tx if any is present |
| 2 | 0038 course review revisions (090002) | DIRECT_SQL+LEDGER_INSERT | guard_course_history, guard_curriculum_edit, capture_course_review_snapshot, validate_course_review_publication, trg_course_history, trg_curriculum_edit ×10 curriculum tables all absent. 0035-era 3-arg `admin_review_course` exists → 0038 adds a **4-arg overload**, not a clash. Top-level `UPDATE courses SET review_status='published' WHERE published AND review_status<>'published'` is a **real data write** on hosted | **ABSENT** | 12-12 routines + triggers captures; 12-13 sigs (`admin_review_course#p_course_id text, p_decision text, p_note text…` only); 0038 source :4-16 | **P2**: `select 1 from information_schema.columns where table_schema='public' and table_name='courses' and column_name='review_revision';` — bare ADD COLUMN (0038:4-5) aborts if present |
| 3 | 0039 course media integrity (090003) | DIRECT_SQL+LEDGER_INSERT | All 5 functions + both triggers absent. The 4 hosted `course_media_*` policies (read/write/update/delete) ARE present (out-of-band lineage) → drop+recreate of read/write/delete, **retirement of course_media_update** is a live-visible tightening; lesson_video_versions drop is to_regclass-guarded no-op (table absent hosted) | **ABSENT** (with live-visible policy retirement) | `hosted-guard-state.json` (4 policies present, lesson_video_versions absent); 12-12 policies capture confirms cmd/roles; routines absent | **P3**: `select indexname from pg_indexes where indexname='idx_lesson_blocks_course_media_url';` (bare CREATE INDEX, 0039:4) |
| 4 | 0040 atomic lesson blocks (090004) | DIRECT_SQL+LEDGER_INSERT | bump_direct/bump_lesson_blocks_version, api_save_lesson_blocks, both triggers absent | **ABSENT** | 12-12 routines+triggers, 12-13 sigs | none beyond staged-hash binding |
| 5 | 0041 revision drafts (090005) | DIRECT_SQL+LEDGER_INSERT | 5 draft/review RPCs absent; course_revisions table IS present (0035 family); `ADD COLUMN IF NOT EXISTS` guarded; top-level `UPDATE course_revisions SET draft_state=status…` runs on live rows | **ABSENT** | 12-12 tables (course_revisions rls=true) + routines/sigs absent | row count of course_revisions at apply time (data write, bounded) |
| 6 | 0042 curriculum reorder (090006) | DIRECT_SQL+LEDGER_INSERT | api_reorder_course_modules / api_reorder_module_lessons absent | **ABSENT** | 12-13 sigs | none |
| 7 | 0043 cover draft uploads (090007) | DIRECT_SQL+LEDGER_INSERT | can_upload_course_cover absent; the 3 `storage_course_covers_manager_*` drops are no-ops (absent hosted); 4 new storage policies created | **ABSENT** | guard-state + 12-12 policies; routines absent | none |
| 8 | 0044 publish revision edits (090008) | DIRECT_SQL+LEDGER_INSERT | app_private.course_revision_publish_guard table + 3 functions absent | **ABSENT** | 12-12 tables + routines | none |
| 9 | 0045 full revision publication (090009) | DIRECT_SQL+LEDGER_INSERT | 4 live/snapshot content helpers + api_publish_course_revision absent (0044's staged version is superseded by 0045's redefinition within the batch) | **ABSENT** | 12-13 sigs | none |
| 10 | 0046 learner-data guards (090010) | DIRECT_SQL+LEDGER_INSERT | guard_revision_learner_references + trg_revision_{lesson,asset}_references absent | **ABSENT** | 12-12 triggers | none |
| 11 | 0047 revision lesson media (090011) | DIRECT_SQL+LEDGER_INSERT | app_private.revision_media_refs table absent; 3 app_private functions + 2 sync/capture triggers absent | **ABSENT** | 12-12 tables/routines/triggers | none |
| 12 | 0048 assessment history guards (090012) | DIRECT_SQL+LEDGER_INSERT | 5 trg_revision_*_references triggers absent | **ABSENT** | 12-12 triggers | none |
| 13 | 0049 learning paths reconciliation (090013) | DIRECT_SQL+LEDGER_INSERT | **Mixed.** Rename block: measured hosted NO-OP (path_id + PK + fkey already live, guard-state verdict). RLS enable: present (A04 55/55). 4 named policies (p_paths_read/write, p_path_courses_read/write): ABSENT → will be created (12 granular web-lineage policies already live; additive permissive OR, access only widens within admin/published gates — guard-state verdict). GRANT SELECT both tables: already held (A04 12-14 SELECT=true). 9 columns + 2 CHECK constraints: unknown | **ABSENT-ADDITIVE** (policies new; rest no-op/ledger-side) | guard-state verdicts `0049RenameBlock` + `0049LearningPathPolicies`; 12-12 policies (12 present, 4 absent); A04 grants | **P4**: `select column_name from information_schema.columns where table_schema='public' and table_name='learning_paths' and column_name in ('subtitle','level','position','estimated_minutes','purpose','audience','prerequisites_json','skills_json','next_steps');` (ADD COLUMN guarded, so presence is failure-safe; absence just means DDL fires) |
| 14 | 0050 lesson start tracking (090014) | DIRECT_SQL+LEDGER_INSERT | api_start_lesson absent | **ABSENT** | 12-12 + 12-13 sigs both absent | none |
| 15 | 0051 final_answer_options RLS (090015) | DIRECT_SQL+LEDGER_INSERT | **Effect already live.** RLS enabled (A04 12-14 relrowsecurity=true + 12-12 capture). ACL already free of anon/PUBLIC (12-12 effective table: `authenticated=arwd`, no anon rows) → REVOKE is an operational no-op. The exact-name `p_final_answer_options_admin_all` (FOR ALL) is absent — live has per-command `…_admin_all_ins/_upd/_del` + owner_write → apply creates ONE duplicate admin-scoped policy row; zero capability change (admins already fully covered; learners stay RPC-gated) | **PRESENT → LEDGER-ONLY** | A04 facts (authoritative for current RLS); 12-12 policies/table-ACL confirms mechanism | none for classification; post-deploy check should accept either policy shape |
| 16 | 0052 quiz bridge search_path (090016) | DIRECT_SQL+LEDGER_INSERT | api_quiz_detail live with `search_path=public, auth` and api_quiz_receipt_by_client with `public, pg_temp` — the UNHARDENED definitions. The pg_catalog-first replacement is genuinely missing; this is a live security fix, not a ledger artifact. app_private USAGE retained (0052:117-128) | **ABSENT** (security-relevant) | 12-12 routines config field, captured verbatim | none |
| 17 | v16 repack (090017) | CLI | push_devices table absent; register_push_device / revoke_push_device absent | **ABSENT** | A04 12-14 (authoritative); 12-12 tables + 12-13 sigs agree | none — must stay sequenced BEFORE 0053 (else push RPCs keep PUBLIC EXECUTE) |
| 18 | 0053 least-privilege execute (090018) | DIRECT_SQL+LEDGER_INSERT | 25 public routines still anon-executable at 12-12 capture (08-effective-execute: 25/89 — exactly the count 0053's header says it fixes); policies live WIDER than 0053's target: courses_read_scope roles={anon,authenticated}, p_answer_options_admin / p_audit_admin / p_receipts_self / beun_admin_write_covers roles={public} | **ABSENT** (privilege + policy rescope) | 12-12 effective-execute + policies captures; A04 does not contradict (RLS state ≠ grants) | treat 12-12 as the last full measure — A04 re-probed grants not EXECUTE; one delta-check at apply time is inside the batch guard itself (0053 aborts on missing routines) |
| 19 | 0054 FK indexes role tables (090019) | DIRECT_SQL+LEDGER_INSERT | 6 index names appear in NO local capture, but no capture is a complete per-name index list (158 hosted indexes exist only as a digest in hosted-schema-fingerprint.json; 12-constraints/13-fk captures failed empty). Manifest generator said "no" from the partial captures | **UNKNOWN — probe required** | capture gaps documented above; generator applied-hosted column is name-existence, not content | **P5**: `select indexname from pg_indexes where schemaname='public' and indexname in ('course_assignments_assigned_by_idx','courses_reviewed_by_idx','audit_events_actor_id_idx','instructor_invitations_invited_by_idx','instructor_invitations_accepted_profile_id_idx','course_revisions_reviewed_by_idx');` — bare CREATE INDEX (0054) aborts the step if ANY of the 6 exists |
| 20 | 0055 support idempotency (090020) | DIRECT_SQL+LEDGER_INSERT | api_submit_support_request absent (function confirmed missing) → step must execute. request_key column + ux_support_requests_user_request_key + CHECK: unproven locally (same capture gap as P5) | **ABSENT** (residual = abort-risk, not classification) | 12-13 sigs | **P6**: `select 1 from information_schema.columns where table_schema='public' and table_name='support_requests' and column_name='request_key';` — bare ADD COLUMN (0055:23) |
| 21 | 0056 storage bucket parity (090021) | DIRECT_SQL+LEDGER_INSERT | **Effect already live.** 5 hosted buckets byte-match the 0056 target values (id/public/limit/mime) at 12-12; all 5 `beun_*` policies present with matching cmd/roles → upsert writes identical values, policy drop+recreate is a semantic no-op. Only the ledger row is missing | **PRESENT → LEDGER-ONLY** | 12-12 buckets + policies captures vs 0056 source literals | re-capture buckets at apply (bucket drift would silently flip this to a real change) |
| 22 | 0057 invite delivery release (090022) | DIRECT_SQL+LEDGER_INSERT | release_instructor_invitation_delivery absent | **ABSENT** | 12-13 sigs | none |
| 23 | 0058 delivery uncertainty (090023) | DIRECT_SQL+LEDGER_INSERT | admin_begin_instructor_invitation_delivery absent live entirely → within-batch: 0037 (step 1) creates, 0058 replaces; the LIVE-visible end state after the batch is 0058's definition. Standalone effect = the uncertainty-preserving claim logic | **ABSENT** (order-coupled to step 1) | 12-13 sigs (absent) + 0037:285 / 0058 source | runner must never skip/replay 0037 without 0058 (staged order enforces it) |
| 24 | 0059 catalog policy privileges (090024) | DIRECT_SQL+LEDGER_INSERT | GRANT USAGE app_private is already live (v14f retained grant; GRANT_DELTA.md decomposed zero privilege gaps) → no-op. The two `ALTER POLICY p_paths_*_read TO authenticated` only act on policies step 13 just created — against CURRENT live state it changes nothing; its real purpose is fixing 0049's TO-PUBLIC default inside the same atomic window | **ABSENT-in-batch / NO-OP standalone** (ledger row required either way) | memory + GRANT_DELTA.md (app_private USAGE deliberate); 12-12 policies (p_paths_* absent) | none; must stay in the 0052+0053+0059 no-interleave group |
| 25 | 0060 SD contract hardening (090025) | DIRECT_SQL+LEDGER_INSERT | Pin sweep = measured NO-OP (12-13 22-definer-auth: all 81 public SD routines already pin search_path). The orphan REVOKE is real: admin_assign_course_owner auth_exec=true at 12-12 → 1 live privilege change | **ABSENT** (exactly 1 statement of effect) | definer-auth capture + 08-effective-execute; 0060 source | none |
| 26 | 20261213130000 reconcile 0035 | CLI | **Ledger convergence only**: fail-closed guard over 37 objects (all verified present by the 12-13 live probe: 3 tables, 28 functions, 7 indexes, policies across public+storage) + `0035` ledger row. No DDL | **LEDGER-ONLY** | manifest footnote lines 121; `queries/25-0035-preflight.sql` shape; ledger row absent | guard re-runs live at apply (that IS its design — aborts on any drift) |
| 27 | 20261213150000 parity backfill | CLI | **Measured no-op on live**: all 10 objects (course_likes family, api_set_course_like — present at 12-12 with `search_path=public, pg_temp`, view, p_projects_write_* policies, course_likes_course_id_idx confirmed by 12-13 pg_indexes probe) | **LEDGER-ONLY** | 12-12 tables/routines + manifest footnote 122 (live probe) + lifecycle note (file exists to make faithful rebuild work, not to fix live) | none for classification; name-guarded creation makes double-replay safe |
| 28 | 0061 invite delivery reconciliation (20261214090001) | DIRECT_SQL+LEDGER_INSERT | admin_reconcile_instructor_invitation_delivery absent live (A04: to_regprocedure NULL equivalent — "applied nowhere"), absent from ledger, absent from every frozen artifact | **ABSENT** | A04 evidence; ledger 30 rows unchanged; established A03 pass (hash `f7354f24…` in no checksums.txt/MANIFEST.json) | **generator + staging fix REQUIRED first** (§1.4) — do not stage with today's tooling |

### 1.3 Verdict

- **27 of 28 steps classified confidently.** **1 UNKNOWN: step 19 (0054)** — resolvable with single probe P5.
- **Genuinely absent / must execute:** steps 1–12, 13 (additive part), 14, 16, 17, 18, 20, 22, 23, 24 (in-batch), 25, 28 → **22 steps change live state.**
- **Ledger-only reconciliation:** steps 15, 21, 26, 27 → 4 steps whose schema/privilege effects are already live; only `schema_migrations` rows (and step 15's cosmetic duplicate admin policy row) are added. **The manifest's "28 pending changes" is really "24-ish changing steps + 4 parity rows".**
- Every step still needs its ledger insert — none of `20261212090001-25`, `20261213120000/130000/150000`, `20261214090001` exists hosted (A04 + 12-12 ledger capture agree).
- Narrow read-only probes before any apply (proposed, **not executed** by A03): **P1** instructor_invitations delivery columns · **P2** courses.review_revision · **P3** idx_lesson_blocks_course_media_url · **P4** learning_paths 0049 columns · **P5** 0054's six index names · **P6** support_requests.request_key. All bare-DDL abort-risks; none changes a classification except P5.

### 1.4 Rollout-integrity overlay (established A03 pass, re-confirmed current at `bb68eb3`)

- `checksums.txt` + `MANIFEST.json` frozen 2026-12-13T20:54:29Z with 27 entries — **0061 (`20261214090001`, hash `f7354f24949798dd2a9894c949049a8ad5ca7ca9f6b18c87cd951cf923deb0b3`) bound in no frozen artifact.** Atomic-preview artifact on disk is `beun-atomic-preview-186ea28-01`, source_count 24 — stale.
- **DEFECT RE-CONFIRMED IN SOURCE at `scripts/db/gen-rollout-manifest.cjs:172`:** regex `/^00(?:3[7-9]|[45][0-9]|60)_/` cannot match `0061_`; a regeneration today silently reclassifies 0061 to `review:` and drops its f61fcf7 audit note; DEPS/MODES have no 0061 entry; the Tally line prints 73 rows vs 74 files. Fix the generator (regex → `6[01]`, DEPS/MODES entry) **before** re-staging; then re-run `stage-hosted-batch.cjs`, `prepare-atomic-preview.cjs`, regenerate checksums, and re-diff MANIFEST.json.
- Harness traps that shape the "verified locally" claims: the two harnesses keep **divergent replay orders** (audit applies legacy `v16_push_devices.sql` between 0052 and 0053–0059; course-revision-drafts selects 0037–0060 + `20261213*`), and 0001–0011 are excluded from the drafts selection, so 0007-era columns (e.g. `lesson_assets.updated_at`) are absent in that harness DB — a PASS there is order-specific evidence, not hosted-state evidence.
- `0036` never existed (deliberate skip, `docs/BACKEND.md:125`); the six "undefined-looking" client RPCs are owned by the sibling web repo baseline by design (`202611300001_web_core` / `202612010001_web_api` / `202612010002_web_hardening_and_parity`).

---

## 2. F4 FIXTURE FIX DESIGN — producible SSO + non-SSO duplicate-email case

### 2.1 The gap

`supabase/tests/role-and-content-fixtures.sql:21` declares `auth.users.email text UNIQUE` (global, case-sensitive). Hosted GoTrue enforces uniqueness **only `WHERE is_sso_user = false`** on exact email. So hosted CAN hold an SSO row and a non-SSO invite-created row with the **identical email string**; the fixture cannot. Today `scripts/db/test-invite-delivery-security.cjs` compensates by (a) post-loading `is_sso_user` at :68 and (b) in D13 (:487-511) using **different-cased** emails (`D13@…` invite vs `d13@…` user) to simulate a `lower()` collision. That validates the `is_sso_user=false` filter and `ORDER BY created_at DESC, id LIMIT 1` determinism **only for the simulated case** — the exact-string identity-steal scenario (newer SSO row vs older non-SSO invite row sharing the same email text) is structurally unproducible.

### 2.2 Minimal bounded change (harness-local; shared fixture untouched)

Add ONE statement after the existing :68 ALTER inside `boot()` of `test-invite-delivery-security.cjs` — that harness creates its own private PGlite, so no other consumer is touched:

```sql
-- mirror hosted users_email_partial_key: uniqueness only for non-SSO rows
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'auth.users'::regclass AND con.contype = 'u'
      AND con.conkey::text = (
        SELECT ARRAY[a.attnum]::smallint[]::text
        FROM pg_attribute a
        WHERE a.attrelid = 'auth.users'::regclass AND a.attname = 'email')
  LOOP
    EXECUTE format('ALTER TABLE auth.users DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
CREATE UNIQUE INDEX users_email_partial_key ON auth.users (email) WHERE is_sso_user = false;
```

Design choices: the constraint-name-agnostic scan matters because the fixture's inline `UNIQUE` yields the implicit name `users_email_email_key` in PGlite, not hosted's `users_email_key`; the partial index mirrors GoTrue's real `users_email_partial_key` on **exact** email (0061 matches via `lower(email)`, so cross-case collisions remain covered by the existing D13 simulation).

### 2.3 What must be added with it

1. **New dimension D14 (exact-string F4):** one invite claim; insert SSO row `('x@dup.test', is_sso_user=true, created_at=now(), invited_at NULL)` AND non-SSO invite-created row `('x@dup.test', is_sso_user=false, invited_at=now() > delivery_requested_at, created_at = SSO row + 1s)`; reconcile → expect `outcome='delivered'` with `authUserId` = the **non-SSO** row's id. Then the adversarial order (SSO row created LATER): still the non-SSO row must win — this is the exact scenario `ORDER BY created_at DESC` alone would get wrong and that no current fixture case can express.
2. **Invariant assertion:** a second non-SSO row with the same email must raise 23505 (proves the partial index is enforced in PGlite and preserves the guarantee D5-style assertions rely on).
3. Keep D13 as-is (lower-case variant) — the two dimensions cover filter + determinism from both angles.

### 2.4 Consumers at risk + honest risk statement

`role-and-content-fixtures.sql` is loaded by **8 harnesses**: `replay-to-real-pg.cjs`, `test-course-revision-drafts.cjs`, `test-invite-delivery-lifecycle.cjs`, `test-invite-delivery-security.cjs`, `test-migration-security-audit.cjs`, `test-native-atomic-rehearsal.py`, `test-restore-parity.cjs`, `test-role-and-content.cjs`. Editing the shared file would force a full re-validation of all 8; the chosen per-harness edit leaves 7 untouched by construction. Residual risks: (a) **PGlite partial-unique enforcement is assumed, not proven** — the 23505 assertion in D14 is the check, run it before trusting D14; (b) the security harness's other 12 dimensions must be re-run green (incl. `BEUN_SKIP_0061=1` still going RED) because the weaker email invariant could in principle let some setup insert slip that previously errored — that would be a test-quality bug in that setup, not in 0061; (c) any future harness that copies this `boot()` inherits weakened auth.users fidelity — comment the block with exactly this scope note.

---

## 3. W5 OUTBOX LOCAL DB CONTRACT (design only — expo-sqlite is NOT yet a dependency)

Hosted Supabase remains the sole production authority; **no hosted schema change is proposed or needed** — the batch already ships the two server-side idempotency handles the outbox keys off (0055 `request_key`, and 0014/0052 `client_attempt_id`). Current app stack: `@supabase/supabase-js@^2.120.0`, `@tanstack/react-query@^5.108.4`, expo `~58.1.0`; persistence today is query-cache + session-cache only (`src/services/auth/accountScope.ts` is the established account-scoping seam the outbox must reuse). Introducing `expo-sqlite` (SDK module, config-plugin based) is an implementation precondition; budget ~+2-3 MB APK and a free local-toolchain-only review at implementation time.

### 3.1 Table DDL (proposed contract)

```sql
CREATE TABLE outbox_items (
  id               TEXT PRIMARY KEY NOT NULL,            -- client UUIDv7
  account_id       TEXT NOT NULL,                        -- auth uid (same value as accountQueryKeys scope)
  kind             TEXT NOT NULL CHECK (kind IN (
    'video_position','lesson_start','bookmark_create','bookmark_delete',
    'highlight_create','highlight_delete','study_session','course_like',
    'notification_read','support_request')),
  target_ref       TEXT NOT NULL,                        -- lesson/course/notification id; lane key
  payload_json     TEXT NOT NULL,                        -- RPC args, canonicalized (sorted keys)
  idempotency_key  TEXT NOT NULL,                        -- see 3.3
  status           TEXT NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','in_flight','succeeded','failed_terminal','discarded')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  lane_seq         INTEGER NOT NULL,                     -- monotonic within (account_id, kind, target_ref)
  created_at       INTEGER NOT NULL,                     -- epoch ms, local clock
  next_attempt_at  INTEGER NOT NULL DEFAULT 0,
  last_error_code  TEXT,
  expires_at       INTEGER                               -- kind-specific horizon; NULL = none
);
CREATE UNIQUE INDEX ux_outbox_idem ON outbox_items (account_id, idempotency_key);
CREATE INDEX ix_outbox_drain ON outbox_items (account_id, status, next_attempt_at, lane_seq)
  WHERE status IN ('queued','in_flight');
```

### 3.2 State machine

`queued → in_flight` (single drain loop, one item per lane at a time) → `succeeded` (RPC returned success AND server ack parsed) | → `queued` (network/5xx: exponential backoff 30s×2^n, cap 15min, `attempts+=1`) | → `failed_terminal` (typed 4xx contract errors: ENROLLMENT_REQUIRED, ACCESS_DENIED, AUTH_REQUIRED, 23505/22023 key conflicts — never auto-retried) | → `discarded` (reconciliation or manual). Crash recovery: on boot, any `in_flight` older than lease (5 min) returns to `queued` — server-side idempotency makes the replay safe; that is why **only kinds with a server idempotency handle are queueable**.

### 3.3 Idempotency key derivation

`idempotency_key = hex(sha256(account_id || '|' || kind || '|' || target_ref || '|' || canonical_payload_json))` truncated to 32 chars — deterministic, so re-queueing the same user action dedupes via `ux_outbox_idem`. It is mirrored into the server key where the RPC carries one: `client_attempt_id` (quiz bridge), `request_key` (0055 support), `position_seconds`-upsert (0017 video position — naturally last-write-wins, key = latest coalesce instead).

### 3.4 Ordering & conflict rules

- FIFO strictly within a lane `(account_id, kind, target_ref)` via `lane_seq`; no global ordering (cross-lane order is never observable in the server contracts).
- **Coalescing kinds** (`video_position`, `course_like`, `notification_read`): enqueue replaces the lane's pending `queued` item (max position / final boolean wins) instead of appending — the queue never replays stale intermediate state.
- **Append-only kinds** (quiz receipts are excluded by deny-list anyway; `study_session`, `support_request`): every item drains independently, order = lane_seq.
- Drain pauses on `networkStatus` offline events and on 401 (auth refresh first); a terminal error on one lane never blocks other lanes.

### 3.5 Retention, logout, account switch

- Purge `succeeded` rows 72h after completion (keeps a small reconciliation window for UX "synced" badges).
- `failed_terminal` kept until user-visible resolution or 30d.
- `DELETE FROM outbox_items WHERE account_id = ?` **before** any cache teardown on explicit logout, on account switch (the same transition `accountScope.ts` already keys query-cache invalidation by), and on token-clear/`accountAbortedResult` paths. No cross-account rows can drain: the drain loop always filters `account_id = current uid`, and the unique index is account-scoped.
- The SQLite file survives logout (no file delete — keeps per-install sequence continuity); wipe of the whole DB happens only if the app uninstall flow or a privacy request (`privacy_requests` path) ever mandates it, which is out of scope here.

### 3.6 NEVER-QUEUE deny list (hard product rule)

| Domain | Examples | Why never queued |
|---|---|---|
| Authentication | sign-in/up, password reset, session refresh, invitation acceptance (`accept_instructor_invitation`) | identity/session facts, replaying them out of a live session is unsafe; server clock/consent gates |
| Administrative actions | `admin_*` family (invitations, promote/revoke, account status, user admin) | privilege-bearing, audit-chain must carry the acting session |
| Publication / review submission | `api_submit_course_revision_draft`, `api_publish_course_revision`, `admin_review_course`, course media overwrite | irreversible learner-visible transitions; need live permission + revision checks; batch itself serializes these |
| Assessment submission / grading needing online validation | quiz/final/practice submission & grading (`api_take_quiz` path — server answer keys + time limit), anything XP/completion-bearing (practice attempts already excluded from XP per existing contract) | server-side keys/time are the authority; a delayed replay would grade against a moved target |
| Anything without a server idempotency handle | direct table inserts, storage uploads | blind replay = duplicates |

Only the kinds whitelisted in §3.1's CHECK list (all backed by guarded RPCs already live or in this batch) may ever be enqueued.

---

## 4. STATUS LINES

### CONFIRMED (verified by A03 from repo sources + frozen captures + cited A04 evidence)
- 27/28-step classification in §1.2, incl. 0051/0056/0026/0027 being ledger-only and step 15-25's real-effect statements enumerated; the out-of-band RLS parity story (A04 input + 12-12 capture agree).
- All 0037–0050/0052/0055/0057/0061/v16 routines absent hosted at both 12-12 and 12-13 captures (name-existence, self-validating signature md5).
- 0052's live functions carry UNHARDENED search_paths (12-12 `config` column, verbatim).
- 0053's target 25 anon-executable routines and 5 over-wide policy roles are live (12-12 captures).
- gen-rollout-manifest.cjs:172 regex defect + tally 73-vs-74 still true at `bb68eb3` (source re-read).
- F4 fixture gap and the 8-harness consumer list (grep).
- No expo-sqlite dependency exists today (package.json read).

### UNVERIFIED (kept as UNKNOWN / probes; NOT asserted)
- Step 19 (0054) index absence — P5.
- 0049 nine-column / 2 CHECK presence (P4), 0055 request_key (P6), 0037 delivery columns (P1), 0038 review_revision (P2), 0039 media-url index (P3) — all abort-risk checks, not classification risks.
- Live anon-EXECUTE count between 12-12 and 12-14 (A04 re-probed grants/RLS, not EXECUTE); 0053's own routine-missing guard bounds the blast radius.
- PGlite partial-unique-index enforcement (gate for §2.3-2).
- Hosted bucket drift since 12-12 (re-capture at apply).

### NOT_RUN (this session executed no hosted query, no test, no build, no mutation)
- No `execute_sql`/`query_database` calls of any kind; P1–P5 are proposals only.
- `node scripts/db/test-*.cjs`, `stage-hosted-batch.cjs`, `prepare-atomic-preview.cjs`, `gen-rollout-manifest.cjs`, jest, replay harnesses — all NOT run (analysis-only mandate).
- Graphify: not run (stale; no read-mode query needed).

### SKILL EVIDENCE
- Opened/loaded in this pass: **none** — no SKILL.md file was opened and no Skill tool was invoked. Specifically `supabase` and `supabase-postgres-best-practices` were NOT loaded (zero Postgres writes/design-to-apply in this analysis document; the subagent-dispatch directive governs this session). Repo-native guidance actually read: `AGENTS.md`, `supabase/ROLLOUT_MANIFEST.md`, `docs/BACKEND.md` (0036 note via prior pass), harness sources.

### MODEL IDENTITY
- Reported by this session's own agent configuration: `GLM-5.3-Flash` (stated in the A03 agent definition text available to me internally); the dispatch label in the task brief is free `efficient`. I verified the **config string** from inside the session, but I cannot introspect the actual backing model serving inference, so no stronger claim is made and no name is invented.

---

*End of 05_DATABASE_AND_MIGRATIONS.md — A03, 2026-12-14.*
