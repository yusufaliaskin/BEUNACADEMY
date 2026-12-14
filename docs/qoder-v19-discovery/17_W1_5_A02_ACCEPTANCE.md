# BEÜN Academy V19.1 — 17 · W1.5 Independent Acceptance of A02's Two Commits (A04)

- Date 2026-12-14 · Agent A04 · Binding: requested `efficient`, **NOT runtime-verified** (no session API exposes the effective model id; none invented). Credit/billing **not observable** from inside this session — nothing asserted. All work local + read-only hosted SQL; **zero paid API/LLM calls**.
- Under review: **`5856e729b7227f06fab4f7719b0870eb5a08a33c`** ("android: block release cleartext via explicit network security config", 3 files, **+139 / −0**) and **`f0efdee1e070cae351e4ca576a8775e59b804c8b`** ("studio: wire invitation delivery lifecycle to the 0061 reconcile RPC", 2 files, **+235 / −15**).
- Constraints honoured: no writes outside `docs/qoder-v19-discovery/17_*` (mine) + `08_COMPLETE_GAP_REGISTER.md` (mine). **Did NOT run** the rollout generator, any `scripts/db/**` replay, full Jest, or any build/`expo prebuild` (a prebuild would write `android/`, outside my ownership). Read-only hosted probes with ref masked (`<ref>`); no hosted write, no git mutation.
- Verdicts: **VERIFIED-EXEC** (my command, this session) · **VERIFIED-ARTIFACT** (commit/log itself) · **VERIFIED-HOSTED** (live read-only query) · **REPO-INFERRED** (source text only) · **SELF-REPORT** (A02's word) · **REFUTED**.

## STATUS: ITEM_A_ACCEPTED_WITH_CONDITIONS · ITEM_B_REJECTED_PENDING_FIX (one blocking finding)

Item B's blocking defect is **not** in A02's logic — it is a **schema-dependency ordering break**: the new client reads a column that does not exist on the live hosted table. Item A's semantics are correct but its guard test has a proven blind spot and the hardening is currently inert.

## §0 A02's own gate numbers: reconcile exactly — VERIFIED-EXEC

| A02 claim | my independent measurement | verdict |
|---|---|---|
| RED 11 failed / 6 passed, exit 1, 3.438 s | 11 + 6 = **17** = the exact committed test count of `__tests__/services/instructor-admin-invite-error-mapping.test.ts` (my run: 17) | VERIFIED-ARTIFACT + count-consistent |
| targeted GREEN **22/22** exit 0, 3.665 s | `jest instructor-admin-invite-error-mapping translation-coverage --silent` → **2 suites / 18 tests PASS, exit 0, 3.121 s**; file counts: repo-boundary **17** + network-security **5** = **22** ⇒ A02's 22 = its own two touched suites (17+5), consistent | VERIFIED-EXEC (17/17 + 5/5 green) |
| A01 consumer render suite 8/8 exit 0, 7.573 s | `jest instructor-invitation-ui --silent` → **8 passed / 8, exit 0, 6.485 s** | **VERIFIED-EXEC** |
| `tsc` exit 0 | my `node_modules/.bin/tsc --noEmit` at HEAD `f0efdee` → **TSC_EXIT:0**, 0 bytes | **VERIFIED-EXEC** |
| eslint on 5 paths exit 0 | not re-run per-file; my repo-wide `eslint . --max-warnings=0` in the prior task → exit 0, 0 B on a tree containing these files | VERIFIED-EXEC (repo-wide, stronger) |

## §1 Item 1 — commit hygiene / disjointness: **VERIFIED-EXEC**

- `git show --stat 5856e72` → `__tests__/config/network-security-config.test.ts` 69 + `app.config.ts` **1** + `plugins/with-network-security.js` 69 = **139 insertions, 0 deletions** ✓ arithmetic closes.
- `git show --stat f0efdee` → `__tests__/services/instructor-admin-invite-error-mapping.test.ts` 170 (155+/15−) + `src/features/studio/data/instructorAdminRepository.ts` 80 = **+235/−15** ✓.
- **Union of both commits = 5 files**, all inside A02's declared ownership. Disjoint from `b0367c7` (A03's 4 files) and from A03's in-flight paths: `git show --name-only 5856e72 f0efdee | grep -E '^(scripts/db|supabase)'` → **no match**. `git show --name-only … | grep -iE 'releaseManifest|signing|apk|native'` → **no match** ⇒ the accepted signing guards and `src/features/updates/domain/releaseManifest.ts` (the :58-66 design accepted in 16) are **untouched by either commit**.
- Tree state at review: HEAD `f0efdee`; `git status --short` → `M scripts/db/gen-rollout-manifest.cjs`, `M scripts/db/prepare-atomic-preview.cjs`, `?? scripts/db/test-gen-rollout-manifest.cjs`, + 2 untracked discovery dirs. Those two modified scripts are **A03's in-flight regeneration**, foreign to this acceptance; I ran nothing from them.

## §2 Item A — network semantics: **REPO-INFERRED CORRECT · hardening INERT · guard has a proven blind spot**

**What the plugin writes** (`plugins/with-network-security.js`, read fully):
- Release authority at `app/src/main/res/xml/network_security_config.xml`: `<base-config cleartextTrafficPermitted="false">` + system anchors, plus `<debug-overrides>` with `certificates src="user"` only. **Confirmed: release set carries `="false"` and no cleartext opt-in anywhere in that XML** (VERIFIED-EXEC by text read). The comment "debug-overrides never re-enables cleartext" is **correct Android semantics** — `debug-overrides` applies only to `android:debuggable=true` builds and can only add trust anchors, not cleartext permission (REPO-INFERRED/docs-level; I did not build).
- Metro exception written **only** to `app/src/debug/res/xml/network_security_config.xml` (`cleartextTrafficPermitted="true"`).
- **Merge-widening risk: none by construction.** One attribute (`android:networkSecurityConfig = '@xml/network_security_config'`, set only if absent) points at one resource name; AGP resolves same-named resources per build-type source set, so `debug/` wins for debug and `main/` for release/staging/internal. I cannot prove merge outcome without a build (forbidden by scope) — recorded as **REPO-INFERRED, not build-verified**.
- **`app.config.ts` diff = exactly 1 added line**: `'./plugins/with-network-security.js',` — no `usesCleartextTraffic`, no other manifest key. `grep -rn "usesCleartextTraffic|networkSecurityConfig" app.config.ts package.json plugins/` → hits only inside the plugin.
- **No generated project file committed**: `git show --name-only 5856e72 f0efdee | grep -E '^(android|ios)/'` → **NONE**; `git check-ignore -v` → `.gitignore:16 /android`, `.gitignore:15 /ios`.

**FINDING A-1 (material, non-blocking): the plugin has never run on this host, so today's `android/` contains no config at all.** `find android ios -name "network_security_config*.xml"` → **0 files**; `android/app/src/main/res/xml/` holds only `secure_store_backup_rules.xml` + `secure_store_data_extraction_rules.xml`, `android/app/src/debug/res/xml/` only `shortcuts.xml` (all mtime Dec 14 00:52, i.e. pre-commit prebuild); `grep -nE "networkSecurityConfig|usesCleartextTraffic" android/app/src/main/AndroidManifest.xml` → **0 matches**. ⇒ a release APK built from the current generated project ships **without** the config (harmless because targetSdk≥28 already blocks cleartext — the P3 posture A02 stated in `14 §6` and QA attested). Register **V19-60**.

**FINDING A-2 (guard test, adversarial ruling — the brief's central question).** I ran it isolated: **5/5 PASS, exit 0, 2.151 s**. Then I attacked it with the two regressions it claims to prevent, **without editing any owned file** (in-memory string mutation of the plugin source, assertions re-evaluated exactly as the test states them):

| hypothetical regression | does the committed test go red? | why |
|---|---|---|
| Someone sets `cleartextTrafficPermitted="true"` **inside `RELEASE_NETWORK_XML`** | **YES, red** | test 1 asserts `/cleartextTrafficPermitted="false"/` **and** `not.toContain('cleartextTrafficPermitted="true"')` |
| Someone **removes the plugin from `app.config.ts`** | **YES, red** | test 4 asserts `config.plugins` contains `'./plugins/with-network-security.js'` |
| Someone sets `android.usesCleartextTraffic = true` | **YES, red** | test 5 |
| **Someone swaps the source sets** — `writeResource(root,'main', DEBUG_NETWORK_XML)` and `…,'debug', RELEASE_NETWORK_XML` (release then ships cleartext=true) | **NO — stays GREEN** | tests 1–2 read the *constants*, not their assignment; test 3 only greps the raw file for `'main'`, `'debug'`, `network_security_config.xml` — every token is still present after the swap |
| Someone **drops the debug-only scoping** by writing the permissive XML to **both** source sets | **NO — stays GREEN** | same reason: the release constant is untouched |
| Someone adds `cleartextTrafficPermitted="true"` to a **second** `base-config` in the release XML *while keeping* the `="false"` one | **NO** (contains-check passes; Android would take the second) | text-`toContain` semantics, not XML parsing |

**RULING: partially shape-only.** It catches the naive edit (flip the flag / unwire the plugin) but is **blind to the exact class of regression it names in its own comment** ("Kept in its own build-type file so the release authority above is never widened") — the main/debug **wiring** is never asserted. Minimum hardening (owner A02, one line in its own file): assert the *call*, e.g. `expect(src).toMatch(/writeResource\(\s*root,\s*'main',\s*RELEASE_NETWORK_XML\s*\)/)` and the `'debug', DEBUG_NETWORK_XML` twin — the plugin already exports both constants for that purpose; stronger: assert on the **generated** `android/app/src/{main,debug}/res/xml/network_security_config.xml` under a prebuild-gated `describe.skipIf(!fs.existsSync(...))` so the merge outcome is checked when a generated project exists (this also closes A-1 as a gate rather than a comment).
- **Red-direction honesty:** I **could not** execute a mutant against the committed test, because doing so requires editing `plugins/` or `__tests__/` — both outside my ownership. The blind spot above is therefore **proven by re-evaluating the test's own assertions against an in-memory mutant (VERIFIED-EXEC of the simulation), not by a Jest red run.** Stating it as such.

## §3 Item B — contract correctness: **VERIFIED except one semantic collapse**

- **Four outcomes distinguishable: VERIFIED-EXEC.** Client `switch` (repo :264-283) handles `delivered`→success, `not_delivered`→definitiveFailure, `reconcile_too_soon`→deferred(+deliveryId), `existing_account`→uncertain, plus `not_pending`/`nothing_to_reconcile`→definitiveFailure, `not_found`→err, `default`→err. **Token vocabulary matches the RPC exactly**: `grep -n "outcome', '" 0061…sql` → the 7 tokens `not_found, not_pending, nothing_to_reconcile, reconcile_too_soon, not_delivered, delivered, existing_account` — all covered, field names (`authUserId`, `deliveryId`, `previousDeliveryId`) match the JSONB keys at 0061:41/57/70/79. An unmapped token **cannot** succeed: test `refuses to invent an outcome for an unrecognised RPC token` passes (my run).
- **No synthetic success / no swallowed rejection: VERIFIED-EXEC.** Every branch returns `ok(…)` only for a token the server actually emitted; `if (error) return err(mapSupabaseError(error))` precedes parsing; `default` and `not_found` return typed errors with `retryable:false` on the uncertain path.
- **42501 → FORBIDDEN preserved: VERIFIED-EXEC.** Test `preserves the 42501 non-admin rejection from the RPC` (`{code:'42501', message:'admin_required'}` → `FORBIDDEN`) passes in my isolated run; the reconcile path forwards the raw error to the same `mapSupabaseError` used by every other method (`errorMapper.ts:144` "permission denied"→FORBIDDEN, `:204` 403→FORBIDDEN) — no new special-casing added.
- **Rate-limit + advisory-lock semantics preserved: VERIFIED.** `invite_rate_limited`→`RATE_LIMIT, retryable:true` unchanged (`:323-326`); the advisory lock lives server-side — `0061:25 PERFORM pg_advisory_xact_lock(hashtextextended('instructor.delivery', 0))` + `FOR UPDATE` at `:26` — and `git show --name-only f0efdee` touches **no migration**, so lock semantics are untouched by construction.
- **RPC remains the only reconcile path: VERIFIED.** `grep -rln "admin_reconcile_instructor_invitation_delivery"` → `src/…/instructorAdminRepository.ts` (one call site), the edge function, 0061, and three `scripts/db` harnesses. No direct table write to clear a claim exists in the client (`toInvitation` is read-only; `delivery_id = NULL` updates occur only inside 0061:52/75).
- **Blind resend refused while pending with a delivery_id, with reason, non-retryable: VERIFIED-EXEC.** `:301-308` returns `CONFLICT` + `messageKey studio.invitationDeliveryUnconfirmed` + `retryable:false` + a Turkish `safeMessage`, and the test asserts `expect(invoke).not.toHaveBeenCalled()` (no send) — passes in my run. **No auto-retry anywhere**: `grep -n "retry\|attempt" ` on the method → no loop; the edge function's own retries are server-side (`index.ts:108/168/180/184` → 409 `invite_delivery_unconfirmed`), and the client maps that token to `CONFLICT, retryable:false` (`:319-322`) rather than re-sending.
- **FINDING B-1 (contract-clarity, P3, non-blocking): `not_pending` is collapsed into `definitiveFailure`.** 0061:31-33 returns `not_pending` when `status <> 'pending'`, i.e. a **terminal** invitation (accepted / revoked / expired) — the SQL comment says "a terminal invitation is never reconciled. Refuse". Mapping that to `definitiveFailure` (which in the UI means "delivery definitely failed → a fresh send is safe") erases the distinction; a resend attempt on an already-accepted invite should surface "no longer pending", not "not delivered". Server-side still blocks it (0058:23 → `invitation_already_delivered`; 0061:31), so this is UX/semantics only. Register **V19-63**.

## §4 Item 4 — THE FALLBACK: **REFUTED as to its stated motive · PARTIAL as to safety · one real production fail-open**

The line in question (`:296-301`):
```ts
const claimQuery = (client.data as LooseClient).from('instructor_invitations')
  .select('id,status,delivery_id') as { eq?: (column: string, value: unknown) => PromiseLike<…> };
if (typeof claimQuery.eq === 'function') { … }
```
- **Stated motive refuted:** it was **not** needed to keep A01's render suite green. `__tests__/frontend/instructor-invitation-ui.test.tsx` injects a fake **`repo` prop** (`InstructorDirectoryScreen.tsx:75 repo ?? new InstructorAdminRepository()`) and its client double exposes only `rpc` + `functions.invoke` — **no `from()` at all** (grep: `55: rpc:`, `56: functions:`). So that suite never executes `resendInvitation`'s body; had it reached the real client, `.from()` would have thrown a TypeError regardless of the `eq` guard. Verified by running it: **8/8 exit 0**.
- **Untested branch:** in A02's own file every double **supplies `.eq`** (`:20`, `:28`, `:82` (order-only, correct for `listInvitations`), `:182`, `:199`). **No test exercises `typeof claimQuery.eq !== 'function'`** ⇒ the fall-through is dead in the suite and only dead code knows why it stays green.
- **Production reachability:** real `supabase-js` always returns a `PostgrestFilterBuilder` with `.eq`, so under the production client the branch is taken and the guard acts. Reachability of the *skipping* path requires a client injected via the public `constructor(clientOverride)` (`:126`) that is not supabase-js. So: **test-shape-only in practice — but only by convention, not by type.**
- **The type cast is the actual hazard:** this commit **added `eq` to `LooseClient`** (`:65`), then cast the builder to `{ eq?: … }` at the call site, which **erases** that guarantee. A future adapter/offline client lacking `.eq` (or a rename) degrades **silently into a blind non-idempotent send** instead of failing `tsc`. That is precisely "hiding incompatibility behind defensive compatibility".
- **The genuinely production-reachable fail-open is elsewhere in the same block:** `claimError` **is** propagated (`:303`) — so a real query failure is *not* swallowed ✓ — but an **empty/RLS-hidden result** (`data: []`, `error: null`) leaves `claim === undefined`, skips the refusal, and proceeds to `functions.invoke` **without any signal**. For a non-admin-ish token or a policy that hides the row, the client therefore attempts the blind send; only the edge function's claim/409 prevents a double-invite.
- **RULING (this specific line, not a general comment): the optional-`eq` guard must go.** Keep the pre-read, but (a) drop the `as { eq?: … }` cast and call `.eq(...)` through the typed `LooseClient` (which already declares `eq`), so an incompatible client is a compile error rather than a silent bypass; (b) treat **no readable claim row** as **refuse** (`claim === undefined` → `err(CONFLICT, retryable:false)`) instead of fall-through, which also makes the "was the row hidden or absent" question a server decision. Both edits belong to A02 (`src/features/studio/data/**`) — I did not change them. Register **V19-61**. Mitigating fact for severity: current hosted **fails closed** here for a different reason (§5), so no double-invite is reachable today.

## §5 Item 5 — ROW CONTRACT vs HOSTED: **BLOCKING — VERIFIED-HOSTED**

Live read-only probe (`select … information_schema.columns where table_name='instructor_invitations'`), ref masked:

```
total_cols = 13
all_cols   = id,email,first_name,last_name,title,expertise,bio,status,invited_by,accepted_profile_id,expires_at,created_at,updated_at
new_three_present = 0
```

- **None of `delivery_id`, `delivery_requested_at`, `auth_user_id` exists on the live table.** They are introduced by repo **`0037_role_and_invitation_integrity.sql:205-207`** (`ADD COLUMN auth_user_id uuid REFERENCES auth.users(id) …, ADD COLUMN delivery_id uuid, ADD COLUMN delivery_requested_at timestamptz`), used by 0057/0058/0061. 0037 is **step 1 of the held rollout batch**, and the ledger proves the batch un-applied (`select count(*), max(version) from supabase_migrations.schema_migrations` → 30 rows, max `20261206132044`; 16 §3). So **the repo chain agrees, live does not — yet.**
- **The premise in my brief was wrong in a way that changes the diagnosis, and the outcome is still blocking:** `listInvitations` was **not** widened — `git show f0efdee~1:` vs current shows the identical select `id,email,first_name,last_name,title,status,expires_at,created_at` (VERIFIED-EXEC). Therefore:
  1. **`listInvitations` cannot break** (no unknown column requested) — **but the three new fields are permanently `null` in production**, because `toInvitation` (`:106-108`) reads `row.delivery_id` etc. from a payload that never contains them. ⇒ the commit message's "durable … survives refetch/remount/restart" is **not delivered by this commit**: the directory's lock lives in React state (`InstructorDirectoryScreen.tsx:120 lockedInvitations`, set at :132) and is lost on remount/restart exactly as before. **REFUTED (as shipped intent)**, no runtime break.
  2. **The blocking break is on the resend path**: `resendInvitation`'s new pre-read **does** request `delivery_id` (`:298`). Against **current hosted** PostgREST rejects the unknown column → `{error}` → `:303 return err(mapSupabaseError(claimError))` ⇒ **resend fails before the edge function is ever called** — a live regression for admins on today's schema, invisible to every test in the repo (doubles carry the column). This is a **runtime break, BLOCKING (P1)** for any release cut before the batch is applied. Register **V19-59**.
- **Condition to clear it (no code change required if ordering is respected):** apply the held batch **through 0037 (or the full batch incl. 0057/0058/0061)** before shipping a client containing `f0efdee`, and re-probe `information_schema.columns` post-apply; alternatively make the pre-read degrade gracefully (select only `id,status` server-verified columns and let the edge function own the claim) — which §4's ruling pushes toward anyway.
- **Hosted-vs-repo labelling kept strict:** everything in this section is **hosted-observed** (my query) + **repo-inferred** (0037 text) and **nothing here is remediation** — live schema is unchanged by this task.

## §6 Item 6 — localization reasoning: **CONCLUSION CORRECT, REASONING PARTLY INHERITED — plus a gate blind spot found**

Re-derived from test source (`__tests__/frontend/translation-coverage.test.ts`, VERIFIED-EXEC):
- Rule: walk `src/**/*.{ts,tsx}`; two regexes only — (1) `(?:label|title|description|placeholder|helperText|message)\s*[=:]\s*["']([^"'\n]{1,160})["']`, (2) JSX text nodes `>\s*…\s*<`; a literal is flagged **iff** it contains a Turkish diacritic (`[çğıöşüÇĞİÖŞÜ]`) **and** is not already a key in `EN_STRINGS` (with a 3-entry `EXEMPT` set).
- **So A02's conclusion holds**: `studio.invitationDeliveryUnconfirmed` etc. are (a) not Turkish-literal-bearing, (b) not in a scanned property position, and `grep -c "studio\." src/localization/en.ts src/localization/tr.ts` → **0 / 0**, i.e. **no `studio.*` key lives in the locale files at all** — and the gate still exits green (my run: `translation-coverage` PASS in the 18).
- **But it is an inheritance of a convenient assumption, not a proof.** The gate misses `safeMessage:` values for a syntactic reason: the regex alternation is **case-sensitive and unanchored**, so `safeMessage` (capital **M**) does not match `message`. My run confirms the three new Turkish notices (`:282`, `:306`, `:321`, plus `:277`) are **not** gate-checked. And they **are** user-facing: `InstructorDirectoryScreen.tsx:188 notice: error?.safeMessage || UNKNOWN_DELIVERY_NOTICE` renders the repository string directly. ⇒ **English-locale admins receive Turkish notices, and no gate can ever see it.** Non-blocking (P3, pre-existing pattern — `invitationAlreadyDelivered`/`invitationRateLimited`/`invitationNotFound` already shipped this way), but the wave must not read "gate green" as "localized". Register **V19-62**.
- Adjacent observation, **pre-existing A01 code, not A02's** (`bb68eb3`, untouched by these commits): `:190 retryable: error?.retryable ?? true` combined with `:182 .catch(() => null)` means a **thrown** error becomes `{sent:false, retryable:true}` with the generic notice — the fail-closed direction relies on the repository returning a typed error rather than throwing. Worth a look in the consumer wave.

## §7 Item 7 — register changes made (all rows mine; nothing A03 owns amended)

Added to `08_COMPLETE_GAP_REGISTER.md`: **V19-59** (BLOCKING, hosted column gap on the resend pre-read + null-only fields via `listInvitations`), **V19-60** (plugin never executed / inert until prebuild), **V19-61** (optional-`.eq` cast + empty-result fall-through; ruling), **V19-62** (translation-gate blind spot on `safeMessage`, 0 `studio.*` keys in locales), **V19-63** (`not_pending` collapsed into `definitiveFailure`). No existing A03-owned row edited; V19-50…58 from 16 left as written.

**Items with no new defect found, stated explicitly:** commit hygiene (§1 clean), file disjointness incl. signing guards/releaseManifest untouched (§1), release XML content and its two cleartext assertions (§2 first bullet), no committed generated project files (§2), `app.config.ts` single-line scope (§2), four-outcome coverage and token vocabulary (§3), 42501→FORBIDDEN (§3), rate-limit/advisory-lock preservation (§3), RPC-only reconcile path (§3), blind-resend refusal shape and non-retryability (§3), "no synthetic success" (§3), A02's gate numbers (§0), localization conclusion (§6).

## §8 Blocking / non-blocking split

| blocking | non-blocking (conditions / follow-ups) |
|---|---|
| **V19-59** — do not cut a release containing `f0efdee` before the held batch (≥0037, ideally through 0061/0062) is applied + re-probed; or restrict the pre-read select to live-verified columns. Live resend is broken on current hosted. | A-1/V19-60 prebuild-and-assert; A-2/V19-60 test wiring assertion + generated-file gate; V19-61 drop the optional cast, refuse on unreadable claim; V19-62 add `safeMessage` to the gate scan (or localize the three strings); V19-63 distinct outcome for `not_pending`; §0 note — 134 collected suites at `f0efdee` must be re-attested per wave |

## §9 NOT RUN / NOT VERIFIED (no claim implied)

Full Jest run (forbidden; ~143 s deliberately not repeated); any PGlite/`scripts/db` replay or generator run (forbidden, and A03 is mid-edit); `expo prebuild`/Gradle build (would write `android/`, so AGP merge precedence and the debug-override outcome stay **REPO-INFERRED, not build-proven**); runtime behaviour of the plugin against a real manifest merger; any hosted **write** or schema change; whether the edge function is deployed to live (not probed); per-suite test counts across the full suite (silent logs carry none); A02's skill-invocation ordering (transcript-level); the effective model id; credits/billing.

## §10 Cost actually spent (all local/free)

5 targeted Jest runs (**2.15 s + 3.12 s + 6.82 s + the 17/17 and 5/5 included above**, never the full suite), 1 whole-project `tsc --noEmit` (~30 s, exit 0), 3 read-only hosted catalog probes, `find`/`grep`/`git show` reads (~15), 1 in-memory mutant simulation. Zero paid API/LLM calls; zero writes outside the two documents I own; no `git add`/commit/push.

*End of 17_W1_5_A02_ACCEPTANCE.md — A04, 2026-12-14.*
