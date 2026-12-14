# V19.1 W3 — Jest render/transform measurements (A01)

- HEAD at measurement time: `da092ee` (branch tip after A03 `b0367c7 1bb2863 2b63beb d08d9cf` and A02 `5856e72 f0efdee 5ef3000 da092ee`).
- Date: 2026-12-14. Bound: `efficient` (free), as dispatched.
- Machine: 12 logical CPUs (i7-1265U), 15.6 GB total, **1.9–3.5 GB free observed during the wave**.
- Concurrent-work caveat (as instructed): A04 ran read-only hosted SELECTs / `git show` / short node checks and A02 ran its own gate checks on the same host while these numbers were taken. Every wall-clock figure below is therefore an **upper bound on cost under contention**, not an idle-machine baseline. Per-suite Jest times in the full run are inflated ~38% versus the same suite run isolated (9.076 s in-run vs 6.551 s isolated for `instructor-invitation-ui`).
- Constraints honoured: no `--forceExit`, no timeout change, no `--detectOpenHandles`, no config edit, no install, no Gradle/prebuild, no PostgreSQL replay, no hosted connection, no commit, no push. One Jest process at a time; every command serialised. Outputs live in `.argon/w3/` (gitignored).
- The only tracked file changed by me: `__tests__/frontend/instructor-invitation-ui.test.tsx` (+11/−4, TASK 0). `src/**` was temporarily mutated once for a red-proof and is byte-identical again (md5 `b5aedb5df11b61bd59b478aef28d5894`, `git status` shows it clean).

## 0 Durable counts — quote exactly this pair

`Test Suites: 1 failed, 133 passed, 134 total` · `Tests: 1 failed, 2 skipped, 833 passed, 836 total` · `Time: 150.553 s` · **exit 1**.

Reconciliation, so no later wave calls this a contradiction:

| Universe | Count | Why |
|---|---|---|
| `*.test.{ts,tsx}` files on disk | **131** | 130 under `__tests__/` + 1 colocated `src/features/studio/data/courseCoverService.test.ts` |
| Jest-collected suites | **134** | +3 `.cjs` suites that jest-expo's default `testMatch` does collect: `scripts/e2e/authenticated-readonly-qa.test.cjs`, `__tests__/native/apk-badging.node.cjs`, `__tests__/native/release-signing-verification.node.cjs` |

Previous durable pair was 132 executed / 808 tests at `bb68eb3` (129 files + the same 3 `.cjs`). The delta is A02's `__tests__/config/network-security-config.test.ts` and the grown `instructor-admin-invite-error-mapping.test.ts` test bodies. `docs/…/project-index.json`'s 131 remains a different universe — never a Jest total. The migration security-audit script now reports **21 checks, not 20** (A03 `2b63beb`).

**The tree was RED during both of my full runs, and it is not my suite:** `__tests__/services/supabase-contract-usage.test.ts:152` failed with `+ "admin_reconcile_instructor_invitation_delivery"` in the received set, because A02 wired that RPC into `instructorAdminRepository.ts` in `f0efdee`/`5ef3000` without adding it to `EXPECTED_RPCS`. So **HEAD `da092ee` alone is red**; both A (150.553 s) and G (61.471 s) exited 1 for exactly this reason. While I was measuring, an uncommitted working-tree edit appeared in that test file (mtime 17:37:32, `+7` lines adding the RPC with the comment "Added deliberately, not by weakening this guard") — not mine. I verified it: `--runTestsByPath __tests__/services/supabase-contract-usage.test.ts` → **exit 0, `Tests: 2 passed, 2 total`, `Time: 1.829 s`**. Durable statement for the next wave: the gate is green **only with A02's uncommitted allowlist change**; whoever commits must include that file or the wave gate stays red. I did not stage or commit anything.

## 1 Commands actually run (real exit codes, nothing suppressed)

| # | Command (all under `npx jest`, cwd = repo root) | exit | Jest `Time:` | outer wall | log |
|---|---|---|---|---|---|
| A | `--logHeapUsage --maxWorkers=2 --silent` (the one authorized full run; started before the turn boundary, **survived it**, harvested complete) | **1** | 150.553 s | ~250 s | `.argon/w3/jest-heap.log` |
| D | `--runTestsByPath __tests__/frontend/instructor-invitation-ui.test.tsx --silent` (no forceExit, `timeout --kill-after=30 300`) | **0** | 6.432 s | 10 s | `.argon/w3/single-noforce.log` |
| B | `--runTestsByPath <the two ≥21 s suites> --silent --json --outputFile` | **0** | 9.915 s | 13 s | `.argon/w3/two-suites.json` |
| C | `--runTestsByPath <mine> -t "rate limit on the first send" --silent` (single-test floor) | **0** | 6.073 s | 9 s | `.argon/w3/one-test.log` |
| E | `--runTestsByPath <the two> --cache=false --silent` (cold transform) | **0** | **109.738 s** | 113 s | `.argon/w3/nocache.log` |
| F | red-proof: same mutation as D with `.eq('id',…)` → `.eq('invitation_id',…)` | **1** | 13.452 s | 16 s | `.argon/w3/red-proof.log` |
| G | `--silent` default worker count (`timeout --preserve-status --kill-after=60 900`) | **1** | 61.471 s | ~75 s | `.argon/w3/jest-default-workers.log` |

Jest 30.5.2 notes: `--json` per-suite `perfStats` no longer exists; wall time is `testResults[].endTime − startTime`, test bodies are `assertionResults[].duration`, and the top-level `openHandles` array is present and usable.

## 2 Slowest-suite ranking (from A; warm cache, `--maxWorkers=2`)

| rank | suite | s | heap MB | static module graph (`.argon/w3/graph.cjs`) | verdict |
|---|---|---|---|---|---|
| 1 | `studio/course-revision-editor.test.tsx` | 13.897 | 193 | **121 files / 1014 KB src / 25 npm** | transform-bound |
| 2 | `frontend/table-block-columns.test.tsx` | 10.290 | 212 | **146 files / 1115 KB src / 29 npm** | transform-bound |
| 3 | `frontend/instructor-invitation-ui.test.tsx` | 9.076 | 150 | **86 files / 631 KB src / 17 npm** | transform-bound |
| 4 | `frontend/f3-discovery-course.test.tsx` | 7.319 | 237 | **190 files / 1371 KB src / 30 npm** | graph-shared, test-bound |
| 5 | `studio/v15-studio-ui.test.tsx` | 7.008 | 249 | — | — |
| 6 | `frontend/f5-personal-auth.test.tsx` | 6.628 | 328 | — | — |
| 7 | `frontend/video-timeline-seek.test.tsx` | 6.413 | 454 | — | — |
| 8 | `studio/app-lock-and-overlays.test.tsx` | 6.041 | 394 | — | — |
| 9 | `frontend/lesson-table-block.test.tsx` | 5.876 | 357 | — | — |
| 10 | `frontend/delete-account-oauth.test.tsx` | 5.471 | 399 | — | — |
| 11 | `frontend/public-routes.test.ts` | 5.108 | 506 | — | — |

Only 11 of 134 suites reach the ≥5 s report threshold. Peak worker heap was 1192 MB (`services/announcements.test.ts`), and heap rises monotonically with worker reuse rather than spiking per suite — that is the shared module registry, not a suite-level leak. Two workers × ~1.1 GB is what pushed free RAM to 1.9 GB.

## 3 Setup-vs-render split (from B, isolated workers)

| suite | wall | Σ test bodies | non-test (require+transform+setup) | % non-test | slowest single test |
|---|---|---|---|---|---|
| `frontend/instructor-invitation-ui.test.tsx` | 6.551 s | 1.206 s | **5.345 s** | **81.6%** | 0.370 s |
| `studio/course-revision-editor.test.tsx` | 9.072 s | 1.214 s | **7.858 s** | **86.6%** | 0.275 s |

Corroborating arithmetic:

- Single test of mine (`-t`, C): 6.073 s for **1** test vs 6.551 s for **8** → the seven extra tests cost 0.478 s total. Test bodies are irrelevant.
- Cold cache (E): 109.738 s for the same two suites vs 9.915 s warm → **11.1×**. The cache is the whole story.
- `--logHeapUsage` (A) adds GC bookkeeping; that plus contention explains why A shows 9.076/13.897 s where the isolated runs show 6.551/9.072 s.

**Verdict: transform-bound / import-graph-bound, not render-bound and not an RNTL-harness problem.** Per suite, 15 modules per second of test body is being paid in module evaluation.

## 4 Per-file cause, with file:line

1. `src/design-system/primitives/index.ts` (32 `export` lines over ~34 modules) is imported by **123 files** under `src`. Every screen suite therefore evaluates ~54 design-system modules regardless of how many components it uses: `course-revision-editor` 54, `instructor-invitation-ui` 54, `table-block-columns` 55, `f3-discovery-course` 80. Entry points: `src/features/studio/ui/CourseRevisionEditor.tsx:4`, `src/features/studio/ui/InstructorDirectoryScreen.tsx:27`.
2. `frontend/table-block-columns.test.tsx:4` imports `@/providers/RootProviders`, and that file (`src/providers/RootProviders.tsx`, 23 imports) drags the whole app graph — `src/services/integration/appServices.ts` (24 imports) plus providers/services/features/updates = **146 files for a 3-test suite that renders one table and reads two style widths** (`:33-38`, `:41-44`). This single line is why it jumped from rank 4 (8.542 s in W0) to rank 2 (10.290 s) — its graph is 1.7× mine while its assertions are trivial.
3. `instructor-invitation-ui.test.tsx:8-16` already mocks `expo-router`, `AuthGateContext`, `useOnlineStatus` and `useStudio`, which is why it has the **smallest** graph (86 files) and the lowest heap (150 MB) of the screen suites, yet still spends 5.3 s in module evaluation.
4. `course-revision-editor.test.tsx:45-50` plus `:60/:71/:146` discard the returned view, so nothing unmounts, and `:145` returns a never-settling upload promise — real harness hygiene defects, but they cost **0 s** here: Σ test bodies is 1.214 s. They stay on the W6 correctness list, off the performance list.
5. The icons-barrel hypothesis in my own `15_W3_RENDER_PERF_ANALYSIS.md` remains **refuted, now with measurement**: the only icon import site is `src/design-system/primitives/Icon.tsx:3` (`@expo/vector-icons/Ionicons`, deep), the census shows 17 npm deps for my suite, and `__tests__/frontend/icon-font-bundling-guard.test.ts` passed inside A.

## 5 `--forceExit` adjudication

| claim | value | reproduced? |
|---|---|---|
| A04: 8 passed, exit 0, **6.485 s, no forceExit** | 6.485 s | **Yes** — D: `Tests: 8 passed, 8 total`, `Time: 6.432 s`, exit 0, 10 s outer wall, no `did not exit` line |
| A02: 8/8, exit 0, **70 s WITH `--forceExit`** | 70 s | Reproducible only as a *cold-cache / contended* figure: E measured 109.738 s for two suites with `--cache=false`; A recorded 9.076 s for mine under `--logHeapUsage` contention |

Evidence that no handle leaked:

- D printed no `Jest did not exit one second after the test run has completed` warning, and the process exited on its own in 10 s of wall against a 300 s budget — a hang would have produced exit 124/137 from `timeout`.
- B's JSON report has top-level `openHandles: []`, `wasInterrupted: false`, and exit 0.
- A (all 134 suites, no forceExit) exited by itself with exit 1 attributable solely to `supabase-contract-usage.test.ts:152`. No suite in A emitted an exit warning.

Third-party corroboration, found after the fact: A02's own in-flight gate log landed in `.argon/w3/a02-full.log` (mtime 17:39) and records `PASS __tests__/frontend/instructor-invitation-ui.test.tsx (7.204 s)` — with no forceExit flag and no exit warning anywhere in it. So A02's *measured* number for my suite is 7.2 s, matching A04's 6.485 s and my 6.432/6.551 s; the "70 s" in the handoff is not reproducible from any log on this machine. Same log: an un-attributed `You called act(async () => ...) without await` console error at line 98; grep of `__tests__` finds **zero** un-awaited `act(async` in repo test sources (`course-revision-editor.test.tsx:117,135` both `await` correctly), so it is harness-internal noise from react-test-renderer/react-query, not a repo defect — recorded so nobody chases it.

**Ruling: A04's number is the honest one. A02's run was legitimate as a *pass* but the `--forceExit` it used was unnecessary and, on this evidence, is concealing nothing that exists — machine contention plus a cold transform cache fully account for 70 s, and the new unconditional `.eq` pre-read does not leak a handle** (`.eq` is awaited at `instructorAdminRepository.ts:313-316`; nothing is left pending; and B's `openHandles` is empty with the pre-read executing). Recommendation for the gate: keep `--forceExit` out of single-suite runs; if A02's harness needs a hard ceiling, that is an orchestration timeout, not a Jest flag.

### Default worker count (G — the path W0 never tested)

`timeout --preserve-status --kill-after=60 900 npx jest --silent` → **F_EXIT=1** (the same `supabase-contract-usage` failure, nothing else), `Test Suites: 1 failed, 133 passed, 134 total`, `Tests: 1 failed, 2 skipped, 833 passed, 836 total`, `Time: 61.471 s`, no `did not exit` warning, no hang, no kill (61 s against a 900 s ceiling).

| run | worker count | flags | total wall | my suite | revision editor | table-block | f3 |
|---|---|---|---|---|---|---|---|
| W0 baseline (`bb68eb3`) | 2 (`--maxWorkers=2`) | plain | 124.509 s | 21.054 | 22.333 | 8.542 | 6.028 |
| A (this wave) | 2 (`--maxWorkers=2`) | `--logHeapUsage` | 150.553 s | 9.076 | 13.897 | 10.290 | 7.319 |
| G (this wave) | **11 (Jest default, cores−1)** | plain | **61.471 s** | 17.139 | 6.316 | 12.670 | 17.451 |
| B/D (isolated) | 2 files, 1 worker each | `--json` | 9.915 s | **6.551** | **9.072** | — | — |

Two conclusions:

1. **Throughput:** the untested default worker path is the *fastest* configuration measured (61.471 s vs 124.509 s for the same kind of run) — 2.03×. `--maxWorkers=2` was a cost, not a safety measure, and the directive's serialization rule does not need it for Jest as long as no other agent runs Jest.
2. **Per-suite times under oversubscription are not work measures.** In G the ordering inverts completely (`course-revision-editor` drops to 6.316 s while `v15-studio-ui`, `app-lock-and-overlays` and `f5-personal-auth` all exceed 21 s), because with 11 workers on 12 logical CPUs plus 1.9 GB free RAM, a reported suite duration is mostly scheduling and swap delay. The only defensible work figures are the isolated ones (row 4). **W0's "two ≥21 s suites" were therefore a measurement artifact of cold cache plus worker contention — not intrinsic slow suites.**

Node noise, both runs: `ExperimentalWarning: localStorage is not available because --localstorage-file was not provided`, one per worker (9 in G, 2 in A) — Node 26 experimental localStorage touched during setup. Cosmetic, not a leak.

## 6 TASK 0 final ruling (file owner)

**Accepted with hardening.** A02's `+8` lines at `__tests__/frontend/instructor-invitation-ui.test.tsx:57-63` were necessary and directionally correct: `instructorAdminRepository.ts:66-70` declares `from().select()` returning `{ order(), eq() }` as siblings, so a double without `.eq` no longer type-matches what `resendInvitation` calls at `:313-316`; and returning one cleared (`delivery_id: null`) pending claim keeps every downstream assertion unchanged, exactly as the commit message claims. It is **not** a papered-over contract mismatch at the chain level.

The remaining honesty problem was in the stub body, not the chain: `eq: async () => ({…})` ignored both arguments, so it answered *any* filter on *any* column with a claim row. A production regression that filtered the wrong column — the precise failure mode of the new fail-closed pre-read — would have stayed green. My edit makes the double argument-aware (`column === 'id'` echoes the requested id, otherwise `{ data: [] }` → no claim → refuse) and documents that locked-claim / hidden-row / 42703-schema refuse paths belong to `__tests__/studio/instructor-admin-invite-error-mapping.test.ts`, not here. Proven both ways: green as `8 passed` (D), and **6 failed / 2 passed, exit 1** when the source filter column is deliberately broken (F).

Open gap, recorded not fixed: `studio.invitationClaimSchemaUnavailable` (`instructorAdminRepository.ts:322`) has **no screen-level rendering proof anywhere** — grep of `src/` finds the key only in the repository, and the render suite cannot reach it without duplicating refuse-path coverage. On current hosted it is the *live* path: `delivery_id` arrives only with 0037, which is inside the held rollout batch, so resend fail-closes before ever invoking `admin-invite-instructor`. Screen text comes from `AppError.safeMessage` (`InstructorDirectoryScreen.tsx:188,283-284`), so nothing leaks a raw key — but the Turkish `safeMessage` is untranslateable for EN users because `__tests__/frontend/translation-coverage.test.ts:25` scans only `label|title|description|placeholder|helperText|message` and JSX text, never `safeMessage`. That is a systemic gate hole predating A02.

**Recommendation:** close the claim-schema screen render in **W6**, not now — the render assertion is only meaningful against a schema that is not applied, and A04's held-batch rollout is the real prerequisite. Widen the translation gate in W6 as an A01-owned change with a red-first test.

## 7 What the data contradicts in my own `15_W3_RENDER_PERF_ANALYSIS.md`

Stated plainly, because the analysis was written before any measurement:

| claim in 15_ | outcome |
|---|---|
| "the two ≥21 s suites dominate the baseline (57.957 s = 46.6% of 124.509 s) and are the W3 target" | **Contradicted.** Isolated cost is 6.551 s and 9.072 s. Their W0 figures were cold-cache + 2-worker artifacts; `v15-studio-ui` and `app-lock-and-overlays` are intrinsically heavier in graph terms. |
| "instructor-invitation-ui's 21 `waitFor` polls are plausibly the cost driver (render-bound)" | **Contradicted.** Σ test bodies 1.206 s of 6.551 s; 21 polls cost under 1 s. |
| "`--logHeapUsage --maxWorkers=2` full run" as the measurement design | **Partially wrong method.** `--maxWorkers=2` biases per-suite durations upward and doubles total wall; heap tracking adds ~26 s. Next wave should measure at default worker count and time suites only in isolation. |
| "`table-block-columns` is third, mild" | **Understated.** It is #2 at 2 workers and its root cause (`RootProviders` at `:4`, 146 modules) is the single clearest actionable fix found. |
| icons-barrel hypothesis already refuted | **Still refuted**, now with measured graph censuses and `openHandles: []`. |
| `course-revision-editor` harness hygiene defects (discarded views `:60/:71/:146`, never-settling promise `:145`, no `afterEach`) | **Still real, still not a performance issue** — correctness list, W6. |

## 8 Proposals (not applied — approval needed next turn)

1. **Zero-code gate change (cheapest real win, no file edit needed): drop `--maxWorkers=2` from the Jest gate.** Measured 61.471 s at default worker count vs 124.509 s for the equivalent 2-worker run — same suites, same tests, both exit-attributable. Constraint: no other agent may run Jest/Gradle/PostgreSQL concurrently, which is exactly the serialization rule the wave already enforces. This is a harness invocation change, not a `jest.config.js` edit.
2. **Cut the barrel from the test path.** `jest.config.js` `moduleNameMapper` cannot fix a barrel; the product-side fix is deep imports in the two hot files, or a `__mocks__`-style jest-only alias. Expected saving ≈ 2–3 s per screen suite (54 modules of 631–1014 KB). Evidence bar already met on cost attribution; needs a decision on whether the barrel is a product API promise (it is, per `design-system` docs) before changing 123 files.
3. **Stop importing `RootProviders` in render tests that need no providers.** `table-block-columns.test.tsx:4` → wrap with only `ThemeProvider` + `QueryClientProvider`. Saves 64 modules (146→82), owned entirely by A01.
4. **`slowTestThreshold`** is already 5 via the preset; per-suite timings for the other 123 suites are invisible under `--silent`. Raising visibility costs nothing but changes log size — not recommended without a reason.

## 9 NOT_RUN / limits

- No `--detectOpenHandles` (prohibited while A04 is active) → handle evidence is B's `openHandles: []`, the absence of exit warnings in A/D/E, and D's self-exit, not a handle dump.
- No idle-machine re-run: contention is not quantified per process because only `os.freemem()` samples were taken (3.5 GB → 1.9 GB).
- No measurement of the offline/hosted behaviour of `resendInvitation`; no DB or hosted connection.
- Model binding: requested `efficient` by directive; runtime does not expose a model identifier to me, so this is brief-derived, not session-verified. Billing not observable.
