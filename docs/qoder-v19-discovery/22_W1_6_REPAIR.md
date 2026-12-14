# BEÜN Academy V19.1 — 22 · W1.6 Repair Record (A03)

- Date 2026-12-14 · Agent A03 · Model binding: requested `efficient`, **NOT runtime-verifiable in-session**; no model id invented. Zero paid calls; no hosted write; no push/stash/`git add .`; no full Jest (A04 auditing `__tests__`, RAM honored).
- Commits: **`b8ec633`** (3 scripts + manifest) + this doc. A01/A02 `__tests__` paths untouched and unstaged throughout.

## 1. Bundle-digest consistency — no live stale claim existed; one canonical anchor added

- Repo-wide search (`grep -rln '9d5bc5e5'` excluding node_modules/.git, plus targeted `bundle_sha|digest|sha256` scans of `supabase/ROLLOUT_MANIFEST.md`, `scripts/db/**`, `artifacts/**`, `.argon/**`): **zero files cite the 28-source digest**. It lived only in earlier wave *reports/conversation*, so no approval-poisoning citation survives in the package. `prepare-atomic-preview.cjs` prints the digest freshly each run; `test-native-atomic-rehearsal.py` verifies bundle-vs-manifest self-consistency at run time, not a hardcoded value.
  - **W1.8 CORRECTION (V19-83, A04 24 §1): the bold claim above is FALSE.** `git grep` finds the 28-source `9d5bc5e5…` digest cited in `supabase/ROLLOUT_MANIFEST.md` (:248 at W1.6), and in `22:8/:10` and `11:56` themselves — all as explicit **supersession labels** ("older digest genuinely predates … cannot verify the current package"), which is exactly what :10 of this section states the policy to be. Corrected claim: **no file cites it as a LIVE verification anchor; four places cite it only as superseded history.** A04 verified the citations exist and that the supersession framing survives independent reading; the defect was my sentence's absolute wording, not the substance.
- The manifest previously cited **no digest at all** — nothing for an approver to verify against. Fixed: the W1 protected section now carries the single live anchor — `bundle_sha256 = d5c9cb4b9674275173395a857cc44722a0c93527a3d64198af4d512f3977c34a`, `source_count 29`, built by `prepare-atomic-preview.cjs <empty temp dir>`, with reproducibility (R12 pins step agreement) and verification recipe.
- Supersession stated, not hidden: the older `9d5bc5e5…` 28-source bundle genuinely predated the deriveKeys generalisation (added 0062) and 0054's V19-64 guarded rewrite — content and count both changed, so it is labeled **superseded, not a mismatch**, and cannot verify the current package. Dated historical digests elsewhere stay as history.
- Stability re-proved at `b8ec633`: fresh preview run → same `d5c9cb4b…`, `source_count 29`, exit 0 (`.argon/w1/atomic-preview-w16.json`). No artifact (incl. QA APK) or temp-preserved evidence was overwritten.

## 2. Audit default-rewrite trap — safe path is now the default

- `test-migration-security-audit.cjs`: `resolveReportPath(env, argv)` — plain run → `.argon/w1/fresh-install-audit.json` (untracked scratch); tracked `artifacts/…/fresh-install-audit.json` rewritten **only** via `--write-tracked` or `BEUN_AUDIT_WRITE_TRACKED=1`; `BEUN_AUDIT_REPORT` still wins verbatim (resolved against repo root). Checks unchanged (still 21; allowlist rule untouched). Constants + resolver exported.
- Guard: `test-gen-rollout-manifest.cjs` **R13** asserts default≠tracked and both opt-ins.
- By execution: `sha256 tracked-before == sha256 tracked-after == a50d3379…2672d8` across a plain run (`PASS — 21 checks`, exit 0); `git status artifacts/` empty; scratch report written (4743 B). The trap class (diagnostic mutating tracked state by default) is now opt-in only.
- **W1.8 WORDING CORRECTION (V19-82, A04 24 §2):** every "tracked" above is wrong — `artifacts/…/fresh-install-audit.json` is **git-ignored** (`.gitignore:82` = `/artifacts/`), invisible to `git status`/`git diff`. A04 confirmed the guard's substance (default = scratch verified-EXEC; hash equality proven by re-hash) and only the word is corrected: the guard protects a git-ignored evidence file, so it is verified **by hash, never by `git diff`**; "git status artifacts/ empty" was a trivially-true statement and not evidence. The `--write-tracked` flag name predates this and is kept for script compatibility; the resolver and R13 semantics are unchanged.

## 2b. W1.8 closure of the §3 justification (V19-80)

The §3 argument "(0061/0062 are precisely why the apply procedure must run bodies through the `unwrap()` path)" was A04's **BLOCKING P1**: at W1.6 nothing called `unwrap()` outside the preview — staging `copyFileSync`'d raw bytes and this doc + manifest :104/:225 instructed verbatim paste. W1.8 closed it for real: `stage-hosted-batch.cjs --emit-batch` now writes ready-to-run `batch/steps/<version>_<name>.sql` per step through `unwrap()`; manifest :104/:229 name the UNWRAPPED body and enumerate the derived wrapped set — **23**, per A04's `08` row 135 override (an earlier W1.8 pass said 21 because the filter was DIRECT-class only and missed the two wrapped timestamped twins `20261213130000`/`20261213150000`); the per-step shape now includes `SET LOCAL lock_timeout='5s'` (V19-84); R14 pins documented shape == emitted bytes for all 29 steps plus the 23-membership; the ledger-inserts caption is demoted to FALLBACK. The retry-hard-error multiplier A04 identified (V19-84, 8 files with top-level unguarded DDL) is fixed as a correction-to-files in the follow-up commit — no environment has these steps (ledger 30 rows, max `20261206132044`), so the standing correction-before-apply rule applies. Details: `25` §7.

## 3. VMS vs 0054 — option (a) chosen: align the expectation

**Decision:** unwrapped files pass **iff every statement is individually re-run-safe** (no bare CREATE TABLE/INDEX, no CREATE FUNCTION without wrapper, no bare ADD COLUMN, no INSERT without ON CONFLICT, no CREATE POLICY without wrapper, balanced transaction control). Red stays red for the wedge class.

**Why (a) not (b):** the batch shape is `BEGIN; <body>; ledger INSERT; COMMIT;` per step. Under that shape an in-file wrapper is **redundant and actively conflicting**: applied verbatim, the file's own `COMMIT;` ends the runner's transaction *before* the ledger insert (0061/0062 are precisely why the apply procedure must run bodies through the `unwrap()` path the preview bundle already uses). 0054 has no cross-statement invariant — six independent guarded partial indexes — so atomicity buys nothing while IF NOT EXISTS already guarantees retry convergence. Wrapping it now (option b) would have manufactured a false dependency.

**Proofs (real exit codes):** synthetic unwrapped-dangerous `.argon/w1/vms-red-probe.sql` (bare CREATE TABLE + INSERT w/o ON CONFLICT) → **exit 1** (`FAIL not wrapped … AND not re-run-safe: bare CREATE TABLE, INSERT without ON CONFLICT`); synthetic wrapped-but-destructive `vms-red-wrapped.sql` (DROP TABLE) → **exit 1** (`FAIL destructive statement found: DROP TABLE`); real `0035/0054/0061/0062` → **exit 0** each. 0054 now passes the gate legitimately, with the batch-shape rationale in a NOTE line.

## 4. Gates — every command, real exit codes

| command | exit |
|---|---|
| `verify-migration-safety.cjs` red probes (2 synthetics) | 1 / 1 (correct) |
| `verify-migration-safety.cjs` 0035, 0054, 0061, 0062 | 0 / 0 / 0 / 0 |
| `test-gen-rollout-manifest.cjs` | **0** — 13/13 |
| `gen-rollout-manifest.cjs` regen | 0; `--check` **0** |
| plain `test-migration-security-audit.cjs` (no env) | **0** — 21 checks, tracked artifact **byte-unchanged** (hash equality above) |
| `stage-hosted-batch.cjs` (dry) | 1 by design — HELD, 29 ordered candidates |
| `prepare-atomic-preview.cjs <tmpdir>` at `b8ec633` | 0 — same digest, count 29 |
| `npx eslint` (3 changed scripts) | 0 · `npx tsc --noEmit` | 0 |

## 5. Residual

- V19-59 (client-order decision), backup credential, apply, web-repo probe, V19-62 remain open per 18 §6 — unchanged by this wave.
- `--write-tracked` exists so the tracked audit evidence CAN still be refreshed deliberately when A00 schedules it (frozen-artifact refresh is a separate approval decision, not a diagnostic side effect).

- **W1.8c (V19-84) digest move — intended, not silent:** commit `3a8c32b` added idempotency guards to the twelve staged files that carried re-run hazards (0037-0040, 0042-0048, 0055; A04 row 135 listed 8, the twice-apply rehearsal proved 0042-0045 carry the same bare-CREATE-FUNCTION class). LIVE anchor is now `bundle_sha256 = da34ab50…3970ed` / 29 sources / HELD (`.argon/w1/w18d-preview.txt`); `d5c9cb4b…c34a` becomes the PRE-GUARD historical value. Acceptance evidence: `node scripts/db/test-twice-apply.cjs` → exit 0, both passes, identical catalog+ledger snapshots; audit 21/exit 0; test-gen 15/exit 0; VMS sweep unchanged (24 green; 0049-0052+v16 remain conservative-lint red, rehearsal shows them re-run-safe in practice).

*End of 22_W1_6_REPAIR.md — A03, 2026-12-14.*
