# V19.1 W3 — Render-Suite Performance Analysis (STATIC ONLY)

- **HEAD:** `bb68eb3` · **Generated:** 2026-12-14 · **Author:** A01 (frontend/UI-UX + test infra)
- **Mode:** static analysis **only**. **Zero Jest was executed this turn** — no full run, no single file, no `--listTests` — per the §07 serialization rule while A03 holds the machine for real-PostgreSQL migration replay. No file outside this document was created or modified; `jest.config.js`, tests, source, `package.json` and config are untouched; no git mutation.
- **Input evidence:** `.argon/w0/jest-baseline.log` (132 PASS lines, `Tests: 808 passed`, `Time: 124.509 s`), `jest.config.js`, `jest.setup.js`, `jest.resolver.js`, the four suite sources, and the product modules they import.
- **Not re-litigated:** the discovery-phase "render suite hangs" story is treated as unsupported (full suite exited 0 in 124.5 s at `--maxWorkers=2`, no open-handle or timeout lines in the log). Counts used: **132 executed suites / 808 tests**; 129 `.test.{ts,tsx}` files; 131 is not a Jest count.

## 1. The four suites, read from the log

| rank | duration | suite path | log line |
|---|---|---|---|
| 1 | **22.333 s** | `__tests__/studio/course-revision-editor.test.tsx` | `:2` |
| 2 | **21.054 s** | `__tests__/frontend/instructor-invitation-ui.test.tsx` | `:1` |
| 3 | **8.542 s** | `__tests__/frontend/table-block-columns.test.tsx` | `:14` |
| 4 | **6.028 s** | `__tests__/frontend/f3-discovery-course.test.tsx` | `:8` |

Next two below the cut (for context, not analysed further): `f5-personal-auth.test.tsx` 5.999 s (`:9`), `v15-studio-ui.test.tsx` 5.28 s (`:10`). All four subjects exceed `slowTestThreshold: 5` (`jest.config.js` has no explicit threshold — it comes from the `jest-expo` preset chain; the brief states the effective value is 5, which is consistent with only these six suites being timed in the log). Together the four cost **57.957 s = 46.6 %** of the 124.509 s run, and at `--maxWorkers=2` the two ≥21 s suites are plausible critical-path-setters.

## 2. Static characterisation

Shared floor cost, identical for all 132 suites and therefore not a differentiator: `jest.setup.js:3` `require('react-native-gesture-handler/jestSetup')`, the `global.Element/HTMLElement/SVGElement` shims (`jest.setup.js:11-17`), the `react-native-worklets` partial mock (`jest.setup.js:23`), and `jest.resolver.js` rewriting every `react-native-gesture-handler` request to its web variant and delegating the rest to `react-native-reanimated/jest/resolver` (`jest.resolver.js:1,11-12,25`).

| signal | course-revision-editor | instructor-invitation-ui | table-block-columns | f3-discovery-course |
|---|---|---|---|---|
| file length | 189 lines / 7 imports | 238 / 6 | 102 / 5 | **1153 / 24** |
| `it`/`test` count | 7 | 8 | 3 | 25 (6 describes) |
| renders | **5** (3 via helper + 4 direct) | **1** helper site | **1** helper site | 1 helper site (`renderWithProviders`, `:332,:343`) |
| `rerender` | 3 | 0 | 0 | 0 |
| `act()` | 2 | 0 | 0 | 2 |
| `waitFor` | 0 | **21** | 0 | **35** |
| `fireEvent` | **30** | 14 | 0 | **43** |
| fake/real timer regions | 0 / 0 | 0 / 0 | 0 / 0 | 0 / **1** (`useRealTimers` only) |
| `jest.mock` | 2 | **4** | 0 | 3 |
| `afterEach` / `unmount` / `queryClient.clear` | **0 / 0 / 0** | 1 / 1 / **0** | **0 / 0 / 0** | 1 / 1 / **1** |
| heavy modules pulled by the test file itself | none | none | none | reanimated ×2, gesture ×5, supabase ×9 |
| Supabase client construction | no (2 local mocks) | **no** — `useStudio`, `AuthGateContext`, `useOnlineStatus`, `expo-router` mocked (`:8-16`) and the repo is a hand-built fake (`:45-53`) | **yes, transitively** — renders through `RootProviders` (`:4,35-37`) | yes, guarded by account-scope fakes |
| heaviest product import | `@/features/studio/ui/CourseRevisionEditor` (14 imports: `@/design-system/primitives` barrel `:4`, tokens `:5`, `useWindowSizeClass` `:6`, `courseMedia` `:15`, `LessonVideoPlayer` `:16` mocked, `lessonContent` `:17`) | `@/features/studio/ui/InstructorDirectoryScreen` (the largest studio screen) | `LessonBlockRenderer` + `@/providers/RootProviders` (**23 imports**, chain documented at `RootProviders.tsx:39`: GestureHandlerRootView → SafeArea → Theme → ErrorBoundary → AuthGate → QueryClientProvider → AppServices; `appServices.ts` itself has **24** imports wiring every repository) | 6 discovery/learning screens |

### Icon-barrel hypothesis: **REFUTED for these four suites**

The project issue that the `@expo/vector-icons` barrel bundles every icon font does **not** explain any of these four timings.

- Zero `@expo/vector-icons` specifiers appear in any of the four test files.
- `src/**` contains exactly **one** icon import site: `src/design-system/primitives/Icon.tsx:3` → `import Ionicons from '@expo/vector-icons/Ionicons'` — a **deep import**, not the package entry point.
- The invariant is actively gated by `__tests__/frontend/icon-font-bundling-guard.test.ts`, which scans six source dirs for `from '@expo/vector-icons'` and asserts the barrel set is empty (rationale documented at `:5-13`: the entry resolves to `build/IconsLazy.js` which `require()`s all fifteen sets → ~19 TTFs / 4,080,156 B). That suite **passed** in the W0 baseline log (`PASS __tests__/frontend/icon-font-bundling-guard.test.ts`).
- Residual real cost, correctly sized: the leaf `node_modules/@expo/vector-icons/build/Ionicons.js` itself requires `createIconSet` + the `Ionicons.ttf` asset + the `Ionicons.json` glyphmap — ~3 modules for **any** suite importing the design-system primitives barrel. Meaningful as a fixed floor, but nothing like 15 sets/19 fonts, and it cannot separate these four from the other 128 suites that also import primitives.

## 3. Cold TRANSFORM vs RENDER/hook cost — separated

Definitions used: **transform cost** = per-file babel/TS compile + module-registry evaluation, cache-bound, paid once per suite before test 1 (inflated by unique/large import graphs); **render cost** = runtime work inside tests (mount/rerender/act/fireEvent/waitFor polling, plus the compounding effect of trees left mounted).

| suite | expected dominant cause | reasoning |
|---|---|---|
| `course-revision-editor` (22.3 s) | **Mixed; I expect transform floor + a compounding render forest** — roughly 50/50, transform slightly ahead | 189 lines and only 5 renders for 22.3 s is ~3.2 s/test, far above its own work. Two amplifiers: (a) the editor imports the full primitives barrel and media services; (b) **no suite ever unmounts** — 7 tests leave up to 7 live trees, so every later `fireEvent`/`act` re-reconciles the accumulated forest, an O(n²)-shaped cost across the suite. Not icons, not gesture, not Supabase. |
| `instructor-invitation-ui` (21.1 s) | **Render/hook cost (waitFor polling) expected to dominate** | Data access is fully faked (`:45-53`), timers are not faked, and there are **21 `waitFor` sites** including nested forms such as `await fireEvent.press(await waitFor(...))` (`:133,145,160,176`). Every `waitFor` that has to poll pays an interval; with no fake timers none of it is virtualised, so this is wall-clock runtime cost. Counterweight: `InstructorDirectoryScreen` is the biggest studio screen, so its transform floor is non-trivial. |
| `table-block-columns` (8.5 s) | **Transform + provider boot, near-certain** | 3 tests, zero `fireEvent`, zero `waitFor`, zero `act` — there is almost no runtime interaction to charge 8.5 s to. The cost is the import graph: `RootProviders` (`:4`) constructs the entire app service layer (23 provider imports → 24 `appServices` imports → all Supabase repositories and client construction) purely to read `StyleSheet.flatten(...).width` off three cells. |
| `f3-discovery-course` (6.0 s) | **Genuinely render-bound; not a defect** | 1153 lines, 25 tests, 43 `fireEvent`, 35 `waitFor`, 6 screens + reanimated + gesture in-graph. 240 ms/test is proportionate, and its cleanup discipline is correct, so no compounding. This suite is slow because it does a lot of work, which is the least concerning category. |

**The measurement that makes this decisive rather than exploratory** is the transform/render gap arithmetic, not more guesses: Jest's `--json` report carries both `testResults[].perfStats.start/end` (whole-suite wall) and `testResults[].assertionResults[].duration` (per-test wall). **Σ(per-test duration) ≈ render cost; perfStats span − Σ(per-test duration) ≈ transform + module-registry + setup.** A single targeted run therefore attributes every one of the four suites without touching config. Second discriminator: cached vs `--cache=false` wall time on the identical file set isolates cold compile cost directly. Third: a `-t` single-test run gives the transform floor for that suite.

## 4. Next-turn measurement plan (execute only when the machine is free)

Directory `.argon/w3/` must be created by the runner; nothing below writes into the test tree. A04 authorisation is one full `--logHeapUsage` run plus a targeted `--runTestsByPath` on the two ≥21 s suites.

```bash
mkdir -p .argon/w3

# A. AUTHORIZED FULL RUN — heap growth per suite, same worker count as baseline
npx jest --logHeapUsage --maxWorkers=2 --silent > .argon/w3/jest-heap.log 2>&1; echo "exit=$?"

# B. AUTHORIZED TARGETED RUN — the decisive transform/render attribution
npx jest --runTestsByPath \
  __tests__/studio/course-revision-editor.test.tsx \
  __tests__/frontend/instructor-invitation-ui.test.tsx \
  --maxWorkers=2 --silent --json --outputFile=.argon/w3/two-suites.json; echo "exit=$?"

# C. Derive the split from B (no second run needed)
node -e "const r=require('./.argon/w3/two-suites.json');for(const t of r.testResults){const d=t.assertionResults.map(a=>a.duration||0);const sum=d.reduce((a,b)=>a+b,0);const wall=t.perfStats.end-t.perfStats.start;console.log(t.name.replace(/^.*__tests__/,''),'wall='+Math.round(wall)+'ms','sumTests='+Math.round(sum)+'ms','transform+setup='+Math.round(wall-sum)+'ms','pctSetup='+Math.round(100*(wall-sum)/wall)+'%','maxOneTest='+Math.round(Math.max(...d))+'ms');}"

# D. COLD-TRANSFORM PROBE — same two files, compile cache disabled
npx jest --runTestsByPath __tests__/studio/course-revision-editor.test.tsx __tests__/frontend/instructor-invitation-ui.test.tsx --cache=false --maxWorkers=2 --silent 2>&1 | tail -5; echo "exit=$?"

# E. TRANSFORM FLOOR — one test from each, everything else skipped
npx jest --runTestsByPath __tests__/studio/course-revision-editor.test.tsx -t "two" --maxWorkers=1 --silent 2>&1 | tail -5
```

Expected signal per run:

- **A** — `--logHeapUsage` ranks suites by retained heap. If `table-block-columns` and the `RootProviders`-booting suites top the heap list, provider construction (not rendering) is the memory driver; it also re-confirms 132/808 exit 0 at this HEAD, which is the baseline any later change must preserve.
- **B/C** — `pctSetup` **> 50 %** ⇒ cold transform/provider boot dominates (fix = narrow imports / mock `RootProviders`, **not** config). `pctSetup` **< 25 %** with cost spread evenly across tests ⇒ render/hook dominates (fix = cleanup + fewer `waitFor` polls). If `maxOneTest` ≈ wall for a suite, the cost is entirely in the first mount.
- **D** — cached-vs-`--cache=false` wall differing **> 2×** proves cold compile is a real component of these numbers; a near-equal wall means the cost is runtime, and `--no-cache` is not a lever.
- **E** — a single-test run costing several seconds proves the floor is per-suite module loading.

### Optional default-worker-count run (tests the untested 11-worker path, BOUNDED)

Never run this in the foreground: the tool's foreground cap is 600 s and a pathological case would be cut off mid-write. Start it detached with an explicit ceiling and read its log:

```bash
timeout --preserve-status --kill-after=60 900 \
  npx jest --silent > .argon/w3/jest-default-workers.log 2>&1; echo "exit=$?"
```

`exit=0` with `Test Suites: 132 passed` ⇒ the default worker count is fine and the hang narrative is closed. `exit=124` (timeout fired) ⇒ a genuine reproduction exists; capture `nproc`, the log tail, and `node --version`, and stop — do not mitigate before reproducing. Do not add `--forceExit` to this run; it would mask the very handle-leak signal being tested.

## 5. Correctness audit (independent of speed — this is what §13 cares about)

Repo rule applied: RNTL 14 returns promises from `render`/`fireEvent`, so `render` must be awaited, and each suite must `unmount()` and clear its `QueryClient` in `afterEach` (the convention `f3-discovery-course` and `support-refresh-cache` follow). Findings:

1. **`__tests__/studio/course-revision-editor.test.tsx` — 3 defects.**
   - `course-revision-editor.test.tsx:102` defines only `beforeEach(() => { jest.clearAllMocks(); })`; there is **no `afterEach`, no `unmount()` anywhere in the file** — 7 tests accumulate live trees (correctness: cross-test contamination through still-mounted effects; also the amplifier in §3).
   - `:45-51` `renderEditor()` returns the render promise and its callers `:60`, `:71`, `:146` `await renderEditor(...)` **discard the returned view**, so unmount is structurally impossible on those paths; the direct renders at `:110`, `:128`, `:161`, `:179` bind `view` but never unmount it (`:116`, `:134`, `:169` rerender them).
   - `:145` `jest.mocked(uploadCourseVideo).mockReturnValue({ cancel, promise: new Promise(() => {}) })` — a promise that **never settles**; any awaiting component keeps a pending handle for the life of the leaked tree. Not a hang (nothing awaits it after unmount) but an open handle by construction.
   - Mitigating: renders are awaited (helper propagates the promise), so no unawaited-render bug; `:117`, `:135` wrap promise resolution in `act()` correctly.
2. **`__tests__/frontend/instructor-invitation-ui.test.tsx` — 1 defect.** `:81-82` `afterEach(() => { view?.unmount(); })` is correct for unmount, and the client is built with `retry: false, gcTime: 0` (`:68-69`), but there is **no `queryClient.clear()`** — cached queries/mutations and their observers leak across all 8 tests, so test-order-dependent assertions can pass or fail on cache state rather than behaviour. Single module-scope `view` + `queryClient` matches the repo harness shape. `:133`, `:145`, `:160`, `:176` nest `await waitFor(...)` inside `fireEvent.press(...)` — legal and deliberate (the button only exists after the list resolves), but combined with 21 `waitFor` sites and **no fake-timer region** it is what makes the wall time non-virtual. No unawaited render.
3. **`__tests__/frontend/table-block-columns.test.tsx` — 2 defects.** `:33-39` `renderTable()` awaits the render but **discards the view**, and the file has **no `afterEach`/`unmount`** → 3 trees mounted for the whole run. More seriously for correctness, `:35-37` mounts the **real `RootProviders`**, i.e. the full app service graph including session restore, profile cache writers (`RootProviders.tsx:44-66`) and widget sync (`:94`), for what is a pure `StyleSheet.flatten` width assertion (`:41-44`). Side effects are being exercised that the test does not intend to test, and the same tree stays alive into the next test.
4. **`__tests__/frontend/f3-discovery-course.test.tsx` — CLEAN.** It is the reference harness: every render's client and unmount are pushed to a registry (`:357`, declared `:361`), and `afterEach` (`:368-375`) awaits `resource?.unmount()` plus `resource?.queryClient.clear()` for each and calls `jest.useRealTimers()` (`:375`). Only nit: `useRealTimers` appears without any matching `useFakeTimers`, so `:375` is a defensive no-op rather than a paired reset — harmless, and I would not change it as part of a perf task.

Not found anywhere in the four: unawaited `render`, `rerender` misuse, shared mutable module state leaking between suites, or act() calls wrapping non-React work. The two open-handle classes are **missing cleanup** (items 1, 3) and **missing cache clear** (item 2).

## 6. Can W3 close as NOT_A_DEFECT? Yes — and that is the most likely outcome

Nothing measured so far shows a hang, a failure, or a timeout. Four of 132 suites exceed a `slowTestThreshold` of 5 s in a 124.5 s run that exits 0; two of the four are proportionate to their work (§3, `f3`, and arguably `instructor-invitation`). Under §13 the four cleanup defects above **are** real and worth fixing on their own merits, but they are correctness/coupling issues, not evidence that the harness is broken, and fixing them may or may not move the timings.

**W3 closes as NOT_A_DEFECT with the slow suites merely characterised if** A–E show: full-suite exit 0 at both worker counts, no single suite whose cost is config-addressable, and the two ≥21 s suites explained by transform breadth plus fix-per-test cleanup. In that case the closure deliverable is this document plus the four defect fixes as ordinary test-infra work, and **no `jest.config.js` change is ever proposed**.

Evidence bar before any `jest.config.js` edit is even drafted — all four required:
1. A **reproduction at HEAD** with the exact command, `nproc`, Node version and recorded per-suite durations (fresh output, not this log).
2. The **§3 attribution** computed from run B/C for the specific suite the change targets, showing the cost sits in a region a config knob can touch.
3. A **before/after wall comparison** at identical worker count, with `132 passed / 808 passed` preserved both sides.
4. A statement of what the knob does *not* hide: any proposal must show it does not suppress open-handle warnings or turn a real hang green.

**Not pre-authorised and not to be proposed without the above: raising `testTimeout`, adding `forceExit`, adding `--no-cache` to the gate, or changing `maxWorkers`.** Raising a timeout or `forceExit` treats the symptom and, in this repo's experience, `forceExit` is exactly what masks the react-query handle leak that the `afterEach` convention exists to prevent.

## 7. Skill evidence

- `superpowers:verification-before-completion` — loaded from `~\.qoder\plugins\cache\qoder-marketplace\superpowers\6.3.0\skills\verification-before-completion\SKILL.md` (`~` = the operator's Windows home; path elided of the username before committing). Rule applied: "no completion claims without fresh verification evidence". Artefact: every timing in §1 is quoted from `.argon/w0/jest-baseline.log` with its line number; §3 labels each attribution as an expectation with the run that would prove it rather than asserting it; §6 refuses any config claim until a fresh reproduction exists; this document makes no "tests pass" claim of its own because **no test was run this turn**.
- `superpowers:test-driven-development` — loaded from `...\superpowers\6.3.0\skills\test-driven-development\SKILL.md`. Rule applied: "never fix a bug without a failing test" / red-before-green. Artefact: §6's four-point evidence bar is the red-first requirement expressed for a config change (a reproduction must exist before mitigation), and §5 files its findings as fixable defects with a named failing condition each, not as drive-by refactors. The skill's own exceptions list covers configuration files, which is why a config edit is not blocked outright — only blocked *without a reproduction*.
- **Not read / not used:** `writing-good-tests.md` (referenced from inside the TDD skill, not opened), and no frontend-design, apple-design, animation, mobile or design-review skill was loaded — none is relevant to static Jest analysis. No graphify mode was run (its report is built from the stale commit `8379da3d`), no `SearchKnowledge`/wiki call, no network call, no paid API.

## NOT_RUN / BLOCKED

- `NOT_RUN` — every Jest invocation, including `--listTests` (mandate: no Jest this turn); `--logHeapUsage` (planned §4 A); the default-worker run (planned §4 optional); device/emulator sessions; builds; lint; tsc; hosted/DB access; git mutations.
- `UNVERIFIED (brief-derived, not observable here)` — that W0 is GREEN, the 132/808 exit-0 result, `slowTestThreshold: 5` as the effective preset value, and the 11-worker path being untested. All are taken from the brief and `.argon/w0/jest-baseline.log` contents, not re-executed.
- `CONFIRMED from source this turn` — the four suite names/durations, every count and `file:line` in §2 and §5, the single icons import site, the guard test's existence and pass, the `jest.setup.js`/`jest.resolver.js` shared floor, and the `RootProviders`/`appServices` import weights.
- **Model binding honesty:** the brief states an `efficient` binding for this agent. I **cannot verify any model identifier from inside this session** — no exposed tool or environment variable reports one (an `env` scan yielded only spawn-depth, MCP capability JSON and the CPU string), and **I cannot observe billing at all**. `efficient` is therefore brief-derived, not self-verified, and I will not assert it as the latter.
