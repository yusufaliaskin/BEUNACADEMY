# BEÜN Academy V19.1 — 25 · W1.7 Document Supersession Record (A03)

- Date 2026-12-14 · Agent A03 · Model binding: requested `efficient`, **NOT runtime-verifiable in-session**; no model id invented. Docs-only sweep: zero source/script/migration/artifact edits, zero hosted connection, no full Jest, no Gradle, no push, no `git add .`, no nested agents. A04's independent W1.6 acceptance is NOT pre-accepted here.
- Mid-sweep tree motion (disclosed, not suppressed): HEAD moved `4992663 → 9d1f193` — `9d1f193` is A01's T3 screen commit (`git log 4992663..HEAD` = exactly one commit; `git diff 4992663..HEAD -- supabase/migrations scripts/db supabase/ROLLOUT_MANIFEST.md` = empty → staged bundle content untouched). The working tree is clean of others' uncommitted edits at commit time; the three previously-dirty A01 paths landed in `9d1f193` and are NOT in my commit.
- Version-control note: `11_MASTER_HANDOFF.md` and `05_DATABASE_AND_MIGRATIONS.md` were **untracked** discovery docs; this commit is their first tracking (additive; rollback = `git rm --cached` equivalent, content preserved).

## 1. Annotations written (file:line after-edit; originals kept verbatim, none deleted/reordered)

`docs/qoder-v19-discovery/11_MASTER_HANDOFF.md`:

| after-line | target (original line) | annotation |
|---|---|---|
| 26 | §2 DB scale (25) | 74→**75** files (0001–0062), derived tally + `--check` command; destructive-DDL conclusion still stands |
| 43 | §3 item 11 (41) | **REFUTED** "129 comparable / 132 miscount"; revision-pair rule V19-57; provable pairs 132/808 and 134(2 skipped)/836; batch 28→29 + R12 cross-check |
| 50 | §4 W0 (47) | W0 ran → 132 suites / 808 tests, exit 0, log cite |
| 53-58 | §4 W1 (49) — the dangerous one | DO-NOT-EXECUTE revoke instruction (allowlist enforcement instead; 0051 untouched; V19-01 parity/hardening ≠ live exposure); regex fixed at derivation (`:125`); live anchors 29==29==29 / `d5c9cb4b…c34a` with producing command each; digest-is-anchor caveat; supersession of `f7354f24…`, `bb68eb3`, `17 checks`; P5 resolved / step 19 no longer UNKNOWN / VMS option (a); standing rules that REMAIN valid listed |
| 66-71 | §4 W2 (51-56) | T1 DONE(`f0efdee`:37/:111), T2 DONE(`f0efdee`+`5ef3000`:271/:43-50/:308-333), T3 PARTIAL (`9d1f193` — onError/alert/per-row-resend present; reconcile UI, hint-replacement, toggleStatus pending absent; defer-order unclaimed), T4 OPEN (fixtures `:21` still `email text UNIQUE`) |
| 73 | §4 W3 (58) | premise dead: null result, cold-cache/gate cost (11.07×), contention≠W0, V19-71 isolated-runs rule, V19-70 `--maxWorkers` unsettled; RNTL sentence stays valid |
| 92 | §4 W9 (76) | 28→29 steps, bundle anchor pointer |
| 129 | §7 approval (112) | "22/28 + 1 UNKNOWN" split superseded → 29, 0 UNKNOWN/FAIL/review; quote from live manifest, not this sentence |

`docs/qoder-v19-discovery/05_DATABASE_AND_MIGRATIONS.md` — top banner only (lines 3-8): flags `:3` HEAD snapshot, `:63-64` "27 checksums / f7354f24 / DEFECT RE-CONFIRMED at gen:172" now **false**, old regex/28/17-checks values, and the same revoke **DO-NOT-EXECUTE**. No body edits.

## 2. Verification commands, real exit codes (this session, HEAD `9d1f193` unless noted)

| command | exit | evidence |
|---|---|---|
| `node scripts/db/gen-rollout-manifest.cjs --check` | **0** | committed manifest == derived (checked earlier at `4992663`; my paths unchanged since) |
| `node scripts/db/prepare-atomic-preview.cjs <fresh tmp>` | **0** | `source_count 29`, `commit 9d1f193…`, digest `d5c9cb4b9674275173395a857cc44722a0c93527a3d64198af4d512f3977c34a` (`.argon/w1/atomic-preview-w17b.txt`) — identical digest at `b8ec633`/`4992663`/`9d1f193` |
| `node scripts/db/stage-hosted-batch.cjs` | 1 by design | HELD, 29 ordered candidates (earlier this wave at `4992663`) |
| `node scripts/db/test-gen-rollout-manifest.cjs` | **0** | 13/13 (re-runs clean each wave since `b8ec633`) |
| `node scripts/db/test-migration-security-audit.cjs` (plain) | **0** | 21 checks, scratch-only, git-ignored evidence file byte-unchanged (`a50d3379…` — V19-82 wording fix: `/artifacts/` is git-ignored per `.gitignore:82`; verified by HASH, not `git diff`) |
| `node scripts/db/verify-migration-safety.cjs` 0035/0054/0061/0062 | 0/0/0/0 | plus two synthetic red probes exit 1 (22 §3) |
| git forensics batch (`log`, `diff --name-only`, `show --stat`) | 0 | one foreign commit; none of my paths |

All exit codes captured without pipes masking the gate status (separate redirections; earlier pipe-masking incident re-avoided deliberately).

## 3. Refuted claims written into the docs (explicit)

1. **"129 repo-wide Jest files is the comparable figure; the matrix's 132 counted 4 non-Jest native helpers; only 787 needs re-attestation"** — FALSE. The W0 re-attestation itself shows Jest collected **132 suites / 808 tests** (`.argon/w0/jest-baseline.log:138-139`, exit 0). 132 was never a miscount; the suite count drifted just like the test count. A00's dispatch restated this claim; corrected version written per instruction.
2. **05 `:64` "DEFECT RE-CONFIRMED IN SOURCE at gen-rollout-manifest.cjs:172"** — no longer true since `c1b1af0`; generalized `PENDING_NUMERIC_RE` at `:125`.
3. **11 line-49 "regenerating today silently reclassifies 0061 and destroys the f61fcf7 audit note"** — was true at writing; the repair (protected sections + R8 fixed-point + R12 cross-check) executed and the destroy-class failure is closed; annotated as history.
4. **11 W2 preamble "the delivery outcome never reaches the row"** — stale since `f0efdee`; superseded by file-verified T1–T4 statuses.
5. **11 W3 "Cause: unbounded workers × cold barrel transform (jest.config.js)"** — refuted by A01/A04 W3 documents (null result; cold-cache gate-invocation cost; contention wrong word for W0).

## 4. Claims I could NOT establish and therefore did not write as fact

- `useManagedCourses` defer-ordering in T3 (no inspection-grade evidence either way).
- The literal V19-70 row body beyond its title (register `08:116` truncated in grep; only the title-level ruling "not settled either way" quoted; the ~4.9 GB figure is cited from `21:43` as an *unmeasured extrapolation*, as A04 wrote it).
- 11 §2 function/trigger/index counts (196/54/109) — not re-measured this wave; left unannotated, covered by the general "counts are per-HEAD" rule in §3-item-11's annotation.

## 5. Remaining misleading content (out of scope or deliberately untouched)

- 11 §4 W0 line 47 "+8 tests" parenthetical — harmless dated framing, annotated adjacent.
- 05 body (all sections) — pre-P5 analysis preserved; banner governs.
- `12_W0_BASELINE.md` / `15_W3_RENDER_PERF_ANALYSIS.md` per-suite duration table (flagged by V19-71 itself; A04/A01 own those docs).
- Anything in `08_COMPLETE_GAP_REGISTER.md` — A04-owned, read-only here.
- `git log`-era claims inside fenced ROLLOUT_MANIFEST hand-appended sections were NOT edited (protected, dated-history rule from W1.5/W1.6).

## 6. Rollback

Revert commit of these three docs (`git revert <sha>`), or delete the `> [ANNOTATED/SUPERSEDED…@W1.7]` blocks / 05 banner lines 3-8 to restore pre-sweep text verbatim.

## 7. W1.8 addendum (same agent, later turn — A04 acceptance `24` processed)

- **W1.7 near-miss disclosure:** during the W1.7 sweep one parallel `Edit` on `11:25` accidentally dropped the "Destructive-DDL grep … not at risk." sentence (old_string carried it, new_string did not). Caught in the same session by follow-up inspection, the full original sentence was restored before `3d661a2`; committed content verified intact. Recorded here because the sweep's rule was "no deletions" and honesty requires noting the transient violation even though the committed bytes are correct.
- **Wrapped-step count: 23, after one W1.8 self-correction.** `24` §4's remedy said "16" (uppercase-only scan). The first W1.8 pass derived **21** — right case rule, wrong scope: it filtered `DIRECT_SQL+LEDGER_INSERT` rows, silently omitting the two wrapped timestamped twins `20261213130000`/`20261213150000`. A04's `08` row 135 override (V19-84) and a direct check of all 29 staged sources prove **23 = 16 uppercase (0037-0048, 0058, 0059, 0061, 0062) + 7 lowercase (0053, 0055, 0056, 0057, 0060, 20261213130000, 20261213150000)**; unwrapped = 0049, 0050, 0051, 0052, v16, 0054. The generator now derives the list from REAL batch membership (`stage.allEntries()`, lazy require) in apply order — a class filter can never understate it again (R14 pins length+membership). `unwrap()` itself is case-insensitive (`prepare-atomic-preview.cjs:62-64`), so the preview bundle always saw all 23; the blind spot was VMS's uppercase counts and my class filter, NOT the bundle.
- **V19-81 judgement (A00's reading CONFIRMED, verified from source):** the `delete from public.course_likes` in `20261213150000_hosted_only_parity_backfill.sql` sits at `:86` **inside** the `api_set_course_like` `$function$` body (`:76` `begin` … `:92` `$function$`) — call-time RPC logic, not a migration data delete; not V19-64's class. The `create table public.course_likes (` at `:51` is inside a guarded DO block. Consequently VMS now scans apply-time text only (deferred function bodies removed; DO bodies kept). **Separate real finding, migration-owner action needed (out of A03 scope):** `0055_support_request_idempotency.sql:32` `create unique index ux_support_requests_user_request_key` is **bare** (no `IF NOT EXISTS`) — under the batch shape the step is atomic so retry converges (whole transaction rolls back, index never half-exists), but a re-run outside that wrapper errors; acceptable for the single approval-gated batch, flag it if 0055 is ever re-applied standalone.
- **New residual (hosted-only drift):** no migration in `supabase/migrations/**` creates `public.course_revisions` — 0016 already FK-indexes it, so it predates the chain (same class as the 20261213150000 backfill). VMS's 0047 flag was misclassified (FK clause `REFERENCES t(col)` parsed as a call — fixed); the drift fact stands and belongs to whoever owns schema parity, not to this gate.
- W1.8 gates, digest status (`d5c9cb4b…c34a` UNCHANGED at `b411c39`, 29/HELD) and per-file VMS exit codes: `.argon/w1/w18.done`.

- W1.8c supersedes the LIVE digest in every W1 row above: `d5c9cb4b…c34a` was correct through `b411c39` (pre-guard); from `3a8c32b` the LIVE anchor is `da34ab50…3970ed` (V19-84 guards changed staged bytes by design; rows quoting the old value at the old commits remain accurate history).

*End of 25_W1_7_DOC_SUPERSESSION.md — A03, 2026-12-14.*
