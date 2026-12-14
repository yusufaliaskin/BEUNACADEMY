# BEÜN Academy V19.1 — 16 · W1 Part-1 Independent Acceptance (A04)

- Date 2026-12-14 · Agent A04 · Binding: requested `efficient`, **NOT runtime-verified** (no session API exposes the effective model id; none invented). Billing/credits **not observable** from inside the session — nothing asserted. All work local + read-only hosted SQL; **zero paid API/LLM calls**.
- Under review: commit **`b0367c7c4ed73b1667b546fac826aafdf7cff0aa`** ("db: 0062 least-privilege direct-DML revokes with red-first guard checks", 4 files, 246 insertions / 1 deletion) — A03's W1 part-1.
- Mode: read-only except `16_W1_ACCEPTANCE.md` (mine) and the authorized amendment of `08_COMPLETE_GAP_REGISTER.md` (mine). **No source, migration, config, test, artifact or git mutation.** Hosted queries read-only, project ref masked `<ref>`, no key printed.
- Verdicts: **VERIFIED-EXEC** (my own command this session) · **VERIFIED-ARTIFACT** (on-disk log/commit itself) · **VERIFIED-HOSTED** (live read-only query) · **REPO-INFERRED** (migration SQL only) · **SELF-REPORT** (A03's word) · **CORRECTED** (claim wrong).

## STATUS: ACCEPTED_WITH_CONDITIONS

0062 is exactly the approved REVOKE-only scope and every headline number holds under independent re-measurement. Conditions are **package/tooling and evidence hygiene**, not SQL defects. **The whole thing is un-applied**: the live effect of 0062 is BY DESIGN unproven until hosted write approval — nothing below is hosted remediation, only repo parity + repo correctness.

## §0 Two brief premises corrected before the table

| premise in my directive | ruling | proving command |
|---|---|---|
| "A03 already reported `instructor-admin-invite-error-mapping.test.ts` as breaking `tsc` at 16:41 → classify as FOREIGN_IN_FLIGHT" | **REFUTED.** No tsc redness from A02's files exists. `.argon/w1/tsc.log` holds **one** error, in **A03's own** new file: `migration-0062-direct-dml-privileges.test.ts(22,14): error TS2532` — and the committed file already fixes it (`(m[1] ?? '')`). My full `tsc --noEmit` on the tree **with all A02 edits present** → **TSC_EXIT:0**, 0 bytes; re-run at HEAD `f0efdee` → **TSC_EXIT:0**, 0 bytes | `node_modules/.bin/tsc --noEmit; echo TSC_EXIT:$?` (twice) |
| "totals moved … 132 suites unchanged, 812 = 808 + 4" | **PARTIALLY WRONG.** Suite count moved **132 → 133**, not "unchanged" (the new contract test is itself a suite). `812 = 808 + 4` is **exact**. See §5 | `grep -c '^PASS ' .argon/w1/jest-full.log` → 133; tail → `Tests: 812 passed, 812 total` |
| (bonus) tree state | HEAD advanced **twice** during this review: `5856e72` (A02: `app.config.ts`, `plugins/with-network-security.js`, new `__tests__/config/network-security-config.test.ts`) and `f0efdee` (A02: the 2 studio files). Neither touches 0062 / the audit script / the manifest → **W1 part-1 scope is uncontaminated**. `git status --short` now: `M scripts/db/gen-rollout-manifest.cjs`, `?? scripts/db/test-gen-rollout-manifest.cjs`, plus the 2 discovery dirs — i.e. a **package regeneration is in flight by another agent right now** | `git log --oneline -6`, `git show --name-only`, `git status --short` |

## §1 Item 1 — commit hygiene: **VERIFIED-EXEC**

- `git show --stat b0367c7` → exactly **4 files, 246 insertions(+), 1 deletion(−)**: `supabase/migrations/0062_least_privilege_direct_dml.sql` 70 · `__tests__/backend/migration-0062-direct-dml-privileges.test.ts` 62 · `scripts/db/test-migration-security-audit.cjs` 108 (107+/1−) · `supabase/ROLLOUT_MANIFEST.md` 7. Sum 70+62+107+7 = **246** ✓ arithmetic closes.
- All four are inside A03's declared ownership. **Zero A02 paths leaked**: `git show --name-only b0367c7 | grep -E 'app.config|plugins/|src/features/studio'` → no match.
- Post-commit tree integrity: `git diff --stat HEAD` empty at review start; status showed only A02's in-flight edits + the 2 untracked discovery dirs. Both A02 commits are separate, later, and file-disjoint (§0).

## §2 Item 2 — the SQL, line by line: **VERIFIED-EXEC — additive, REVOKE-only, in-scope**

Full read of `0062_least_privilege_direct_dml.sql`. Executable body is exactly nine statements in one `BEGIN;…COMMIT;`:

```
REVOKE SELECT,INSERT,UPDATE,DELETE ON public.answer_options      FROM authenticated;
REVOKE SELECT,INSERT,UPDATE,DELETE ON public.final_answers       FROM authenticated;
REVOKE SELECT,INSERT,UPDATE,DELETE ON public.practice_answers    FROM authenticated;
REVOKE SELECT,INSERT,UPDATE,DELETE ON public.practice_attempts   FROM authenticated;
DO $$ IF to_regclass('public.contact_messages') IS NOT NULL THEN EXECUTE
   'REVOKE SELECT,INSERT,UPDATE,DELETE ON public.contact_messages FROM authenticated, anon'; END IF; $$;
REVOKE INSERT,UPDATE,DELETE ON public.final_attempts          FROM authenticated;   -- SELECT kept
REVOKE INSERT,UPDATE,DELETE ON public.mini_project_progress    FROM authenticated;   -- SELECT kept
REVOKE INSERT,UPDATE,DELETE ON public.notifications            FROM authenticated;   -- SELECT kept
```

Checks, each with command:
- **No new GRANT / no DDL / no data change**: `grep -cniE '^(grant|create|alter|drop|delete|insert|update|truncate)' 0062…sql` → 0 hits outside the revoke lines; `REVOKE` count = **9**. `ALTER DEFAULT PRIVILEGES` **absent** (so the Supabase platform defaclrole auto-grant is *not* neutralised — see §6/C4, carried from A02 §5 as a later obligation, correctly not attempted here).
- **Target split matches A02 §5 approved list exactly**: full DML = `answer_options`, `final_answers`, `practice_answers`, `practice_attempts`; `contact_messages` full DML for **authenticated AND anon**, correctly behind `to_regclass` (it is genuinely absent live — §3); SELECT-only conversion = `final_attempts`, `mini_project_progress`, `notifications`. That is **8 tables = the whole approved list, nothing more**.
- **Untouched, verified by name**: `grep -c 'final_answer_options' 0062…sql` → **0** (studio still writes it at `supabaseStudioRepository.ts:443`); **0** of the 14 studio-DML tables; **0** of the 14 student own-row tables (`profiles`, `course_bookmarks`, `lesson_bookmarks`, `lesson_highlights`, `study_plans`, `learning_notes`, `search_history`, `support_requests`, `privacy_requests`, `user_privacy_preferences`, `user_legal_acceptances`, `notification_reads`, `content_reports`, `enrollments`); **0** `service_role`.
- **Table not on the approved list: none.** Every table named in 0062 appears in A02 `14_W1_PRIVILEGE_DEPENDENCY_MAP.md` §5 SAFE-now items 1–4.
- One wording note (not a defect): my brief said "the 27 studio write **tables**". A02's own figure is 27 studio DML **call sites across 14 tables**. 0062 respects both readings.
- Idempotency/safety shape: `REVOKE` on an existing privilege is a no-op; the only hard-fail risk is a missing table, and `contact_messages` — the one table that is actually absent live — is the only one guarded. `answer_options`/`final_answers`/`practice_answers`/`practice_attempts`/`final_attempts`/`mini_project_progress`/`notifications` all exist hosted (§3) ⇒ 0062 cannot abort mid-transaction. `verify-migration-safety.cjs` on 0062 → **exit 0** (71 lines, 0 policies, 0 functions, no new tables).

## §3 Item 3 — independent hosted probes (read-only): **VERIFIED-HOSTED**, and the parity-vs-tightening split is **asymmetric — this matters**

Route: `npx supabase db query --remote --read-only "<sql>" -o json`, ref masked. Query shape: `select r.relname, pg_get_userbyid(a.grantee)::text g, string_agg(DISTINCT a.privilege_type, ',') from pg_class r, aclexplode(coalesce(r.relacl,'{}'::aclitem[])) a where r.relnamespace='public'::regnamespace and r.relname in (…) group by 1,2;`

| table | hosted-observed (my query) | repo-inferred (migration SQL) | so 0062 is… |
|---|---|---|---|
| `answer_options` | **no `anon`/`authenticated` rows at all** — DML already absent | 0015 granted S/I/U/D to authenticated | **PARITY ONLY** (no live change) |
| `final_answers` | `authenticated` holds INSERT/UPDATE/DELETE/SELECT | 0015 grant | **LIVE TIGHTENING** |
| `practice_answers` | `authenticated` holds INSERT/UPDATE/DELETE/SELECT | 0015 grant | **LIVE TIGHTENING** |
| `practice_attempts` | `authenticated` holds INSERT/UPDATE/DELETE/SELECT | 0015 grant | **LIVE TIGHTENING** |
| `final_attempts` | `authenticated` holds INSERT/UPDATE/DELETE (+SELECT) | 0015 grant | **LIVE TIGHTENING** (3 of 4) |
| `mini_project_progress` | `authenticated` holds INSERT/UPDATE/DELETE (+SELECT) | 0015 grant | **LIVE TIGHTENING** (3 of 4) |
| `notifications` | `authenticated` holds INSERT/UPDATE/DELETE (+SELECT) | 0004/0021 | **LIVE TIGHTENING** (3 of 4) |
| `contact_messages` | **absent** (`to_regclass` → null) | 0004:308/309 grant | **NO-OP live**; guard is *required*, not cosmetic ✓ |

- Batch really is un-applied: `select count(*), max(version) from supabase_migrations.schema_migrations` → **30 rows, max `20261206132044`** ⇒ neither 0061 (`20261214090001`) nor 0062 has a ledger row; consistent with A03's 0051 parity finding (0051 has **no** row).
- Ruling on the distinction the brief asked for: **A03's "least-privilege gap closes" is true for 6 of 8 tables as a live effect and only as ledger parity for the other 2 (`answer_options` parity, `contact_messages` no-op).** Describing all eight as "hosted hardening" would overstate. 0062's headline must be read as *"7 real live revokes + 1 parity + 1 no-op"*, and none of it is in force until an approved hosted write.

## §4 Item 4 — red→green integrity of the audit guard: **PARTIAL (green VERIFIED-EXEC; red VERIFIED-ARTIFACT, NOT reproducible by me)**

- **Green, by me:** re-ran the audit with my own report path (`BEUN_AUDIT_REPORT=…`) so A03's frozen `artifacts/verification/hosted-migration-manifest/fresh-install-audit.json` (mtime 16:36) stayed untouched → **exit 0, "20 checks PASS"**; corroborates A03's `.argon/w1/audit-green2.log` and the 17→20 claim (checks 18–20 added at `:506+`). `node scripts/db/verify-migration-safety.cjs supabase/migrations/0062_least_privilege_direct_dml.sql` → **exit 0**.
- **Red direction, two-sided, proven by artifact:** A03 captured two failing runs whose failure lines and script offsets match the committed code byte-for-byte:
  - `audit-red.log` → `FAIL … table missing from replay: contact_messages` (assert at `:520`)
  - `audit-red2.log` → `FAIL 0062 full DML revoke and SELECT-only conversion hold on grants - final_answers: authenticated keeps direct DML after 0062` (assert at `:525`; message string `:525`)
  So the guard is not merely "green because it asserts nothing": it demonstrably fails when the revoke is missing **and** when a SELECT-only table loses SELECT.
- **Honest limit:** I **cannot reproduce the red direction myself**. The documented switch is `BEUN_SKIP_0061` (`test-migration-security-audit.cjs:15`, `:34`) and there is **no `BEUN_SKIP_0062` equivalent**; the 0062 checks (:506+) sit outside any skip branch, so forcing red would require editing a file I do not own. Per directive: **the red-direction is attested-by-artifact, unverifiable-by-execution here.** Register row **V19-54**.
- Secondary gap: `BEUN_AUDIT_REPORT` defaults into `artifacts/…` — running the audit without the override **rewrites a tracked artifact** (a latent ownership trap for every future wave; report-only).

## §5 Item 5 — contract test + totals: **VERIFIED-EXEC for the test, CORRECTED for the suite count**

Per directive I did **not** re-run the full suite. I read A03's log and did independent set arithmetic:
- Contract test is genuinely **4/4**: `.argon/w1/jest-green.log` (1.745 s) and the file has exactly 4 `it(` blocks; assertions are real static-TEXT contracts (single BEGIN/COMMIT; no GRANT/DROP/TRUNCATE/ALTER DEFAULT PRIVILEGES/`DELETE FROM`; the 4-table full-DML list; the 3-table I/U/D-only list; `final_answer_options` neither revoked nor granted).
- **Arithmetic closed by set-diff** (my `--listTests` at `b0367c7`+A02 edits vs `.argon/w0/suite-paths.txt` vs A03's `.argon/w1/jest-full.log`): `w0=132 · w1log=133 · current=134`, **0 duplicates**, **0 dropped**, **0 renamed**, `log-not-collected: none`, `collect-not-log: __tests__/config/network-security-config.test.ts` (A02's `5856e72` file, added *after* `b0367c7` ⇒ FOREIGN, not a W1 item).
  ⇒ **133 = 132 + 1 (the new contract suite)**; **812 = 808 + 4** exactly; the "+1 suite / +4 tests" pair is the correct durable figure, **not "132 unchanged"**. Current quotable collection at HEAD `f0efdee` = **134**.
- Caveat kept honest: Jest's `--silent` log carries only suite names, not per-suite test counts, so "nothing silently lost tests inside an existing suite" rests on the **total** arithmetic (812 − 808 = 4 = exactly the new file's tests) rather than a per-suite census. Consistent, but artifact-level, not exhaustive.
- `eslint . --max-warnings=0` on the tree including A02's in-flight files → **exit 0, 0 bytes** (background run; A03's own `.argon/w1/eslint.log` is likewise 0 bytes but records no exit code — same D2 gap from W0, still unfixed → V19-56).

## §6 Item 6 — rollout-package honesty: **VERIFIED with 4 blockers + 1 new one**

- 0062 row = **step 29**, staged key **`20261214090002`**, mode **DIRECT_SQL + LEDGER_INSERT** — present, and internally consistent with §2 (REVOKE-only, ledger-only insert, no DDL re-run needed).
- 0051 handled as a **ledger-only** row: `INSERT INTO supabase_migrations.schema_migrations (version,name) VALUES ('20261212090015',…) ON CONFLICT DO NOTHING` — correct: closes parity without re-applying DDL.
- Drift declared honestly: "the frozen P02 list above stays a **28-step artifact**; with 0062 the pending live batch is **29 steps**… Counts were not edited to agree." ✓ No hand-edit of any frozen file under `artifacts/` — verified: `git show --name-only b0367c7 | grep '^artifacts/'` → **none**, and `fresh-install-audit.json` mtime stayed 16:36 through my own run because I redirected the report path.
- **B1 — stale numbers inside the same file A03 edited**: `:98` `Tally: CLI 3 | DIRECT_SQL+LEDGER_INSERT 24 | NOT_APPLICABLE 46 (total 73)` vs **75** files on disk (0001–0062, 0036 skipped, + legacy/web-prefixed + timestamped); `:151` "17 checks PASS" (now 20); `:206` "28 steps; NOTHING executed". A03 flagged the counts; the 73-vs-75 class is the one already noted as self-contradiction. → **V19-53**.
- **B2 — at `b0367c7` the "29 steps" claim was prose-only and NOT producible by the frozen tooling.** `scripts/db/prepare-atomic-preview.cjs:11` `keys` array = **28 entries, last `0061`**; `scripts/db/stage-hosted-batch.cjs:21` `entries` array ends at `['0061','20261214090001',…]`; `grep -c 0062` in `prepare-atomic-preview.cjs`, `stage-hosted-batch.cjs`, `gen-rollout-manifest.cjs` → **0 / 0 / 0**; `grep -c 20261214090002` repo-wide in `scripts/` → **0**. Because staging resolves files by `key + '_'` prefix, **0062 could not enter a staged batch**.
  **Re-check while writing this document (tree moved under me):** the fix is being landed right now by another agent — uncommitted `M scripts/db/prepare-atomic-preview.cjs` (+55/−22, now 1× `0062`) and `M scripts/db/gen-rollout-manifest.cjs` (+223/−110, now 9× `0062`, 3× `20261214090002`) — but **`stage-hosted-batch.cjs` still has 0 references to 0062**, so the batch builder remains the one unpatched link and the 29-step batch is still not producible. → **V19-58** (residual scoped to `stage-hosted-batch.cjs`).
- **B3 — regeneration already in flight, by someone else**: `scripts/db/gen-rollout-manifest.cjs` is Modified (+223/−110 vs HEAD) and `scripts/db/test-gen-rollout-manifest.cjs` is new/untracked. I deliberately did **not** run the generator (it rewrites tracked `supabase/ROLLOUT_MANIFEST.md`). Acceptance of B1 therefore belongs to *that* wave, not to `b0367c7`.
- **B4 — escape hatch unenforced**: the A02 §5 obligation to neutralise `ALTER DEFAULT PRIVILEGES` (else a revoke is silently re-granted for future tables) has no 0062 statement and no register-visible gate; plus the allowlist keeps a stale `enrollments` entry. → **V19-55**.

## §7 Item 7 — the new finding (`questions`, `lesson_assets`, `media_assets`): **VERIFIED — zero mobile DML callers; two live mobile READ callers; correctly excluded from 0062**

A03 claims these keep authenticated writes inherited from the web baseline with no mobile caller. I checked the claim myself **including the string-literal table args Graphify under-reports** (A02's own "Correction to graph"):
- Direct client form `from('x')` / `table('x')` / `.insert/.update/.delete/.upsert` and the loose wrappers `loose('x',…)` / `looseRows('x',…)` over `src/` + `plugins/` + `app/`: **0 DML call sites** for all three. (`grep -rnE "(from|loose|looseRows)\(['\`](questions|lesson_assets|media_assets)" src` → DML zero.)
- **But reads exist and are live**, so "unused" would be wrong: `supabaseStudioRepository.ts:1013` counts rows through the dynamic-table helper (`countRows` → `:84`), i.e. `questions` **is** read by mobile, and `supabaseCatalogRepository.ts:1138` reads `lesson_assets`.
- **Independent live-hosted probe found a real gap the 0062 discussion did not:** hosted `questions` `relacl` grants `authenticated` INSERT/UPDATE/DELETE **without SELECT** — while mobile counts rows on it. So an RLS-allowed read can still 42501 at the privilege layer on a non-superuser role path. Repo side: `0020_questions_id_grant.sql:3` grants id/insert; the SELECT class comes from web `202612010002_web_hardening_and_parity.sql:117/136/137` + default privileges. → **V19-52**; needs its own bounded probe/repair, **not** folded into 0062.
- Origin of the writes: web baseline `202612010002:117/137` (repo) plus platform `ALTER DEFAULT PRIVILEGES` auto-grant — i.e. inherited, not mobile-designed. Consistent with A03's framing.
- **RULING: they belong in a LATER migration, and must NOT be in 0062.** 0062 correctly excludes them. Before any revoke: (a) prove the sibling **web repository** has no writer for these three tables (it is the only known consumer of the web-baseline grants); (b) resolve `questions` SELECT first so a revoke cannot break a working read path; (c) then a follow-up migration revokes the DML and, critically, neutralises the default-privilege auto-grant or the revoke will be silently re-created. The audit's standing-rule `pendingWebReview = {'questions','lesson_assets','media_assets'}` with the comment "This set may only shrink" is the right mechanism — leave it as a gate, don't delete it. → **V19-51**.

## §8 Item 8 — conditions (blocking order)

| # | condition | owner | blocks |
|---|---|---|---|
| C1 | Do **not** apply 0062: live effect BY DESIGN unproven; ledger max is `20261206132044`, batch un-applied. Hosted **write** approval + a post-apply re-probe of the 8 `relacl` rows is the only thing that converts §3 into remediation | A00 approval | W1 close-out |
| C2 | Extend the two hardcoded lists (`prepare-atomic-preview.cjs:11`, `stage-hosted-batch.cjs:21`) with `['0062','20261214090002',…]`, then **regenerate** the package and reconcile the stale tallies (73→75, 24→25, 28→29, 17→20) in one scripted pass — never by hand-editing `artifacts/` | A03 | staging, V19-53/58 |
| C3 | Add a documented `BEUN_SKIP_0062` (or restructure so checks 18–20 can be toggled) so the red direction is reproducible by a third party, not only attested by log | owner of `test-migration-security-audit.cjs` | V19-54 |
| C4 | Neutralise `ALTER DEFAULT PRIVILEGES` for the revoked tables, and drop the stale `enrollments` entry from the 28-entry allowlist | A03 | V19-55 |
| C5 | Resolve hosted `questions` authenticated **SELECT** gap before touching its DML; then schedule the three `pendingWebReview` tables behind the web-consumer probe | A02+A03 | V19-51/52 |
| C6 | Emit `*.done` exit-code artifacts for tsc/eslint in every wave (W0 D2 still unfixed) | wave owner | V19-56 |
| C7 | Correct the two narrative premises where they are recorded: **133 suites / 812 tests at `b0367c7`** (134 collected at `f0efdee`), and "no FOREIGN_IN_FLIGHT tsc redness exists" | docs only | — |

**Not a condition, explicitly cleared:** no evidence of scope creep in the SQL, no unapproved table, no destructive statement, no frozen-artifact hand-edit, no client breakage predicted from §2/§3 (the 6 tightening tables have 0 mobile DML callers; the 3 SELECT-retained tables keep `assessment:414/518/533`, `studentExtras:308/380`, `learningInsightsRepository:79`). **No P0/P1.**

## §9 What I did NOT verify (no claim implied)

Applied/queued state of 0062 (no hosted write); per-suite test counts (not in Jest's silent log); A03's skill-invocation ordering (transcript-level, not credited); A03's `tsc`/`eslint` runs' original tree state (only my re-runs are attested); the runtime model binding; any credit/billing figure; the regenerated rollout package (in flight, §6/B3); PostgREST-layer behaviour of the revokes (only `pg_class.relacl` observed, not `has_table_privilege` through the API role).

## §10 Cost actually spent (local, free)

2 × full `tsc --noEmit` (~30 s each, exit 0 both), 1 × full `eslint . --max-warnings=0` (~100 s, exit 0), 1 × security audit re-run with redirected report (~45 s, exit 0), 1 × `verify-migration-safety.cjs`, 1 × isolated contract-test run (1.745 s — already in A03's log, kept for independence), 2 × `jest --listTests` (seconds, **non-executing**), ~20 grep/find/git reads, **3 read-only hosted catalog probes**. **Full Jest suite NOT re-run** (≈143 s of suite CPU deliberately not repeated, per directive). Zero writes outside the two files I own; `git diff --stat HEAD` shows only the other agent's in-flight generator.

*End of 16_W1_ACCEPTANCE.md — A04, 2026-12-14.*
