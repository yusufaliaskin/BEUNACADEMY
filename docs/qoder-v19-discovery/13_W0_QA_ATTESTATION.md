# BEÜN Academy V19.1 — 13 · W0 Independent QA Attestation (A04)

- Date 2026-12-14 · Agent A04 · Binding: requested `efficient`, NOT runtime-verified (no model field exposed to me; none invented).
- Target: `docs/qoder-v19-discovery/12_W0_BASELINE.md` (A03) + raw `.argon/w0/*`. HEAD `bb68eb35f950fddd0ab51282929c1b20ee658e03`.
- Mode: read-only except this file. **No full Jest run executed** (per directive). Executed: `jest --listTests`, `jest --showConfig`, `tsc --noEmit`, `eslint . --max-warnings=0`, plus ~15 cheap grep/find/git reads. Zero writes, zero git mutation, zero hosted queries.
- Verdict vocabulary: **VERIFIED-EXEC** = reproduced by my own command this session; **VERIFIED-ARTIFACT** = proven from the on-disk log itself; **SELF-REPORT** = A03's word only; **CORRECTED** = claim wrong.

## STATUS: BASELINE_ATTESTED_WITH_CORRECTIONS

Three gates are genuinely green at bb68eb3 (tsc and eslint re-attested by my execution; jest by a complete, set-identical artifact). Two corrections required: the 129/132 explanation is wrong in both prior versions, and "per-suite durations not captured" understates what the log already holds. No defect blocks W1.

## 1. Claim-by-claim table

| # | A03 claim | verdict | proving command (run by me) |
|---|---|---|---|
| 1 | jest 132 suites / 808 tests / 0 fail / 0 skip / 0 todo, `Time: 124.509 s` | VERIFIED-ARTIFACT (808 = artifact-only) | `grep -c '^PASS ' .argon/w0/jest-baseline.log` → **132**; `grep -cE '^FAIL \|✕\|skipped\|todo'` → 0 (exit 1); tail = `Test Suites: 132 passed, 132 total` / `Tests: 808 passed, 808 total` / `Snapshots: 0 total` / `Time: 124.509 s`. passed==total ⇒ 0 fail/skip/todo by arithmetic |
| 2 | jest exit 0, wrapper 136 s | VERIFIED-ARTIFACT | `cat .argon/w0/jest-baseline.done` → `JEST_EXIT:0 DURATION:136s` (136 s wall vs 124.509 s internal = consistent ~11 s startup) |
| 3 | tsc 0 errors, exit 0 | **VERIFIED-EXEC** | `node_modules/.bin/tsc --noEmit; echo $?` → **TSC_EXIT:0**, 0 bytes output, `grep -c 'error TS'` → 0 |
| 4 | eslint 0 errors 0 warnings, exit 0 (empty log = passed) | **VERIFIED-EXEC** | `node_modules/.bin/eslint . --max-warnings=0` → **ESLINT_EXIT:0**, 0 bytes, 0 `warning`/`error` lines. Trap resolved: empty log = pass, not lost output |
| 5 | Log complete / not truncated | VERIFIED-EXEC | `grep -n "Ran all test suites" node_modules/@jest/reporters/build/index.js` → emitted only `if (!globalConfig.silent)` (:1608). Run used `--silent` ⇒ absence is **by design**; `this.log('')` (:1601) explains the blank line before totals |
| 6 | No hang: no "did not exit", open handles, forceExit, timeouts | VERIFIED-ARTIFACT | `grep -inE "did not exit\|open handle\|forceExit\|Exceeded timeout\|out of memory\|heap" .argon/w0/jest-baseline.log` → exit 1, 0 hits |
| 7 | No silent config edits (forceExit/timeouts declined) | VERIFIED-EXEC | `grep -cE "maxWorkers\|forceExit\|detectOpenHandles" jest.config.js` → **0**; `git diff --stat HEAD` empty ⇒ `--maxWorkers=2` was CLI-only, committed config untouched |
| 8 | 132 = Jest's own collected-and-executed count, not a grep artifact | **VERIFIED-EXEC** | `node_modules/.bin/jest --listTests` → exit 0, **132** paths (73 ts / 56 tsx / 3 cjs); `diff` vs the log's 132 PASS paths → **SETS_IDENTICAL**, zero symmetric difference |
| 9 | Extra 3 = 2 `.node.cjs` + 1 `.test.cjs`; py/java not collected | VERIFIED-EXEC | `grep -vE '\.test\.(ts\|tsx)$' suite-paths.txt` → `__tests__/native/apk-badging.node.cjs`, `__tests__/native/release-signing-verification.node.cjs`, `scripts/e2e/authenticated-readonly-qa.test.cjs`. `showConfig`: testMatch = jest-expo default `["**/__tests__/**/*.?([mc])[jt]s?(x)","**/?(*.)+(spec|test).?([mc])[jt]s?(x)"]`, `testRegex: []`, `modulePathIgnorePatterns: []`. `find __tests__ -type f` → 1 java / 1 py / 1 pyc = not collectible |
| 10 | Those 3 are real Jest-runnable suites | VERIFIED-EXEC | `grep -cE '^\s*(test\|it)\('` → apk-badging 1, release-signing 5, e2e-qa 4 (=10 tests); all three PASS at log lines 92, 100, 121 |
| 11 | ".test.* file inventory = 129" | VERIFIED-EXEC | `find . -path ./node_modules -prune -o \( -name "*.test.ts" -o -name "*.test.tsx" \) -print \| wc -l` → **129** (73+56); `-name "*.test.*"` → **130** (adds the `.test.cjs`) |
| 12 | "per-suite wall durations NOT captured; slowest-suite ranking unavailable" | **CORRECTED (overstated)** | `showConfig` → `slowTestThreshold: 5`; log lines with `(s)`: **6 timed suites** = course-revision-editor 22.333, instructor-invitation-ui 21.054, table-block-columns 8.542, f3-discovery-course 6.028, f5-personal-auth 5.999, v15-studio-ui 5.28. Top of ranking + a <5 s bound for the other 126 already exist, free |
| 13 | Clean tree; only discovery docs + .argon new | VERIFIED-EXEC (1 nuance) | `git diff --stat HEAD` empty (exit 0); `git status --short` → `?? docs/antigravity-discovery/`, `?? docs/qoder-v19-discovery/` only. `git check-ignore -v` → `.gitignore:81 /.argon/` **and `.gitignore:98 /graphify-out/`** — graphify-out is also gitignored (A03 implied it visible). index `meta.git.dirty: 2` corroborates |
| 14 | GRAPH_REPORT built-from `bb68eb35`; backup dir exists | VERIFIED-EXEC | `grep -n "Built from commit" graphify-out/GRAPH_REPORT.md` → `:14 bb68eb35` = HEAD; `ls graphify-out/2026-12-14/` → 5 files, its `GRAPH_REPORT.md:14` = `8379da3d` ⇒ genuine pre-W0 snapshot. **Caveat:** backup mtimes 01:27 / dir 00:04, not 16:09 — an earlier same-day snapshot, not written by this run (harmless) |
| 15 | surfaces: 914 files / 4201 symbols / 2399 imports / 7177 calls / HEAD bb68eb3 | VERIFIED-EXEC | `node -e` on `graphify-out/surfaces/project-index.json` (mtime 16:09): 914/4201/7177 ✓, `meta.git.head: "bb68eb3"`, `generated_at 13:09:48Z` = 16:09 local. **2399 = `importEdges.length`** (script:463 = `imports.filter(i=>i.to)`); JSON `imports` array = 3764 raw specifiers — never cross-quote |
| 16 | Skills actually read: 2 SKILL.md paths + cited rules | VERIFIED-EXEC (existence/text) | Both files exist (superpowers 6.3.0 cache, 3646 B / 9465 B, Nov 16). Text confirmed: verification-before-completion :29 "READ: Full output, check exit code, count failures", :42 `Previous run, "should pass"` as bad evidence, :79 `❌ "Should pass now"`; systematic-debugging :17 "NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST", :20, :48 Phase 1 |
| 17 | Skills "invoked via native Skill tool before gate interpretation" | SELF-REPORT | Transcript-level; file inspection proves reading, not invocation order. Not credited as evidence |
| 18 | Graphify numbers 6637 nodes / 20984 edges / 265 communities / 22-of-864 / 19 skips / backup line | VERIFIED-ARTIFACT | `cat .argon/w0/graphify-update.log` — every figure quoted verbatim, incl. "Graph has 6637 nodes (above 5000 limit)" |
| 19 | Shell Node v26.13.1 vs advertised v24.22.1 | VERIFIED-EXEC | `node -v` → **v26.13.1**, `which node` → `/c/Program Files/nodejs/node`, `npm -v` → 11.20.0 |

## 2. THE CONTESTED NUMBER — final ruling

- **132 IS Jest's own collected-and-executed count** (proved by `--listTests` = 132, set-identical to the log). Not a grep artifact, not helper inflation.
- **Discovery's "132 is a false count including 4 non-Jest helpers" is WRONG.** Composition is 129 `.test.{ts,tsx}` + **3 genuinely collectible `.cjs` suites**; the `.py`/`.java`/`.pyc` helpers are outside `testMatch` and were never counted. My own `06_MATRIX_QA_VERDICT.md §4` asserted "132 = 128 + 4 non-Jest helpers" — **self-corrected here**; that explanation was wrong.
- **Directive was right in intent, wrong in premise.** Nothing needs "not counting helpers" — Jest reports 132 itself.
- **Root cause found:** all 3 `.cjs` suites were added in one commit `5b7971b` (2026-12-13, "Harden Android update integrity and recovery readiness"). 132 − 3 = 129 = the historical Jest-reported total exactly. **The 129→132 shift is 3 new real suites, not a method error.**
- **Durable quotable pair:** **132 executed suites / 808 tests** (Jest, this tree) vs **129 `.test.{ts,tsx}` files** (130 `.test.*`). A third number exists — `project-index.json` `meta.surfaces.test = 131` — a different universe (includes `test_apk_native_compat.py`, excludes `src/features/studio/data/courseCoverService.test.ts` + `scripts/e2e/*.test.cjs`). **Never quote 131 as a suite count.**
- Consequence for register `08`: row **V19-38** ("132 wrongly counted 4 non-Jest helpers") needs a one-line amendment. NOT edited here (outside my ownership).

## 3. Evidence still MISSING for the hang hypothesis

1. Repeat runs (nondeterministic teardown cannot be excluded by one exit-0 log). 2. `--detectOpenHandles` never run. 3. Sub-5 s per-suite timings absent (threshold-bound, see row 12). 4. No 11-worker run: the historical "unbounded workers" theory stays untested — `--maxWorkers=2` may itself be what avoided the hang, which would flip the conclusion. Note `docs/DEVELOPMENT.md` says "Run heavyweight gates serially"; 2 workers already deviates slightly.
So: "did not reproduce" = **supported**; "hang hypothesis refuted" = **not proven**.

## 4. NODE ruling (material for every wave)

- Project declares **no** canonical Node: `package.json engines` = undefined, no `.nvmrc`, no `.tool-versions`.
- `docs/DEVELOPMENT.md:6` (committed `5b7971b`) names the observed host as **Node v26.13.1** + Temurin OpenJDK **17.0.21.1**; I reproduce both (`java -version`, `JAVA_HOME=…AXON-Tools/jdk-17`).
- Only one Node install exists (no nvm/volta/fnm; `NVM_DIR` unset) and no node-path override in `android/*.gradle`, `gradle.properties`, `app.config.*`, `package.json` — so Gradle, expo prebuild and every `npx` gate inherit **v26.13.1**. Node 24 is not reachable on this host without installing a toolchain.
- **RULING: the Node-26-measured GREEN is VALID as the wave baseline. Do NOT re-measure gates.** v24.22.1 is a stale session-advertisement string matching no binary, pin or doc. The 2 `ExperimentalWarning: localStorage` lines are Node-26-only noise, non-fatal. Report-only suggestion for A03/dev (not required to proceed): add `engines.node` so portability stops depending on one host.

## 5. W3 recommendation

**Authorize exactly ONE timing measurement run in W3 — `--logHeapUsage`, not `--verbose`.** `--verbose` floods the reporter and re-prints what `slowTestThreshold: 5` already gives; `--logHeapUsage` yields per-suite ms + heap for all 132 without touching config. Suggested: `npx jest --silent --maxWorkers=2 --logHeapUsage` once, plus optional `npx jest --runTestsByPath __tests__/studio/course-revision-editor.test.tsx __tests__/frontend/instructor-invitation-ui.test.tsx` (≤25 s) to test teardown determinism on the two ≥21 s candidates. Real W3 risk is cold-transform cost on the PGlite/render suites, not an open-handle hang — no `forceExit`/timeout edit is justified by current evidence, and none should be landed without this measurement.

## 6. Overstatement / defect list (recorded, not fixed)

- **D1 (minor, corrected above):** §4/§45 "durations not captured / ranking unavailable" — 6 suites are timed; ranking head exists.
- **D2 (tooling, report-only):** `.argon/w0` records an exit code **only** for jest (`jest-baseline.done`); tsc/eslint had no exit artifact, so the empty logs were inference. My re-runs closed it; future waves should emit `tsc.done` / `eslint.done`.
- **D3 (cosmetic):** "only new paths … graphify-out/" — it is gitignored (`.gitignore:98`), so it is not a status-visible path.
- **D4 (cosmetic):** `suite-paths.txt` is byte-identical (path+order) to `grep '^PASS ' jest-baseline.log`, i.e. derived from the log, not an independent `--listTests` capture; it adds no evidence beyond the log. (My `--listTests` supplies the independent capture.)
- **D5 (register):** `08_COMPLETE_GAP_REGISTER.md` V19-38 wording now stale — see §2.
- No P0/P1 found. A03's headline numbers, exit-code claims, graph claims and skill citations all held under attack.

## 7. Cost / model honesty

- Model binding **requested** `efficient`; runtime model **not verifiable** from inside this session — disclosed, not invented.
- Credits/billing: **not observable** from the session; nothing asserted. All work local/free — no paid API/LLM call. Measured local cost: 1 tsc run (~30 s), 1 eslint run (~100 s), `jest --listTests` and `--showConfig` (seconds, non-executing); **full Jest suite not run**, so ~124 s of suite CPU was deliberately not repeated.
