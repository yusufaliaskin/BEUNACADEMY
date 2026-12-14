# BEÜN Academy V19.1 — 20 · W1.5 Rollout-Package Repair (A03)

- Date 2026-12-14 · Agent A03 · Model binding: requested `efficient`, **NOT runtime-verifiable in-session**; no model id invented. Zero paid API/LLM calls; hosted = read-only SELECT only, ref masked `<ref>`, no key printed.
- Work order: `18_W1_4_ROLLOUT_ACCEPTANCE.md` (A04) — four register items V19-64/65/66/67 + V19-60 digest closure. Base: `d08d9cf`. Result: **`c1b1af0`** (4 files: generator, contract test, `0054`, `ROLLOUT_MANIFEST.md`) + this doc.
- Ownership respected: nothing staged under `src/**`, `plugins/**`, `__tests__/**` (A01's uncommitted `instructor-invitation-ui.test.tsx` and the contract-usage test stayed unstaged), `app.config.ts`, `package.json`, `artifacts/**`. No stash, no push, no hosted write. No full Jest, no real-PG replay.

## 1. V19-66 — transactional case-sensitivity (FIXED)

`gen-rollout-manifest.cjs:103` was `/^\s*begin\s*;/m && /commit\s*;/m` (no `i`): 0061 (uppercase `BEGIN;` at char 679) and 0062 (uppercase block, 9 statements) published as **non-transactional** while 0060's lowercase `begin;` read `true`. Fix at the derivation, not the output:

- New exported predicate `isTransactional(raw)` with `/im` on both patterns; `analyze()` uses it.
- R11 fixture added (`test-gen-rollout-manifest.cjs`): synthetic uppercase/mixed/`BEGIN;`-without-`COMMIT;` cases + real-file assertions `analyze(0060/0061/0062).transactional === true`. Class cannot regress to case-sensitive.
- Proof after regeneration: derived table rows for 0061 (`:80`) and 0062 (`:81`) both read `yes` in the transactional column; suite **12/12 PASS exit 0**.

## 2. V19-67 + V19-62 clause — protected-block prose (CORRECTED in place)

Because `extractProtected` is fenced, these were direct edits to `supabase/ROLLOUT_MANIFEST.md` (prefix match on the `## W1 hand-appended entries (2026-12-14, A03` heading keeps protection intact):

- **W1 step-count bullet** no longer claims regeneration is `DEFERRED`, that the regex matches neither 0061 nor 0062, that DEPS/MODES are missing, or that the tally prints 73 vs 75 — all four sub-claims were false since W1.2–W1.4. Replaced with the actual derived state (generic `/^00(?:3[7-9]|[4-9]\d)_/`, derived tail staging, tally 75 = 3 CLI + 26 DIRECT + 46 NA, pending 29, `--check` exit 0, fixed point proven) and a note that no count was hand-edited. Heading tail now reads "tooling since repaired, regeneration executed".
- **V14.2 gate block** sentence "the three new Turkish `safeMessage` literals are gated" replaced with A04's disproof: the extractor regex at `__tests__/frontend/translation-coverage.test.ts:25` is case-sensitive over `label|title|description|placeholder|helperText|message` and `safeMessage` matches none of them; the literals were visible only to the two invite suites. **V19-62** cross-referenced as open, owned by A01 in W6; the coverage test was NOT touched. The dated `PASS - 16 checks` line is kept as annotated history (current figure 21 checks, see §5).

## 3. V19-64 — 0054 idempotency (PROVEN-UNAPPLIED, then corrected in place)

Pre-edit proof (read-only, this session):
- Hosted ledger: `30` rows, max `20261206132044` — unchanged, no 0054-era timestamp present.
- Hosted `pg_indexes`: all six 0054 names → `0` (P5 probe reproduced W1.5-day).
- Local: only hits for the names are `artifacts/verification/hosted-migration-manifest/migration-inventory.json` (declaration parse of the file itself), `05_DATABASE_AND_MIGRATIONS.md` and `18_W1_4_ROLLOUT_ACCEPTANCE.md` (prose). PGlite/real-PG replays apply the pending chain ephemerally — consistent with "not applied anywhere persistent". ⇒ in-place correction of a never-executed file, **not** history rewrite; no file deleted or reordered.

Edit: six statements → `CREATE INDEX IF NOT EXISTS`; header comment records proof basis + that the **frozen preview bundle digest changes**. A retry after mid-file failure can no longer raise `42P07` or wedge step 19; the chosen route follows the brief's IF-NOT-EXISTS option (no in-file transaction block added — per-step atomicity comes from the batch shape `BEGIN; <body>; ledger INSERT; COMMIT;`).

Honesty note (pre-existing, not suppressed): `verify-migration-safety.cjs supabase/migrations/0054...` → **exit 1** ("expected one BEGIN and one COMMIT, got 0/0"). Proven pre-existing: the same gate fails identically on the `d08d9cf` copy (`.argon/w1/0054-at-HEAD.sql`, exit 1) — 0054 predates the wrapper convention. Left as-is deliberately; widening scope was not mandated. Register candidate: align VMS expectation with unwrapped index files or wrap 0054 in a later wave.

## 4. V19-60 — frozen bundle digest (CLOSED by execution)

`node scripts/db/prepare-atomic-preview.cjs <new temp dir>` at commit `c1b1af0`: **exit 0**, `status: HELD`, `source_count: 29`, `bundle_sha256 = d5c9cb4b9674275173395a857cc44722a0c93527a3d64198af4d512f3977c34a` (full JSON: `.argon/w1/atomic-preview-w15.json`). This supersedes the old 28-body bundle because (a) deriveKeys now includes 0062 and (b) 0054's content changed per §3. No artifact under `artifacts/**` was overwritten — the preview writes only a fresh temp directory; the QA APK and frozen batch dir are untouched (`git status artifacts/` empty).

Machine cross-check (new test R12): the committed manifest's P02 section is parsed, range rows expanded, and the reconstructed **28 versions are `assert.deepEqual` against staged steps 1–28** from `stage-hosted-batch.cjs` (total 29; step 29 = `20261214090002` = 0062). Frozen section == real listing, mechanically, every suite run.

## 5. Gates — real exit codes, none suppressed

| command | exit |
|---|---|
| `node scripts/db/test-gen-rollout-manifest.cjs` | **0** (12/12) |
| `node scripts/db/gen-rollout-manifest.cjs` (plain regen) | **0** |
| `node scripts/db/gen-rollout-manifest.cjs --check` | **0** (no drift) |
| scratch `--out .argon/w1/scratch-w15.md` + diff vs committed (minus `Generated:`) | **0** / **0** |
| `node scripts/db/stage-hosted-batch.cjs` (dry, no `--emit-batch`) | **1** by design (fail-closed HELD) — JSON printed 29 ordered candidates, tail `20261213150000 → 20261214090001 (0061) → 20261214090002 (0062)` |
| `BEUN_AUDIT_REPORT=.argon/w1/audit-green-w15.json node scripts/db/test-migration-security-audit.cjs` | **0** — PASS 21 checks (includes IF-NOT-EXISTS 0054 in the replayed chain; tracked `fresh-install-audit.json` untouched) |
| `node scripts/db/verify-migration-safety.cjs 0054` | **1** — pre-existing wrapper expectation, see §3 |
| `node scripts/db/prepare-atomic-preview.cjs <tmpdir>` | **0** |
| `npx eslint` (both changed scripts) | **0** |
| `npx tsc --noEmit` | **0** |
| hosted read-only probes (ledger+pg_indexes one query, ref masked) | success, values above |

## 6. Presentability status

V19-66, V19-67, V19-64, V19-60 are closed at `c1b1af0`. V19-65 is A04's hardened P5 proof (already recorded, no action). Remaining conditions from 18 §6 unchanged and outside this wave: **V19-59 client-order decision (blocking, cross-cutting)**, `BEUN Academy:database-backup` credential for the row dump + upgrade rehearsal, the apply itself (never executed anywhere; CLI ledger integration for staged copies unproven; 0052+0053+0059 no-interleave), web-repo `pendingWebReview` probe + V19-52, and A01's V19-62 gate fix in W6. The manifest itself is now internally truthful: the transactional column matches the files, no clause claims the tooling is broken, and the frozen section is machine-verified against the 29-step list.

*End of 20_W1_5_REPAIR.md — A03, 2026-12-14.*
