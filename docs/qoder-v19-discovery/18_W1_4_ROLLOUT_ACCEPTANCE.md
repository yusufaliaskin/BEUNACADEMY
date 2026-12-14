# BEÜN Academy V19.1 — 18 · W1.4 Rollout-Package Acceptance (A04)

- Date 2026-12-14 · Agent A04 · Binding: requested `efficient`, **NOT runtime-verified** (no session API exposes the effective model id; none invented). Credit/billing **not observable** in-session — nothing asserted. Zero paid API/LLM calls.
- Under review: **`d08d9cf2feb8a437245699d0a24bde912579dbc1`** ("db-rollout: P5-resolve 0054 and regenerate ROLLOUT_MANIFEST from repaired tooling (V19.1 W1.4)", 17:14:18) — 3 files: `supabase/ROLLOUT_MANIFEST.md`, `scripts/db/gen-rollout-manifest.cjs`, `scripts/db/test-gen-rollout-manifest.cjs`, **+55 / −68**. Chain since my last pass: `1bb2863` (W1.2 generator repair) → `2b63beb` (W1.3 derive tail + protect manual sections + audit guard) → `d08d9cf`.
- Constraints honoured: writes only `18_W1_4_ROLLOUT_ACCEPTANCE.md` + `08_COMPLETE_GAP_REGISTER.md` (both mine). **No** write under `supabase/**`, `scripts/db/**`, `src/**`, `plugins/**`, `__tests__/**`, `artifacts/**`; no full Jest; **no PGlite / real-PostgreSQL replay**; no `expo prebuild`; no git mutation. Hosted = read-only SELECT only, ref masked `<ref>`, bounded result sets, no key printed. A02's in-flight `src/features/studio/data/**`, `plugins/with-network-security.js`, `__tests__/config/network-security-config.test.ts` (all `M` in status) were **not** reviewed and nothing in them is counted against W1.4.
- Verdicts: **VERIFIED-EXEC** (my command, this session) · **VERIFIED-ARTIFACT** (commit/log itself) · **VERIFIED-HOSTED** (live read-only query) · **REPO-INFERRED** (source text only) · **SELF-REPORT** · **REFUTED**.

## STATUS: PACKAGE_ACCEPTED_WITH_CONDITIONS — NOT YET PRESENTABLE (one factual derived-table bug)

The regeneration is genuine: the committed manifest is byte-reproducible from the generator, the four protected narrative blocks are untouched, the tally is filesystem-true, and staging yields 29 ordered steps. But the regenerated table **misclassifies 0061 and 0062 as non-transactional** (a case-sensitivity bug in the derived heuristic) — that is exactly the kind of statement a hosted-apply approver relies on. Fix that + two stale protected clauses, then it is presentable.

## §1 Item 1 — the P5 probe: **0/6 reproduced · reasoning insufficient as stated · conclusion UPHELD on stronger evidence**

My own bounded re-run (VERIFIED-HOSTED):
```
select indexname from pg_indexes where schemaname='public' and indexname in (
 'course_assignments_assigned_by_idx','courses_reviewed_by_idx','audit_events_actor_id_idx',
 'instructor_invitations_invited_by_idx','instructor_invitations_accepted_profile_id_idx',
 'course_revisions_reviewed_by_idx')
→ []        # 0 rows, exit 0 — A03's 0/6 reproduced exactly
```
**The attack is legitimate:** absence of six *names* does not prove absence of the *objects* — an equivalent index could exist under a different name (`idx_courses_reviewed_by`, a renamed repack, or a constraint-backed index). So I closed the gap myself:
- Full non-constraint index census for the five tables (`pg_indexes … tablename in (…)`) → **17 rows**, and **none** covers `assigned_by`, `reviewed_by`, `actor_id`, `invited_by`, `accepted_profile_id`. Live indexes are only `*_pkey`, `courses_slug_key`, `course_assignments_course_id_instructor_id_key`, `course_revisions_course_id_revision_key`, `idx_audit_events_created_at`, `idx_audit_events_entity`, `idx_course_assignments_instructor`, `idx_course_revisions_created_by`, `idx_courses_category_status`, `idx_courses_owner_id`, `idx_courses_review_status`, `idx_courses_search_vector`, `ux_instructor_invitations_pending_email`. ⇒ **no name-equivalent, no column-equivalent.**
- `pg_constraint` FK census (`contype='f'`, same five tables) → FKs on **5 of the 6** columns already exist live (`courses_reviewed_by_fkey`, `course_assignments_assigned_by_fkey`, `audit_events_actor_id_fkey`, `instructor_invitations_invited_by_fkey`, `instructor_invitations_accepted_profile_id_fkey` — all `REFERENCES profiles(id)`); Postgres never auto-indexes the child side of an FK, and none of those FKs is index-backed here, so their presence neither proves nor disproves 0054 — it confirms the indexes are the missing half.
- **Extra column-existence probe A03 did not run:** the six (table,column) pairs → **5 exist, `course_revisions.reviewed_by` does NOT** (live `course_revisions` = `id,course_id,revision,status,snapshot_json,created_by,created_at`). Its origin is repo **`0041_published_course_revision_drafts.sql:11`** (`ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id)`), which is **batch step 5** — so 0054 (step 19) is satisfiable in order.

**RULING: `PROVEN ABSENT` is the correct class, and it is now better proven than A03's own citation** (name-absence + column-absence + no equivalent index), so 0054 legitimately moves from UNPROVEN to a normal BATCH step after 0053.

**But the abort risk it asked about is real and NOT closed by absence-of-names.** `0054_fk_indexes_role_tables.sql` = 6 bare `create index … where x is not null`, **0 `if not exists`, and no BEGIN/COMMIT** (19 lines; `grep -ciE '^\s*begin\b'` → 0). Consequences:
- First apply in batch order: safe (no name collision, columns arrive by step 19).
- **Not re-runnable:** a retry after any partial failure hits `42P07 duplicate_table` on the first already-created index — and because the file has no transaction block, a runner that applies it statement-wise can leave a **partial index set and then wedge permanently on retry**. The package states this honestly (`no: bare CREATE INDEX` in the idempotency column) but does not recommend the one-line fix.
- Cross-check: the 6 columns' FKs live as `→ profiles(id)` while repo 0041/0037 declare `→ auth.users(id)` for the new column — an inherited web-baseline FK-target divergence, harmless for index creation, worth recording so nobody "fixes" it blind.
- Register: **V19-64** (0054 idempotency), **V19-65** (P5 proof hardened).

## §2 Item 2 — tally arithmetic from the filesystem: **A03 IS RIGHT (26). My V19-53 wording was wrong — corrected.**

Independent derivation, generator's own exported rules + raw filesystem, nothing from prose (VERIFIED-EXEC, exit 0):
```
node -e require(gen).collectRows() → rows=75 | CLI 3 | DIRECT_SQL+LEDGER_INSERT 26 | NOT_APPLICABLE 46
pending (CLI+DIRECT) = 29 ; DIRECT list = 0037..0062 minus 0035 (26 files, printed)
CLI list = 20261213120000_v16_push_device_registry | 20261213130000_reconcile_0035 | 20261213150000_hosted_only_parity_backfill
FS-only check: ls *.sql = 75 ; timestamped = 3 ; numeric = 61 ; legacy v* = 11 ;
               0037-0099 numeric minus 0035 = 26 ; NA = 75-3-26 = 46 ; 0062 present = true
```
The two derivations agree on every number, and the class rule is now generic (`PENDING_NUMERIC_RE = /^00(?:3[7-9]|[4-9]\d)_/`, `0035 → NOT_APPLICABLE` exception, everything else NOT_APPLICABLE) so a future 0063 joins without an edit.

- **Who is right on 25-vs-26: A03.** The committed manifest's stale `24` predated **both** 0061 and 0062 (the frozen 28-step P02 artifact already carried 0061 = 25 DIRECT + 3 CLI = 28). My V19-53 phrasing "…`DIRECT_SQL+LEDGER_INSERT 24` (0062 is a 25th)" therefore mis-set the base: the true post-0062 DIRECT count is **26**, and `29 = 26 + 3` is correct. My own row is corrected in `08` (mine, so amended); no A03-owned text touched.
- **No UNKNOWN / review-fallthrough remains: VERIFIED-EXEC.** `Object.keys(UNPROVEN).length = 0`; `MODES` 9 entries, `DEPS` 30; **0 rows with an empty mode**; among the 29 pending rows, **0** generic/UNKNOWN modes; rendered doc contains **0** `FAIL-UNPROVEN` rows and `loudStatus(doc) → 0`.
- My prior 16 §6 concern (regex `00(?:3[7-9]|[45][0-9]|60)_` matched neither 0061 nor 0062, tally 73 vs 75) is now **fixed**: the range is `[4-9]\d` and total 75 = files on disk.

## §3 Item 3 — regeneration integrity, adversarial: **fixed point holds modulo timestamp; protected blocks byte-equal; A04/P04 note survives; ONE derived-table bug found**

| check | command | result | verdict |
|---|---|---|---|
| drift check | `node scripts/db/gen-rollout-manifest.cjs --check` | `CHECK PASS: no drift (Generated: line ignored)` — **exit 0** | VERIFIED-EXEC |
| scratch render (my own filename, `.argon` is gitignored and permitted) | `--out .argon/w1/a04-w14-scratchA.md`, then `…scratchB.md` | both **exit 0**, 40 430 B | VERIFIED-EXEC |
| idempotence | `diff scratchA scratchB` | **1 differing line: the `Generated:` timestamp** (14:21:34.400Z vs 14:21:43.301Z); everything else identical | VERIFIED-EXEC — fixed point holds **except** the timestamp, which `--check` deliberately ignores; A03's "zero diff" should be read as "zero semantic diff" |
| committed == generated | `diff <(scratchB − Generated) <(committed − Generated)` | **exit 0, no output** ⇒ the tracked manifest is genuinely generator-derived, not hand-tuned | VERIFIED-EXEC (strongest form) |
| protected narrative byte-equality vs `f0efdee` | `require(gen).extractProtected()` on `git show f0efdee:supabase/ROLLOUT_MANIFEST.md` vs current | 4 sections, sizes **1906 / 2352 / 2692 / 3138** bytes, **BYTE-EQUAL = true for all four, delta 0** (V14.1, V14.2, P02, W1 hand-appended) | VERIFIED-EXEC |
| **P04 · A04 audit note survives** | row-level diff of the 0061 line, `f0efdee:80` vs `80` | the whole note is present verbatim: "A04 audit hardened in-place (0061 applied nowhere): F2 status<>pending->not_pending (mirrors 0057), F1 NULL-or-in-flight delivery_requested_at->reconcile_too_soon, F4 email match filtered is_sso_user=false ORDER BY created_at DESC,id LIMIT 1, F3 delivered only when delivery_requested_at<=invited_at; F5 lower(email) seq-scan documented as accepted inherited cost" | **VERIFIED-EXEC — survives** (row grew 604→694 B only from the added staged-key/deps preamble + the guarded-idempotency label) |

**BUG (new, mine, blocking for presentation) — `transactional` misclassification.** `gen-rollout-manifest.cjs:103`:
```js
const transactional = /^\s*begin\s*;/m.test(raw) && /commit\s*;/m.test(raw);   // no `i` flag
```
Empirical proof (`node -e`, exit 0): `0061` → row `transactional=false`, file text contains **`BEGIN;`** at char 679 and `COMMIT;`; `0062` → row `false`, file contains **`BEGIN;`** at char 3525 (the 9-statement `BEGIN;…COMMIT;` block I attested in 16 §2); `0060` → row `true` because that file spells it lowercase `begin;`. ⇒ **the heuristic is case-sensitive, so the two uppercase-BEGIN security steps are published as non-transactional.** The hand row (`f0efdee:80`) said `yes` and was correct; the regeneration **lost** a true fact and printed a false one about atomicity/rollback for steps 28–29. Owner: A03 (`scripts/db/**` — I did not touch it). Fix: `/^\s*begin\s*;/im` + `/commit\s*;/im`, regenerate, and add a case-variant fixture to `test-gen-rollout-manifest.cjs` (assert `transactional===true` for a `BEGIN;`-wrapped file) so the class can't regress. → **V19-66**.

**Two stale protected clauses (must be corrected by their owner, generator-proof by design):**
- `:241` (W1 hand-appended): "…`gen-rollout-manifest.cjs` regeneration remains **DEFERRED** to the generator-repair step (line-172 regex `/^00(?:3[7-9]|[45][0-9]|60)_/` matches neither 0061 nor 0062; DEPS/MODES entries missing; tally prints 73 vs 75 files on disk…)". Every one of those four sub-claims is now **false** (§2). A reader of the approval package is told the tooling is still broken. → **V19-67**.
- V14.2 gate block `:206`–`:212`: "`test-migration-security-audit.cjs` — `PASS - 16 checks`" (dated historical, consistent with the V14.2 run — **not** a contradiction of the 20-check current figure at `:152`/`:242`) **and** "…so the three new Turkish `safeMessage` literals are gated", which my 17 §6 disproved (the coverage regex is case-sensitive over `label|title|description|placeholder|helperText|message`; `safeMessage` never matches). Register: **V19-62** already carries it; the package sentence needs the owner's correction.

## §4 Item 4 — my own V19-53 citations: **CONFIRMED, not transient**

`git show <rev>:supabase/ROLLOUT_MANIFEST.md | sed -n '98p;151p;206p'` for both revisions:

| rev | :98 | :151 | :206 |
|---|---|---|---|
| `b0367c7` | `Tally: CLI 3 \| DIRECT_SQL+LEDGER_INSERT 24 \| NOT_APPLICABLE 46 (total 73).` | `…test-migration-security-audit.cjs — fresh-install replay (… 0037-0061 …` (**17 checks PASS**) | `## P02 exact live change list (28 steps; NOTHING executed)` |
| `f0efdee` | **identical string** | **identical string** | **identical string** |

⇒ **All three of my citations were taken from committed content and survive independently; none was an artifact of the W1.2 transient working-tree overwrite.** The only defect in my row was the inference I attached to it ("0062 is a 25th"), now corrected per §2. Line numbers shifted after `d08d9cf` (the derived tally moved to `:99`, `:100`) — expected, not a regression.

## §5 Item 5 — ledger / ordering consistency: **VERIFIED-EXEC**

- `node scripts/db/stage-hosted-batch.cjs` (no `--emit-batch`) → **exit 1** (fail-closed by design, throws `BLOCKED: no database was contacted and no files were changed`), stdout JSON `status: HELD`, **`candidate` array length = 29**, 0 duplicate `proposedVersion`s, every `source` exists on disk, every entry has a 64-hex sha256. **No write occurred**: writes begin at `:112`, after the throw; `git status --short artifacts/` → empty, frozen batch dir still 1 entry.
- **Tail order confirmed exactly as claimed:** `24 20261212090024 0059_catalog_policy_privileges.sql → 25 20261212090025 0060_… → 26 20261213130000 → 27 20261213150000_hosted_only_parity_backfill → 28 20261214090001 0061_invite_delivery_reconciliation → 29 202614090002 0062_least_privilege_direct_dml`. This also **closes V19-58** (`stage-hosted-batch.cjs` now derives the tail; `0062` no longer absent).
- **0054 ordering:** staged at position **19**, immediately after 0053 (18); its declared `dependsOn = ["0035","0037","0038"]`, all earlier, and the column its sixth index needs arrives at step 5 (0041) — **no dependency violation visible in the bodies I read**. Caveat kept honest: I verified positions and the column/index facts, **not** every inter-step privilege interaction (no replay permitted).
- **Un-applied honesty intact:** `:144` records the live probe `30 / 20261206132044`; `:214` protected heading "(28 steps; **NOTHING executed**)"; `:170` "**no hosted row was read into it and no hosted write occurred**"; the staging holds list repeats "Hosted changes require explicit approval". ⇒ the package does **not** imply application. VERIFIED-EXEC.

## §6 Item 6 — presentability ruling: **NOT YET — CONDITIONAL YES after 4 fixes**

`supabase/ROLLOUT_MANIFEST.md` at `d08d9cf` is now generator-derived, internally consistent in its **derived** sections (75/3/26/46, pending 29, zero unclassified), and honest about execution state. It is **not yet safe to present for hosted-apply approval** because it contains one false mechanical fact about the two security steps (V19-66 `transactional`), one protected clause asserting the tooling is still broken (V19-67), one protected sentence relying on a gate blind spot (V19-62), and because **V19-59 is still open** — a client on `main` (`f0efdee`) reads `delivery_id`, a column that does not exist live, so the batch is no longer a DB-only decision.

**Must be proven/fixed BEFORE any hosted write is requested:**
1. **V19-66** fix the case-insensitive transactional heuristic → regenerate → `--check` exit 0 and rows 28/29 read `yes`; add the uppercase fixture (V19-66).
2. **V19-67 / V19-62** owner edits to the two protected clauses (they are generator-protected, so they need a human/A03 prose pass, not a re-render).
3. **V19-64** 0054 → `CREATE INDEX IF NOT EXISTS` (or a declared single-transaction wrapper) so a retry cannot wedge at step 19.
4. **V19-59 (blocking, cross-cutting)** decide and record whether the batch applies **before** any client cut containing `f0efdee`; re-probe the three `instructor_invitations` columns post-apply.
5. **`BEUN Academy:database-backup` credential** — the physical row dump + the **upgrade** rehearsal are still blocked without it (`preflight-hosted-connection.py` reports the generic credential absent, CredRead 1168); schema-parity replay alone is not a backup.
6. **The apply itself** — per-step `DIRECT_SQL+LEDGER_INSERT` + ledger inserts have **never been executed anywhere**; CLI ledger integration for the staged timestamp copies is declared unproven, and 0052+0053+0059 must not interleave.
7. **Web-repo `pendingWebReview` probe** for `questions` / `lesson_assets` / `media_assets` (+ resolve hosted `questions` missing authenticated SELECT, V19-52) before any further revoke migration is proposed.
8. Post-apply read-only verification set: ledger `count/max` moves from 30/`20261206132044`; `aclexplode` shows no authenticated DML on 0062's eight tables; the six 0054 index names appear in `pg_indexes`; `to_regprocedure('admin_reconcile_instructor_invitation_delivery')` non-null with anon revoked / authenticated EXECUTE kept.

## §7 NOT RUN / NOT VERIFIED (no claim implied)

Full Jest; any PGlite or real-PostgreSQL replay (so inter-step privilege ordering, 0054's actual apply behaviour and per-step atomicity remain REPO-INFERRED); `expo prebuild`/any build; the generator with `--emit-batch` or against `artifacts/**` (writes forbidden — my renders went to `.argon/w1/`); `prepare-atomic-preview.cjs` (writes a frozen bundle) and therefore **`bundle_sha256` / source_count of the immutable deployment input is unverified this pass** — the 29-step claim is staging-level only; A02's in-flight paths; hosted write of any kind; the runtime model id; credits/billing.

## §8 Cost actually spent (all local/free)

6 read-only hosted probes (2 index-name/column, 1 pg_indexes census, 1 pg_constraint, 1 course_revisions column list, plus ledger already known), `--check` (exit 0), 2 scratch renders (~1 s each), 1 staging dry-run (exit 1, zero writes), 3 short `node -e` analyses of the exported module, `git show`/`grep`/`sed` reads (~12). **No gate re-run beyond these**, no full suite (~143 s deliberately untouched), no replay.

*End of 18_W1_4_ROLLOUT_ACCEPTANCE.md — A04, 2026-12-14.*
