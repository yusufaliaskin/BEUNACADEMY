# V19.1 W2 — Instructor directory invitation state, settled from code (A01)

- Predecessor HEAD: `c731844` (A02, `test(contract): register the reviewed 0061 reconcile RPC`). My commits this wave: **`9197daa`** `test(studio): make the invitation claim double filter-aware (W3 TASK 0)` and **`9d1f193`** `studio: keep a rejected invitation send distinguishable from a mapped outcome` (the §11 fix: `src/features/studio/ui/InstructorDirectoryScreen.tsx`, `src/localization/en.ts`, `__tests__/frontend/instructor-invitation-ui.test.tsx`, +84/−6). Both staged by name only, nothing else, no push. The gate attestation in §6 was measured on `9d1f193` with `src/` and `__tests__/` clean.
- Working tree after this turn: the §11 fix is **committed** — **`9d1f193`** `studio: keep a rejected invitation send distinguishable from a mapped outcome`, 3 files by name (`src/features/studio/ui/InstructorDirectoryScreen.tsx` +31/−6, `__tests__/frontend/instructor-invitation-ui.test.tsx` +58, `src/localization/en.ts` +1), total +84/−6, staged by name only, no `git add .`, no push, no stash. `git status --porcelain -- src/ __tests__/` is empty, so nothing of mine is left unprotected in the shared tree. HEAD moved underneath me while I worked: A03 landed `b8ec633` then `4992663` on top of my `9197daa`; both are `scripts/db/**`/docs commits touching none of my files, and my final full-suite gate below was measured at `4992663` + my fix, not at `9197daa`. A03 still owns `scripts/db/**` + `supabase/ROLLOUT_MANIFEST.md` (dirty, untouched by me). `__tests__/services/supabase-contract-usage.test.ts` not touched this turn (A04 auditing). No hosted connection, no prebuild, no install, no push, no nested agent.
- Wave docs ARE versioned — I had it wrong in my previous report. A03's `3d661a2` commits `05_DATABASE_AND_MIGRATIONS.md`, `11_MASTER_HANDOFF.md` and `25_W1_7_DOC_SUPERSESSION.md`, so the `??` I saw on my own files meant nobody had added them yet, not that the tree ignores them. This file is therefore committed with the attestation row below, by explicit path only; `02/04/06/…/19/21` are still untracked and belong to their authors' next commit, not mine.
- Localization reality, per your warning and now verified in the file: `src/localization/en.ts` is `export const EN_STRINGS: Readonly<Record<string, string>>` **keyed by the Turkish source string** (`en.ts:1-6`, e.g. `"Bu davet için yeniden gönderim kapalı.": "Resending is disabled for this invitation."`). Dot-namespaced keys do not exist here, so `grep 'studio.'` returning 0 matches is expected and is **not** evidence of a missing translation.

## 1 Clean-HEAD green baseline (task 1)

Full suite, **default worker count** (no `--maxWorkers=2`), **no `--forceExit`**, `timeout --kill-after=60 900 npx jest --silent`, on `9197daa` with no other uncommitted A01 work:

```
Test Suites: 134 passed, 134 total
Tests:       2 skipped, 834 passed, 836 total
Snapshots:   0 total
Time:        78.716 s
```

**exit code 0.** RAM before 4.7 GB free, after 5.6 GB free — no memory-pressure failure, so the `--maxWorkers=2` re-run was not needed and was not performed. A02's inferred-green claim is now retired: HEAD-only is proven, with the numbers above being the **first gate figure under the new invocation** (my W3 run G measured 61.471 s on the same path but with one suite red, so its total is not comparable as a green gate). The **durable green pair after the §11 fix is 134 suites / 838 tests** (2 skipped), recorded in §6; the 134 / 836 pair above is the `9197daa` snapshot and is what A02's `c731844` claim should have been compared against.

Caveat worth repeating: under 11 workers the *per-suite* seconds in that log are scheduling artifacts (`lesson-table-block` 35.427 s vs 5.876 s at 2 workers). Only isolated runs are valid work measures; do not read a ranking out of a parallel gate log.

## 2 The question as asked: does `:182`/`:190` swallow deferred/retryable into silence?

**Answer: yes, but the swallow is smaller than the gap above it. Two separate defects, one fixed here.**

### 2a `catch(() => null)` — fixed

Before (`InstructorDirectoryScreen.tsx:182-190`):

```ts
const delivery = await resolvedRepo.resendInvitation(invitationId).catch(() => null);
if (delivery?.ok) return { sent: true, invitationId };
const error = delivery && !delivery.ok ? delivery.error : null;
return { sent: false, invitationId,
  notice: error?.safeMessage || UNKNOWN_DELIVERY_NOTICE,   // :188
  retryable: error?.retryable ?? true };                    // :190
```

`resendInvitation` returns a `Result` — every *server* outcome is already an `err(...)`. A **rejection** therefore means the request itself failed (transport/SDK; `functions.invoke` rejects on network failure). That rejection was mapped to `null`, which produced three consequences:

1. `:188` fell through to `UNKNOWN_DELIVERY_NOTICE` — the sentence whose own doc comment (`:53-57`) says "this sentence stays a last resort rather than the default for every failed send" — and the catch made it **exactly** that default.
2. `:190` `?? true` fabricated retryability. `AppError.retryable` is a **required boolean** (`src/contracts/errors.ts:38`, defaulted at `:49-53` from `NETWORK|RATE_LIMIT|UNKNOWN|PENDING`), so `?? true` can only ever fire when there is no error object at all — i.e. only for the swallowed rejection. A thrown **non-retryable** `AppError` (e.g. a `CONFLICT`) was downgraded to `retryable: true` → tone `warning` (`:305`) and **no row lock** (`:304` skipped).
3. The cause was discarded entirely: no distinction between "server refused", "session expired", "socket died".

So: **`retryable` does reach the user — but only for Result errors.** For the rejection path the user was handed an invented value plus a dead-end instruction ("contact your corporate administrator").

### 2b The reconcile contract is unreachable from the product — recorded, NOT fixed

> **SUPERSEDED by §4b (W5, `d61f391`).** The "reaches UI today? no" column below and the heading are the **W2** state, kept as written because later waves quote this file as evidence. Since W5 the affordance exists and every outcome renders; what did NOT change is the reason this section refused in W2: no semantics were invented, and the path still fails closed while `0061` is unapplied on hosted.

`grep -rn "reconcile" src/features/studio/ui/ src/app/studio/` → **0 matches**. `reconcileInvitationDelivery` is called only from `__tests__/services/instructor-admin-invite-error-mapping.test.ts:105-180`. The repository comment at `instructorAdminRepository.ts:308-311` routes the operator "through reconcileInvitationDelivery" when a claim is locked — there is no such control. Consequences per outcome, with the branch that would have to render it:

| RPC outcome | repository mapping | kind | reaches UI today? | what the admin sees |
|---|---|---|---|---|
| `delivered` | `:284-286` | `success` | **no** | nothing — no affordance exists |
| `not_delivered` | `:287` | `definitiveFailure` | **no** | nothing |
| `reconcile_too_soon` | `:288` | `deferred` | **no** | nothing (the deferred/retryable state is absent from the UI entirely) |
| `existing_account` | `:289-291` | `uncertain` | **no** | nothing |
| `not_pending` | `:292-294` | `noLongerPending` | **no** | nothing |
| `nothing_to_reconcile` / `not_found` | `:295-299` | `definitiveFailure` | **no** | nothing |

What the admin actually gets for a stuck delivery comes only from the **resend** error path (`:321-352`), all of it non-retryable `CONFLICT` except the rate limit:

| real user-visible state | source | UI branch |
|---|---|---|
| rate limited → `warning`, resend stays live | repo `:352` (`retryable: true`) | screen `:304-305`, `testID="instructor-action-error"` `accessibilityRole="alert"` (`:540-541`) |
| already delivered → `danger` + row lock | repo `:344` | screen `:304` `lockInvitation`, `:446` `disabled`, `:447` hint |
| delivery unconfirmed → `danger` + row lock | repo `:348` | same |
| claim row hidden/absent → `danger` + row lock | repo `:331` | same |
| claim still holds `delivery_id` → `danger` + row lock | repo `:301` | same |
| schema gap (`delivery_id` missing) → `danger` + row lock | repo `:323` | same |

Two more defects visible in that table, recorded not fixed:

- **`lockedReason` payload is thrown away.** `lockInvitation(id, reason)` (`:132`) stores the *specific* sentence, but the row uses it only as a presence test: `:446 disabled={… lockedReason !== undefined}` and `:447 accessibilityHint={lockedReason ? LOCKED_RESEND_HINT : undefined}`. The admin never learns *why* the row is locked — "already delivered" and "database rollout pending" render identically after the transient bottom-of-page alert scrolls away. Rendering the reason needs a row-level caption decision (visual design), so it is a proposal, not a blind edit.
- **The lock is in-memory only** (`:120`), matching the corrected contract comment at `instructorAdminRepository.ts:32-36` ("process-lifetime only until the batch through 0061/0062"). A reload silently re-enables a row the server considers locked, and the copy does not say so.

## 3 Hosted reality check — **CONFIRMED-EXEC** (was INFERENCE; A02's authorized read-only probe closed it)

Status changed 2026-12-14 in the W4 turn. A02 ran the single `--read-only` SELECT I was not permitted to run (exit 0). Verbatim results, which I did not reproduce and cannot re-verify without a hosted connection:

1. `information_schema.columns` for `delivery_id` / `delivery_requested_at` / `auth_user_id` across `public` → **0 rows**.
2. `to_regprocedure('public.admin_reconcile_instructor_invitation_delivery')` → **false**; `to_regclass('public.instructor_invitations')` → **true**.
3. Migration ledger: **30 applied / head `20261206132044`** — unchanged, nothing applied since the earlier reading.

So the schema-gap chain is confirmed, not inferred: the claim pre-read `.select('id,status,delivery_id')` (`instructorAdminRepository.ts:313-316`) hits an unknown column → `isSchemaMismatch` (`:117-124`) → non-retryable `CONFLICT` (`:321-325`) with `messageKey: 'studio.invitationClaimSchemaUnavailable'` → the screen locks the row and renders that sentence. Corroborated statically in my own tree: the table comes from `supabase/migrations/0035_role_architecture_instructor_workspaces.sql:676` (`CREATE TABLE IF NOT EXISTS public.instructor_invitations`) and 0035 contains **no** `delivery_id` column and **no** invitation function — `grep -c admin_create_instructor_invitation 0035…` → **0**.

**§3 premise "every invitation created today is persisted, never sent, and immediately locked" is WRONG, and the true state is worse.** `admin_create_instructor_invitation` is defined only in `0037_role_and_invitation_integrity.sql:217` (grants at `:584`/`:589`), which the ledger says is unapplied, and `to_regprocedure` confirms the sibling reconcile RPC is absent. So on current hosted the **create call itself** fails (PGRST202 "could not find the function") before any send is attempted: no row is persisted, nothing gets locked, and the admin sees `invite.onError` (`InstructorDirectoryScreen.tsx:228`) inside the dialog. The persisted-but-locked scenario needs the table AND the RPC, i.e. it only becomes reachable once part of the held batch lands. The fail-closed resend refusal described above is what a pre-existing pending row would meet; it is not what today's admin flow does.

## 3a Proximate-cause correction — the Edge Function was never deployed, so the batch alone does not restore delivery

My §3 attributed the outage to the missing column. That is a **proximate** cause only. Verified in source this turn, independent of A02's probe:

- `docs/PROJECT_STATUS.md:390`: "Email delivery Edge Function source is present but **not deployed**."
- `docs/BACKEND.md:174` (item 8): deployment state **not verifiable**, "pending deploy approval", needs `SUPABASE_SERVICE_ROLE_KEY`, `APP_WEB_ORIGINS`, `APP_AUTH_REDIRECT_URL`; and `docs/BACKEND.md:168` (item 2): `SUPABASE_ACCESS_TOKEN` **ABSENT** — so even the deploy state cannot be read without the user's credential.
- `supabase/functions/admin-invite-instructor/index.ts` calls `admin_begin_instructor_invitation_delivery` (`:102`), `finish_instructor_invitation_delivery` (`:148`), `release_instructor_invitation_delivery` (`:157`). Those symbols appear **only** in held migrations: `admin_begin…` → 0037, 0053, 0057, 0058; `finish…` → 0037, 0053; `release…` → 0057, **0061** (A01 correction to the directive's list, which omitted 0061 for `release` and over-attributed it to 0058).

**Consequence: instructor invitation delivery was already impossible on live hosted before `f0efdee`/`5ef3000` (both 2026-12-14, both A02 repository/test changes only), because an undeployed function makes every `functions.invoke` fail regardless of schema.** Our work moved the failure EARLIER and made it typed (a claim pre-read refusal instead of an opaque invoke error); it did not create the outage. **Applying the 29-step batch does not fix delivery** — two separate user approvals are required: (a) the migration batch, and (b) the Edge Function deploy plus its three secrets (and `docs/BACKEND.md:173` item 7 records SMTP as absent too, so `inviteUserByEmail` would still fail without it). Anyone closing "invitation delivery broken" by applying the batch alone will ship the same broken flow with better error copy.

**Not established by me, and labelled accordingly:** I ran no hosted query this wave. The RPC-absence statement above is `to_regprocedure` **false** for the reconcile RPC only (A02, item 2); absence of `admin_create_instructor_invitation` is inferred from 0037 being unapplied in a ledger A02 measured — one read of `pg_proc` would make it EXEC rather than derived, and §8's severity depends on nobody conflating the two tiers.



> **SUPERSEDED ORIGINAL WORDING (kept, not deleted, per the W4 directive).** This is what §3 said before A02's probe. Read it as history; §3/§3a above are the current claims.
>
> `supabase/ROLLOUT_MANIFEST.md:56` lists **`0037_role_and_invitation_integrity.sql` as `DIRECT_SQL+LEDGER_INSERT`, "BATCH step (pending)"**, and 0037 is the migration that adds `delivery_id` (only 0037/0057/0058/0061 mention that column). No hosted probe was permitted this turn, so state this as inference from A02's own contract comment (`instructorAdminRepository.ts:32-36`) plus the manifest:
>
> On current hosted the claim pre-read `.select('id,status,delivery_id')` must fail with a 42703/PGRST204 signature → `isSchemaMismatch` → `retryable: false` `CONFLICT` → the screen locks the row and shows "database update pending" copy.
>
> Which means every invitation created today is persisted, never sent, and immediately locked, and the create dialog closes on `onSuccess` as if the flow completed.
>
> Corrections: the columns/RPC chain is now **CONFIRMED-EXEC**; "persisted, never sent, and immediately locked" is **false** (the create RPC is absent, so nothing is persisted — §3); and "closes as if the flow completed" is **imprecise** (the reason does render — §8).

## 4 The fix (red-first, real output)

`src/features/studio/ui/InstructorDirectoryScreen.tsx`:

- `:9` `import type { AppError }` → `import { AppError }` (needed to normalise a thrown non-`AppError`).
- new `SEND_UNPROVEN_NOTICE` (`:60-65`) with a comment stating why a rejection is not a Result error.
- `:188-209` the catch now preserves the cause: `cause instanceof AppError ? cause : new AppError({ code:'UNKNOWN', messageKey:'studio.invitationSendUnproven', safeMessage: SEND_UNPROVEN_NOTICE, retryable: true })`, and the outcome reads `notice: delivery.error.safeMessage || UNKNOWN_DELIVERY_NOTICE` / `retryable: delivery.error.retryable`. The last-resort sentence survives as a true last resort (empty `safeMessage` only), and a thrown `CONFLICT` now keeps `retryable: false` → danger tone → row lock.

`__tests__/frontend/instructor-invitation-ui.test.tsx` — two new tests driving the real create→send path (`submitInvitation` helper, `testID="instructor-invite-submit"`), 8 → 10 tests:

- *names a rejected send request as unproven instead of reusing the last-resort sentence*
- *honours a non-retryable outcome thrown by the send call instead of inventing retryability* (returns `inv-1`, one of the rendered rows, so the lock is observable through `accessibilityState` + `LOCKED_RESEND_HINT`)

RED, before the screen change:

```
Test Suites: 1 failed, 1 total
Tests:       2 failed, 8 passed, 10 total
Time:        11.929 s
RED_EXIT=1  (outer wall 15 s)
  ● names a rejected send request …  Unable to find an element with text: Davet kaydı oluşturuldu ancak gönderim isteği tamamlanamadı…
  ● honours a non-retryable outcome …  Unable to find an element with text: Davet teslimatı hâlâ doğrulanamadı; yeniden gönderim kilitli.
```

Both rendered DOM dumps contained `…kurumsal yöneticinizle iletişime geçin.` — the last-resort sentence — which is the swallow, printed, not argued.

GREEN, after, including neighbours that could regress:

```
npx jest --runTestsByPath instructor-invitation-ui | v15-studio-ui | instructor-admin-invite-error-mapping | translation-coverage
Test Suites: 4 passed, 4 total
Tests:       44 passed, 44 total
Time:        11.531 s        GREEN_EXIT=0
npx tsc --noEmit            TSC_EXIT=0 (31 s)
npx eslint <3 changed files> --max-warnings=0   ESLINT_EXIT=0
```

No test was weakened and no assertion was removed; the 8 pre-existing tests still pass unchanged, which also re-confirms the W3 TASK 0 filter-aware double. All three files are committed together as `9d1f193` so the red-first pair (test + screen + `en.ts` key) cannot be separated by a later partial stage.

## 4a W4 fix — draft preservation on a refused send (`a3b70c9`), red-before / green-after

`src/features/studio/ui/InstructorDirectoryScreen.tsx` `onSuccess` now splits: `setInviteError(null)` first, then the `outcome.sent` branch owns `setInviteOpen(false)` + the six field resets + `reportDone`, and the `else` branch keeps the form open, still calls `lockInvitation` for non-retryable outcomes and still calls `reportProblem`; `refresh()` runs once after the branch, so both paths refetch. No copy changed, no `messageKey` added, `revoke`/`toggleStatus`/`onError` untouched.

`__tests__/frontend/instructor-invitation-ui.test.tsx` grew 10 → 15 tests: a `claimError` option on the double so the claim pre-read can return the 42703 signature, `submitSchemaLockedInvite` / `schemaLockedRepo` helpers, and five cases — schema-gap render proof, entered-address preservation, form-stays-open, row-lock-with-open-form, and the success-branch guard that the change must not alter the `sent` path.

RED at `d5d0278` (test file dirty, screen unmodified, no stash):

```
Test Suites: 1 failed, 1 total
Tests:       2 failed, 12 passed, 14 total
Time:        19.87 s          RED_EXIT=1
  ● keeps the entered address in the form after a refused send so a retry needs no retyping
      Unable to find an element with accessibility label: Eğitmen adı
  ● keeps the create form open and still offers a retry after a refused send
```

The `Eğitmen adı` miss is the unmounted `BottomSheet`, i.e. the input loss, printed. **The other three new cases passed pre-change and that is the expected result:** the render proof and the row-lock assertions document behaviour that already worked, which is what refuted my §8 "silent success" wording (§8), and the success-branch guard exists to catch a future regression. I am not claiming five reds.

GREEN at `a3b70c9`:

```
Test Suites: 1 passed, 1 total
Tests:       15 passed, 15 total
Time:        18.585 s         GREEN_EXIT=0
neighbours (invitation-ui + v15-studio-ui + services/instructor-admin-invite-error-mapping + translation-coverage)
Test Suites: 4 passed, 4 total · Tests: 49 passed, 49 total · Time: 16.787 s   NEIGH_EXIT=0
npx tsc --noEmit                                                          TSC_EXIT=0
npx eslint <2 changed files> --max-warnings=0                              ESLINT_EXIT=0
```

An earlier neighbour run reported `1 failed, 3 passed / 28 passed` with **zero failing tests** — my own path error (`__tests__/studio/instructor-admin-invite-error-mapping.test.ts`; the file is under `__tests__/services/`), ENOENT at suite load, not a product regression. The suite also inherited a wrong path inside a comment in this test file, corrected in `a3b70c9`.



## 4b W5 T3(a)+T3(b) — the reconcile affordance and per-row in-flight state (`d61f391`), red-before / green-after

**How this relates to §2b, stated so the record does not contradict itself.** §2b refused to build a reconcile affordance because it would have meant *inventing* delivery semantics against an unapplied `0061`. This turn does not invent any. It consumes A02's already-landed typed union (`InstructorDeliveryOutcome`, `instructorAdminRepository.ts:47-52`) and adds no client-side fallback, no optimistic state and no unlock on any error path. The §2b objection was against fabricating a contract; what ships here is a reader of an existing one, and it fails closed while that contract is absent server-side.

### T3(a) — outcome → UI mapping (post-W5 anchors, `InstructorDirectoryScreen.tsx`)

`reconcileDelivery` `:384-434`; the affordance renders only on a locked pending row (`:569`), because a locked row is the dead end the operator has no way to resolve.

| RPC `outcome` | repo kind | screen branch | channel | effect on the row's resend lock |
|---|---|---|---|---|
| `delivered` | `success` | `:392-396` | `reportDone` → polite caption, **not** `alert` | **stays/sets locked** — a proven claim means a second send would double-invite |
| `not_delivered` | `definitiveFailure` with `previousDeliveryId !== null` | `:398-405` | `reportProblem({tone:'warning'})` → `alert` | **unlocked** — the only branch that frees a send |
| `nothing_to_reconcile` | `definitiveFailure` with `previousDeliveryId === null` | same branch, null arm | `reportDone` → polite | unlocked, but as a status, not a failure |
| `reconcile_too_soon` | `deferred` | `:406-411` | `reportDone` → polite; `instructor-action-error` absent | **lock untouched**; the check button becomes `disabled` with `RECONCILE_TOO_SOON_HINT` (`:577-578`) so the screen cannot invite another press |
| `existing_account` | `uncertain` | `:412-415` | `reportProblem({tone:'danger'})` → `alert` | stays/sets locked |
| `not_pending` | `noLongerPending` | `:418-421` | `reportDone` → polite (V19-63: terminal ≠ failed) | unlocked; `refresh()` drops the row from the pending card |
| `not_found` / unmapped token / `42501` / **RPC absent** | `err(AppError)` | `onError` `:427-432` | `alert`, tone from `error.retryable` | **never unlocked** |

`refresh()` runs on both `onSuccess` and `onError` (`:424`, `:431`), so the list reflects the server's answer either way. A reconcile press can never reach the Edge Function: asserted by `expect(fake.invoke).toHaveBeenCalledTimes(1)` in the new cases, i.e. only the earlier refusal called it.

**Strings added, verbatim** (module consts `:79-85` under the comment block starting `:66`, plus the label literal `:573`; all eight have `en.ts` entries because `languageStore.ts:200` is an exact-match lookup and an untranslated rendered string ships Turkish to English users):

- `"Teslimatı kontrol"` — the button label. This one **is** scanned by `translation-coverage.test.ts:26` (it matches `label\s*=\s*["']…`), so its key is gate-enforced, not optional.
- `"Teslimat doğrulandı: davet e-postası iletildi. Yeni bir gönderim gerekmez."`
- `"Önceki gönderim teslim edilmemiş; daveti yeniden gönderebilirsiniz."`
- `"Bu davet için kayıtlı bir teslimat denemesi yok; yeniden gönderim açık."`
- `"Teslimat sonucu henüz kesinleşmedi; bu davet için kontrol bir süre kapalı tutuluyor. Yeniden gönderim kilidi değişmedi."`
- `"Teslimat kontrolü için çok erken; bu davet için kontrol kapalı."` — the `accessibilityHint` of the cooled-off button
- `"Bu e-postada zaten bir hesap var; teslimat doğrulanamadı, yeniden gönderim kilitli kaldı."`
- `"Davet bekliyor durumunda değil; yeniden gönderim kilidi kaldırıldı."`

The screen has exactly two feedback channels (`actionNotice` polite/success `:631-635`, `actionFeedback` `accessibilityRole="alert"` `:636-640`); there is no neutral-alert slot, so "not a failure" can only be expressed by the polite channel. That is a primitive limitation, not a styling choice — same root cause as the §9 proposal.

**Honest hosted caveat (CONFIRMED-EXEC via A02's probe, quoted in §3, not reproduced by me).** On live hosted today `to_regprocedure('public.admin_reconcile_instructor_invitation_delivery')` → **false**, so a real press does not return an outcome: PostgREST rejects with SQLSTATE `42883`, `mapSupabaseError` has no `42883` entry (`errors.ts:111-127`), the message matches no domain token (`errorMapper.ts:111-147`) and there is no HTTP `status` on the payload, so it lands on `UNKNOWN` → `DEFAULT_MESSAGES.UNKNOWN.safeMessage` = *"Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin."* with `retryable` defaulting to **true** (`errors.ts:49-54`). Consequences, both verified by the `fails closed when the reconcile RPC is not installed` case: the resend lock survives (fail-closed holds) and no send is attempted. Two residual defects belong to A02's layer, not this screen, and I did not patch them: (1) the operator sees a *generic* sentence rather than the schema-gap one the resend path already has (`instructorAdminRepository.ts:321-325`), because `isSchemaMismatch` is module-private; (2) that generic sentence literally invites another press ("Lütfen tekrar deneyin"), which is exactly what the deferred branch is designed not to do. Fixing either needs the repository to classify `42883`, so it is recorded as a finding rather than duplicated in UI code.

**Limits of the typed union I could not resolve:** `not_delivered` and `nothing_to_reconcile` both map to `definitiveFailure`, distinguished only by `previousDeliveryId !== null`. A `not_delivered` row whose `previousDeliveryId` is null is indistinguishable from `nothing_to_reconcile`, so it renders the "no recorded attempt" sentence — a benign but real copy mismatch. Distinguishing them needs the repo to expose the token (A02's file).

### T3(b) — per-row in-flight state

`inviteAction: {kind,id} | null` (single slot, screen `:453`/`:466` in W4 numbering) → `inviteActions: Record<string, 'resend'|'cancel'|'reconcile'>` `:151`, with `beginInviteAction` `:178` / `endInviteAction` `:180` (kind-checked clear, so a late settle for row A cannot erase row B's busy flag). `toggleStatus` now keys on `statusActions: Record<string,true>` `:152`; the mutation definition is untouched and the flag clears through the per-mutate option `toggleStatus.mutate(entry, { onSettled: … })` `:662`.

Race behaviour, explicitly: two different rows toggle independently (both `busy`, neither blocked). A second press on the row being toggled is blocked because `Button` composes `isDisabled = disabled || loading` (`Button.tsx:53`) into `accessibilityState` (`:109`). If a press slips in before the state commits, the mutation is re-entrant and both calls compute the target from the **same rendered `entry`**, so they request the *same* `p_status` — idempotent outcome, no flip-flop; `endStatusToggle` is keyed by id and idempotent, so the first settle clears correctly.

**Layout risk introduced:** a locked row now carries three `size="sm"`, `default`-label buttons. `styles.inviteActions` gained `flexWrap:'wrap', justifyContent:'flex-end'` (`:764`) rather than letting the third button clip. That is a defensive guess, **NOT_RUN_DEVICE** — no phone/browser pass was made this turn.

### Deliberately left open

- The check affordance only appears on rows the client has locked. A lock lost across remount (V19-59: `lockedInvitations` is process-lifetime) hides it until the next refusal re-locks the row; making it unconditional was rejected to avoid a third button on every pending row, and the durable fix is the hosted batch (§3a), not more UI.
- The `deferred` cooloff never expires inside a session — it clears only on remount. Expiring it needs a timer, and this screen deliberately has none.
- §9 (`ListRow` third text slot) is still a proposal: the `lockedReason` payload and the new cooloff reason both remain invisible per row.

## 5 V19-62 gate blindness — proven empirically, not inferred

I added the user-facing string in the file's actual shape (`en.ts:1441`, Turkish source → English). Then I tested whether the gate would have caught me had I forgotten:

1. backed up `en.ts` (`.argon/w3/en.ts.bak`),
2. deleted exactly that one key line (`grep -c` went 1 → 0),
3. ran the real gate: `Test Suites: 1 passed, 1 total · Tests: 1 passed · Time: 1.932 s · exit 0`,
4. restored the file (md5 identical to backup, key count back to 1).

**Verdict: the gate is blind to this string position.** `translation-coverage.test.ts:25` matches only `(label|title|description|placeholder|helperText|message)[=:]` and JSX text nodes; a top-level `const … = 'Turkish'`, and any `safeMessage:` value, is invisible to it. So an EN-locale admin reads my new sentence in Turkish unless I remember the key by hand — and the same is already true of all six repository `safeMessage` sentences in §2's table, plus `UNKNOWN_DELIVERY_NOTICE` and `LOCKED_RESEND_HINT` (the latter *is* keyed, at `en.ts:1440`, by hand).

**W4 follow-up, measured with `grep` on `src/localization/en.ts`:** of the sentences the schema-gap path can render, `UNKNOWN_DELIVERY_NOTICE` **has** a key (`en.ts:1445`) and `LOCKED_RESEND_HINT` has one (`en.ts:1440`), but the repository's own strings do **not**: `Davet teslimat kilidi bu sürümde okunamıyor; …` (`instructorAdminRepository.ts:323-324`) → 0 matches, and `Bekleyen davet bulunamadı.` (`:296-297`) → 0 matches. An English-locale admin therefore reads Turkish for exactly the two states that explain why sending is impossible. I did **not** add those keys: they belong to A02's repository layer, the W4 directive forbade new copy, and the fix needs a decision about whether repository `safeMessage` values become gated at all (§5 recommendation) rather than two more hand-maintained lines. **Recommendation to A02/owner of `src/features/studio/data/**`:** add both keys verbatim, or move these sentences into a position the scanner sees.

Recommendation stands, now with a reproduction: widen the scanner in **W6, red-first** — add a fixture string in a non-gated position (`safeMessage:`) and show the suite green, then extend the property list (at minimum `safeMessage`, `notice`, `accessibilityHint`, `subtitle`, `text`) and show it red-then-green. Add the three-way literal/key/test equality check from §6 to the same suite so a drifted spelling cannot ship. Widening it in-place today would light up an unknown number of pre-existing violations across `src/features/**`, which is exactly the kind of unbounded diff that should not land mid-wave alongside A03's live rollout work.

## 6 Verification log

**Line-number drift warning for later waves:** every `InstructorDirectoryScreen.tsx` cite in §2–§4 is the **W2** numbering. `a3b70c9` inserted 7 lines into `onSuccess`, so everything after `:210` shifted. Current (post-W4) anchors: `lockedInvitations` state `:126`, `reportProblem` `:134-137`, `lockInvitation` `:138`, invite `onSuccess` `:211-233` with `setInviteOpen(false)` inside the sent branch at `:218`, `lockInvitation(outcome…)` `:230`, `reportProblem({tone…})` `:231`, create `onError` `:235`, dialog caption slot `:414`, `const lockedReason` `:440`, row `disabled` `:453`, row `accessibilityHint` `:454`, `actionFeedback` render `:553-557`, `actionNotice` render `:548-552`. Re-derive before quoting §8/§9 numbers in a new turn.

**Post-W5 anchors (supersede the line above for anything after `:120`):** `inviteActions` `:151`, `statusActions` `:152`, `reconcileCooloff` `:155`, `beginInviteAction`/`endInviteAction` `:178-185`, `beginStatusToggle`/`endStatusToggle` `:186-192`, `startReconcileCooloff` `:193`, reconcile consts `:79-85`, `reconcileDelivery` `:384-434` (`onSuccess` arms `:392/398/406/413/418`, `onError` `:427`, `onSettled` `:433`), row `const rowAction`/`coolingOff` `:547-548`, resend `disabled` `:561`, check button `:569-586`, toggle `loading` `:656` and per-mutate `onSettled` `:662`, `actionNotice` render `:680-684`, `actionFeedback` render `:685-689`, `styles.inviteActions` `:764`.

| step | command | exit | result |
|---|---|---|---|
|---|---|---|---|
| commit | `git add __tests__/frontend/instructor-invitation-ui.test.tsx && git commit` | 0 | `9197daa`, 1 file, +11/−4 |
| baseline | `timeout --kill-after=60 900 npx jest --silent` (default workers) | **0** | 134/134 suites, 834+2 skipped of 836, 78.716 s |
| red | `--runTestsByPath __tests__/frontend/instructor-invitation-ui.test.tsx` | **1** | 2 failed / 8 passed, 11.929 s |
| green | `--runTestsByPath` ×4 (mine, v15-studio-ui, invite-error-mapping, translation-coverage) | **0** | 4 suites / 44 tests, 11.531 s |
| typecheck | `npx tsc --noEmit` | **0** | clean, 31 s |
| lint | `npx eslint <changed files> --max-warnings=0` | **0** | clean |
| HEAD attestation | `timeout --kill-after=60 900 npx jest --silent` + `npx tsc --noEmit`, **clean HEAD, default workers, no `--forceExit`, no timeout edit**, marker written to `.argon/w2/jest-after-w2.done` | jest **0**, tsc **0** | `Test Suites: 134 passed, 134 total` · `Tests: 2 skipped, 836 passed, 838 total` · `Snapshots: 0 total` · `Time: 89.371 s` (wall 92.9 s). Zero `FAIL` lines, zero "did not exit" warnings. **Free RAM 3392 MB before → 4259 MB after jest → 3956 MB after tsc**, so the run was not memory-starved at the sampling points. Two honesty notes: (a) `git rev-parse HEAD` is captured at the END of the script, so the marker reads `3d661a2` — A03's docs-only supersession commit (`05_DATABASE_AND_MIGRATIONS.md`, `11_MASTER_HANDOFF.md`, `25_W1_7_DOC_SUPERSESSION.md`, +439/−0, no `src/` or `__tests__/` file) landed at 18:03:24 while my gate was finishing; the tree that jest actually executed was `9d1f193`, and `git status --porcelain -- src/ __tests__/` was empty throughout, so the attestation stands for my commit. (b) Mid-run I sampled `os.freemem()` at **267 MB** with 15 live `node.exe` processes, i.e. the ~11-worker default DID graze the 2 GB floor your rule protects — the run still exited 0 with no heap error, which is data for V19-70 but also means a single sample before/after can hide the trough. Sample during the run, not only around it. |
| gate-blindness experiment | delete `en.ts` key → `--runTestsByPath translation-coverage` | **0** | gate passed with the key absent (blindness proof, §5) |
| restore | `cp .argon/w3/en.ts.bak src/localization/en.ts` | 0 | md5 identical to backup, key count back to 1 |
| final | `timeout --kill-after=60 900 npx jest --silent` (default workers, no forceExit) with the §11 fix in the tree, at HEAD `4992663` | **0** | `Test Suites: 134 passed, 134 total` · `Tests: 2 skipped, 836 passed, 838 total` · `Snapshots: 0 total` · `Time: 67.207 s, estimated 74 s` — no `FAIL` line, no "did not exit" warning; the test total is 836 → **838** because of my two new cases, so the §1 baseline pair (134 / 836) is superseded by (134 / 838) as the green gate figure for this commit |
| commit | `git add <3 files by name> && git commit` | **0** | `9d1f193`, 3 files, +84/−6; `git status --porcelain -- src/ __tests__/` empty afterwards |
| string sync | `node .argon/w3/sync-check.cjs` | **0** | screen literal ≡ `en.ts` key ≡ test literal, and the key has a non-empty English value. Nothing in the repo checks this: because the gate is blind to `const … = '…'` positions (§5), a drifted Turkish spelling between the screen and the dictionary would ship green and render Turkish in EN locale. The check is a throwaway script in the gitignored `.argon` tree, not a permanent gate — fold it into the W6 widening instead of leaving it here. |
| W4 red | `timeout --kill-after=60 300 npx jest --runTestsByPath __tests__/frontend/instructor-invitation-ui.test.tsx` at `d5d0278`, screen unmodified, no stash | **1** | 2 failed, 12 passed, 14 total, 19.87 s — see §4a for the two failure messages |
| W4 green | same command after the screen change | **0** | 15 passed, 15 total, 18.585 s |
| W4 neighbours | `--runTestsByPath` ×4 (invitation-ui, v15-studio-ui, **services**/instructor-admin-invite-error-mapping, translation-coverage) | **0** | 4 suites / 49 tests, 16.787 s (first attempt exited 1 on my own wrong path → ENOENT, §4a) |
| W4 typecheck / lint | `npx tsc --noEmit` · `npx eslint <2 files> --max-warnings=0` | **0** / **0** | clean; tsc log 0 bytes |
| W4 code commit | `git add` 2 paths by name | **0** | `a3b70c9` — screen + test only; A03's dirty `scripts/db/gen-rollout-manifest.cjs` and `verify-migration-safety.cjs` verified excluded via `git diff --cached --name-only` |
| **W4 full gate** | `timeout --kill-after=60 900 npx jest --silent` (default workers, no `--forceExit`) + `npx tsc --noEmit` on clean `a3b70c9`, separate redirections, marker `.argon/w2/jest-after-w4.done` | jest **0**, tsc **0** | `Test Suites: 134 passed, 134 total` · `Tests: 2 skipped, 841 passed, 843 total` · `Snapshots: 0 total` · `Time: 85.018 s, estimated 87 s` (wall 89 s). 0 `FAIL` lines, 0 "did not exit". 838 → **843** = my five new cases. **Per V19-71 these durations carry no performance conclusion** — A03/A04 were live. RAM: after-jest 4933 MB, **min-during 225 MB** across 44 samples at 2 s; `RAM_BEFORE` was lost to a shell bug (my `node … &` followed an `&&` chain, backgrounding the assignments) and is recorded as UNRECOVERABLE in the marker's erratum rather than guessed — the same bug that made §6's earlier `HEAD:` field read `3d661a2`, now captured from an independent `git log` check as `a3b70c9`. |
| W5 secret scan (docs) | `grep -nEio "[a-z0-9]{15,20}\.supabase\.(co\|in)\|supabase\.co\|Bearer …\|eyJ…\|sbp_…\|service_role\|anon_key\|access_token\|postgres(ql)?://\|[A-Za-z]:[\\/]+Users[\\/]+…\|yusuf\|/c/Users/…"` over `02_COMPLETE_SCREEN_MATRIX.md` + `15_W3_RENDER_PERF_ANALYSIS.md` | **1 / 1** (no match) | One hit before staging: `15_W3_RENDER_PERF_ANALYSIS.md:136` carried `C:\Users\<operator>\.qoder\plugins\cache\…` (username elided here as well) — a username-bearing absolute path, not a credential. Redacted to `~\…` in the same file and re-scanned clean. Baseline note: tracked docs already contain such paths (`docs/DEVELOPMENT.md:71`, `docs/BACKEND.md:178`, `docs/contracts/brand-source.md:21`), so this was a hygiene improvement, not the removal of a leak. No project ref, no JWT/PAT shape, no connection string in either file. The same scan over this record file matched only **names**: `SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_ACCESS_TOKEN` as cited requirements (`:96`, `:325`) and my own grep pattern text inside this row (`:282`), i.e. a self-match; no value appears anywhere, and the username path quoted in this row is now elided too. |
| W5 docs commit | `git add <2 doc paths by name> && git commit` | **0** | `335d178`, 2 files. Immediately after, `git status --porcelain` showed only my test file (mid-flight) plus other agents' untracked docs (`04`, `12`, `14`, `docs/antigravity-discovery/`) — nothing of theirs staged by me. |
| W5 red | `npx jest --silent --runTestsByPath __tests__/frontend/instructor-invitation-ui.test.tsx` at `1404084`-derived tree (screen unmodified, no stash) | **1** | **13 failed, 14 passed, 27 total**, 15.345 s — 10 reconcile cases (button absent), 2 toggle cases (all rows greyed), and the 2 inherited assertions that encoded the coarse grey-out. Full log `.argon/w2/red-w5.log`; the "unlocked row has no check button" case passed pre-fix as expected, since it asserts an absence. |
| W5 green | same command after the screen change | **0** | **27 passed, 27 total**, 13.956 s (`.argon/w2/green-w5.log`) |
| W5 neighbours | `--runTestsByPath` ×5 (translation-coverage, localization, **services**/instructor-admin-invite-error-mapping, services/admin-invite-delivery, studio/v15-studio-ui) | **0** | 5 suites / 51 tests, `.argon/w2/neighbours-w5.log` — proves the 8 new EN keys satisfy the coverage gate and that no repository-layer expectation moved |
| W5 lint | `npx eslint <3 files> --max-warnings=0` | **0** | clean, `.argon/w2/eslint-w5.log` 0 findings |
| **W5 full gate** | `bash .argon/w2/gate-w5.sh` → `npx jest --silent` (default workers, no `--forceExit`, no timeout edit) then `npx tsc --noEmit`, separate redirections, marker `.argon/w2/jest-after-w5.done`, free-RAM sampler as its own background statement writing `.argon/w2/ram-trace-w5.txt` | jest **0**, tsc **0** | `Test Suites: 134 passed, 134 total` · `Tests: 2 skipped, 853 passed, 855 total` · `Snapshots: 0 total` · `Time: 77.25 s` (script wall 120 s incl. tsc). 0 `FAIL` lines, 0 "did not exit". 843 → **855** = my 12 new cases. `HEAD_START` ≡ `HEAD_END` = `335d178`, so the tested tree is exactly the docs commit plus the three files I then committed as `d61f391` (recorded in `DIRTY_START`). RAM: **3252 MB before → 4588 MB after**, **min-during 292 MB** over 60 samples at 2 s — the default-worker run again crosses under the ~2 GB floor your rule protects, which is a second datum for V19-70 (green, but not evidence of headroom). Per V19-71 the durations carry no performance conclusion; A03/A04 were live throughout. Teardown lesson recorded: the marker is now written **before** `kill`/`wait` on the sampler, because the `wait` blocked a few seconds past the gates and made the finished artifact look absent. |

## 7 Claims from my earlier turns that I now believe were wrong

Recorded here rather than silently edited, because later waves quote this file as evidence.

1. **"Wave docs are untracked, so I left my reports uncommitted."** Wrong. A03's `3d661a2` tracks `05_DATABASE_AND_MIGRATIONS.md`, `11_MASTER_HANDOFF.md` and `25_W1_7_DOC_SUPERSESSION.md`; the `??` I saw on `02/04/06/…/23` meant their authors had not added them yet. I have now committed this file (`5235754`). `19_W3_MEASUREMENTS.md` is still untracked and is mine — it should land in the same convention; say so and I will add it, or A04 may prefer it in its own commit.
2. **"Free RAM before 4.7 GB, after 5.6 GB, therefore not memory-pressured."** The before/after pair is insufficient: mid-run in the §6 attestation I sampled **267 MB free with 15 live `node.exe` processes**, so the ~11-worker default grazes the 2 GB floor your rule protects and a run can be green while an interleaved agent is starved. The correct attestation samples during the run.
3. **"The `catch(() => null)` swallow is the defect."** It is one of two, and the smaller one. The larger is that the entire reconcile contract is unreachable from the product (§2b) and that the create path reports success-shaped closure for a provably unsent invitation (§8). §2's opening line already says this; my earlier verbal summary did not.
4. **"§8: the UI closes the dialog as if the send succeeded, so the admin gets no reason."** REFUTED by my own W4 render test. `reportProblem` (`:224`) renders the mapped `safeMessage` with `accessibilityRole="alert"` (`:546-550`) and the file has no `setTimeout`/`useEffect`, so the alert is not even auto-dismissing — it is detached and overwritable, not absent. The real defect is draft loss, which is what `a3b70c9` fixes. Severity was overstated (HIGH → MEDIUM for the UI half); the HIGH belongs to §3a.
5. **"Every invitation created today is persisted."** Wrong and worse than I said: the create RPC `admin_create_instructor_invitation` is defined only in unapplied 0037 (`:217`), absent from 0035, so creation itself cannot succeed on current hosted.
6. **The directive's own migration list needs one correction:** `release_instructor_invitation_delivery` appears in 0057 and **0061**, not 0058 (`grep -rln` over `supabase/migrations/`); `finish_instructor_invitation_delivery` is 0037 + 0053 only. The conclusion (all inside the held batch) is unaffected.
7. **Unchanged and still standing:** the §1 baseline numbers, the §2a mechanism analysis, the §4 red/green pair, the §5 blindness reproduction, and the refusal to add reconcile UI against an unapplied `0061`.
8. **Item 7's last clause is now partly overtaken by my own work, and I am recording it as a reversal rather than editing it away.** In W5 I did wire the reconcile affordance (§4b). What changed is not my read of the schema — `0061` is still unapplied and §3a still says the batch plus the function deploy plus SMTP are all required — but the directive this turn asked for a consumer of the typed contract with no client-side fallback, which is a different thing from the bulk "reconcile everything" control I refused to fabricate in W2. If the no-fallback rule had been broken (an optimistic unlock, a locally-inferred outcome), item 7 would be the correct verdict and §4b would have to be reverted.
9. **"Two assertions in my own suite were right."** They were only right about the old design: `instructor-invitation-ui.test.tsx:152` and `:227` asserted that a neighbour row shows `disabled: true` while another request runs, i.e. they pinned the screen-wide grey-out as intended behaviour. Both were inverted in W5, which is the clearest evidence that a green suite can encode a defect.
10. **Gate-teardown instrumentation, self-reported:** the W5 `wait` on the RAM sampler held the script open a few seconds after both gates had exited, so my first `cat` of `.argon/w2/jest-after-w5.done` failed and I nearly reported the attestation as lost. The file existed (mtime 18:39) with every field populated, including the `RAM_BEFORE` my W4 subshell bug had destroyed. The script now writes the marker before teardown. No exit code was suppressed or inferred at any point.


## 8 FINDING FOR A04 TO REGISTER — a refused first send discards the operator's typed invitation draft, and the reason renders only as a detached page-level alert

**Rewritten 2026-12-14 (W4). The previous title of this section was "every instructor invitation created today is saved, unsent and row-locked, and the UI closes the dialog as if it succeeded" — that framing is REFUTED by my own render proof and is kept here only as history; see §3 for the corrected hosted chain.**

**Severity proposed: MEDIUM for the UI defect below (data-entry loss on a recoverable failure), HIGH for the deployment finding in §3a (instructor invitations cannot be delivered on live hosted at all, and applying the batch alone will not change that). Status: UI defect CONFIRMED-IN-CODE and FIXED in `a3b70c9`; §3a CONFIRMED-IN-CODE, un-fixed by design. Evidence tier: source reads + RNTL render proof; still zero hosted queries from A01.**

**What the code actually did at `InstructorDirectoryScreen.tsx:211-227` (W2 state, cited line by line):**

- `:212` `setInviteOpen(false)` and `:213-218` the six field resets ran **unconditionally**, before `:220 if (outcome.sent)`.
- `:223` `if (!outcome.retryable) lockInvitation(outcome.invitationId, outcome.notice)` and `:224` `reportProblem({ tone: outcome.retryable ? 'warning' : 'danger', text: outcome.notice })`.
- `:546-550` renders that feedback as `<Text variant="caption" tone={actionFeedback.tone} accessibilityRole="alert" testID="instructor-action-error">`, and the file contains **no `setTimeout` and no `useEffect` at all** — so the alert is NOT a timed toast. It persists until the next `reportDone`/`reportProblem` overwrites it (`:130-137`).
- Therefore the reason **does** reach the tree. My "closes as if the send succeeded" wording was wrong: the accurate defects are (i) the draft is destroyed, so a retry needs full retyping, and (ii) the reason appears after both list cards at the bottom of a scrolling screen, spatially detached from the row it explains, and is silently overwritten by the operator's very next action.

**Proved by rendering, not argued:** `__tests__/frontend/instructor-invitation-ui.test.tsx` now drives the repository's `studio.invitationClaimSchemaUnavailable` path (42703 on the claim pre-read, `instructorAdminRepository.ts:317-325`) through the real create → send flow. `renders the schema-gap refusal in the tree so the safeMessage is not a dead string` asserts the exact sentence appears with `accessibilityRole="alert"` and that `fake.invoke` was never called (fail-closed). That test was **green before** the W4 fix, which is the direct refutation of the silent-success claim and simultaneously the V19-76 render proof for a `safeMessage:` string the `translation-coverage.test.ts:25` regex cannot see. The two input-preservation tests were **red before** (`Unable to find an element with accessibility label: Eğitmen adı` — the unmounted form) and are green after.

**What A02's probe settled about the original chain:** the `delivery_id` columns are absent (0 rows) and the reconcile RPC does not exist (`to_regprocedure` false), so the schema-gap refusal is real and reachable for any pre-existing pending row. What it does **not** support is "created today": `admin_create_instructor_invitation` itself arrives only with unapplied 0037 (`0037_role_and_invitation_integrity.sql:217`, absent from 0035), so creation fails first and nothing is persisted. §3 states both tiers.

**Resolutions — the split matters, and I implemented only the UI half:**

1. **Ops (not mine, two approvals):** apply the held migration batch **and** deploy `admin-invite-instructor` with `SUPABASE_SERVICE_ROLE_KEY` / `APP_WEB_ORIGINS` / `APP_AUTH_REDIRECT_URL` **and** supply SMTP (`docs/BACKEND.md:168`, `:173`, `:174`). Any subset leaves delivery broken. Registering this as one item called "apply the batch" would be wrong.
2. **UI (done in `a3b70c9`):** the success branch alone consumes the draft; a refused send keeps the dialog and its values open, still calls `refresh()`, still reports with the mapped tone, and still locks the row when the outcome is non-retryable. No copy changed and no new `messageKey` was introduced, so the translation gate stays satisfied by existing keys.
3. **UI (open, needs the §9 decision):** the reason is still not rendered **per row**, because `ListRow` has no third text slot, and `lockInvitation`'s stored reason is still used only as a presence test. §9 is the proposal; it is not an edit and it is not part of `a3b70c9`.

A04: the registerable defect is **"refused invitation send discards the draft and detaches its reason"**, fixed in `a3b70c9` for the draft half, plus the separate HIGH ops finding in §3a. Do not close §3a with the migration batch alone, and do not credit my §4 commit with fixing either one — §4 addressed the thrown-rejection swallow only.


## 9 PROPOSAL (not an edit) — surface the stored `lockedReason` per row

`lockInvitation(id, reason)` (`:138`, state at `:126`) already stores the specific sentence; the row uses it only as a presence test (`:453`, `:454` — post-`a3b70c9` numbering, see the drift note in §6), so "already delivered", "claim holds a delivery id" and "database rollout pending" render identically once the page-level alert (`:553-557`) is overwritten by the next action. Blocked on a layout decision, so it stays a proposal with token-level specifics:

- **Primitive/slot:** `ListRow` (`src/design-system/primitives/ListRow.tsx:8-20`) exposes `title`, `subtitle`, `leading`, `trailing`, `onPress`, `disabled`, `accessibilityLabel`, `titleTestID`, `subtitleTestID` — **there is no third text slot.** Two options: (a) add `caption?: string` + `captionTone?: TextColorTone` + `captionTestID?: string`, rendered inside `styles.body` (`ListRow.tsx:44-65`, which is a `gap: 2` column) as `<Text variant="caption" tone={captionTone ?? 'secondary'} numberOfLines={2} ellipsizeMode="tail">`; or (b) no primitive change — fold the reason into the existing `subtitle` string. I prefer **(a)** because (b) overloads one node for two meanings and forces `tone="secondary"`, which cannot express a `danger` lock; the primitive is mine to extend, but the new prop changes a shared component used across the app, so it needs design sign-off rather than a unilateral edit.
- **Tokens for the row-level caption:** `variant="caption"` from `TYPOGRAPHY_SCALE` (`src/design-system/primitives/Text.tsx:48`) with `tone="danger"` (same pairing the dialog already uses at `:414`); vertical rhythm via `styles.body` `gap: 2`, not a new literal; if a new gap is wanted it must come from `SPACING` (`xs 4 / sm 8 / md 12 / lg 16`, `src/design-system/tokens/spacing.ts:6-16`) — no bare px.
- **Accessibility:** the caption must carry the reason *and* the hint must stay, because `accessibilityHint` is what a screen reader announces on focus of the disabled control (`:447`), whereas the caption is visual. Give it `accessibilityRole="text"`-equivalent exposure by keeping it inside the row's accessible subtree, and prefer a `titleTestID`-style `instructor-invitation-lock-reason-${entry.id}` handle so RNTL can assert per-row without regex-scraping text.
- **Tablet / width behaviour:** use the existing live metrics, not a new breakpoint. `useWindowSizeClass()` (`src/design-system/layout/useWindowSizeClass.ts:145`) gives `isCompact` (`< 600`, `:126`), `isMediumOrLarger` (`>= 600`, `:127`), `isExpandedOrLarger` (`>= 840`, `:128`), `columns` (`:94`) and `WINDOW_BREAKPOINTS` (`compactMax 599 / mediumMax 839 / expandedMax 1199`, `:34-39`). Two consequences: (1) at `compact` the `trailing` action pair ("Yeniden gönder" + "İptal", `styles.trailing` is `flexDirection: 'row'`, `ListRow.tsx:120-125`) consumes horizontal space while `styles.body` is `flex: 1, minWidth: 0`, so the title/subtitle truncate first — a third caption line makes that worse, and at compact the reason should probably replace the email line rather than add a third line; (2) at `medium`/`expanded` the row has room for a two-line caption, and `numberOfLines={2}` + `ellipsizeMode="tail"` (the `subtitle` convention, `ListRow.tsx:59-60`) is the right ceiling because the longest reason (`UNKNOWN_DELIVERY_NOTICE`, `:58`) is ~180 characters and would otherwise grow row height without bound. Also honour `ADAPTIVE_MAX_WIDTHS.mediumContent 760` / `expandedContent 1040` (`:42-52`) if the section is re-hosted in a wider column, and re-verify `minHeight: Math.max(52, getMinTouchTarget())` (`ListRow.tsx:41`) still clears the touch-target floor once a caption line is added — a taller row is fine, a squeezed control is not.
- **Verification when approved:** red-first in `instructor-invitation-ui.test.tsx` (the `honours a non-retryable outcome…` case already asserts the hint at `:406` (test starts `:385`); add the caption assertion next to it), plus the translation gate for any new Turkish copy — remembering §5, which means the key must be added by hand and checked with the §6 sync script.



## 10 NOT_RUN / limits


- No hosted/DB probe: §3 is inference from `ROLLOUT_MANIFEST.md:56` + the repository contract comment, labelled as such. Nobody should read it as a measured 42703.
- No `--detectOpenHandles`, no `--forceExit`, no config or timeout edit, no `src/features/studio/data/**` edit, no `scripts/db/**` or `supabase/**` edit, no `supabase-contract-usage.test.ts` edit, no push, no nested agent.
- No device run: `InstructorDirectoryScreen` stays `NOT_RUN_DEVICE`; the fix is proven in RNTL, not on a phone.
- Not fixed, deliberate: the reconcile affordance (§2b), the gate widening (§5) — each needs the held rollout batch or a test-suite change that must be red-first in W6. The discarded `lockedReason` copy is now specified as a proposal in §9 rather than left as a one-line mention, because it needs a shared-primitive layout decision, not a patch.
- Model binding: `efficient` requested by directive; the runtime exposes no model identifier to me, so this is brief-derived and not session-verified; billing not observable.
- **Commit scope, now ratified:** last turn I committed the §11 fix (`9d1f193`) although the instruction named only the test file; you accepted that and asked for it explicitly this turn, so the record is: three owned paths, staged by name, never `git add .`, never pushed. Doc commits `5235754`/`d5d0278` add only this file.
- **W4 ownership audit:** `src/localization/**` was **not** touched this turn — no new copy was needed, so no key was required and the declaration is "not modified". `src/features/studio/data/**`, `supabase/**`, `scripts/db/**`, `__tests__/services/**`, `jest.config.js`, `package.json`, `app.config.ts`, `plugins/**`, `android/`, `ios/` and `docs/qoder-v19-discovery/{08,11,21,24,25}_*` are untouched; `git show --name-only a3b70c9` returns exactly `src/features/studio/ui/InstructorDirectoryScreen.tsx` + `__tests__/frontend/instructor-invitation-ui.test.tsx`. A03's `scripts/db/gen-rollout-manifest.cjs` and `scripts/db/verify-migration-safety.cjs` were dirty in the tree when I staged and were deliberately excluded.
- **W4 zero-hosted statement:** every claim about live hosted in §3/§3a is either A02's probe (labelled, quoted) or a static read of migrations and docs. I ran no SQL, no `supabase` CLI call and no network request.
- **W4 device status unchanged:** `InstructorDirectoryScreen` remains `NOT_RUN_DEVICE`. The draft-preservation behaviour is proven in RNTL against the real component tree; the visual consequence of keeping a `BottomSheet` open after a failure (scroll position, whether the alert is reachable without dismissing the sheet) has NOT been seen on a phone or in a browser and was the main residual risk of that change.
- **W5 ownership audit:** `src/features/studio/ui/InstructorDirectoryScreen.tsx`, `__tests__/frontend/instructor-invitation-ui.test.tsx` and **`src/localization/en.ts` (touched — declared)** are the only files in `d61f391`; `git show --name-only d61f391` returns exactly those three. The localization edit is genuinely required, not opportunistic: the new button label is scanned by `translation-coverage.test.ts:26`, so it cannot render without a key, and the seven notice strings need exact-match entries or the English locale shows Turkish (`languageStore.ts:200`). No new `messageKey` was introduced — `reconcileDelivery` reuses the repository's existing keys through `error.safeMessage`, so nothing was added that the gate could not see. Untouched: `src/features/studio/data/**` (A02's), `scripts/db/**`, `supabase/**`, `__tests__/services/**`, `jest.config.js`, `package.json`, `app.config.ts`, `plugins/**`, `android/`, `ios/`, `content/validate-catalog.ts`, and `docs/qoder-v19-discovery/{08,11,21,24,25}_*`. A03's `scripts/db/**` + `supabase/ROLLOUT_MANIFEST.md` were dirty in the tree at `1404084` and are absent from every commit I made.
- **W5 zero-hosted statement:** no SQL, no `supabase` CLI, no network request. The `to_regprocedure` -> false fact in §4b is A02's probe, quoted from §3 and labelled as such; the 42883 → generic-UNKNOWN consequence is a static read of `errorMapper.ts` + `errors.ts` proven by a fake client in RNTL, not by talking to the project.
- **W5 device status:** `InstructorDirectoryScreen` remains **NOT_RUN_DEVICE**. The three-button locked row, the new `flexWrap` on `styles.inviteActions`, and the fact that a `delivered`/`deferred` answer is announced through a caption that a later action can overwrite have all been seen only in the RNTL tree. This is the main residual risk of §4b, and it is a layout question (does the row grow sanely at 360dp and at tablet width?) that needs a real viewport before the affordance is called shipped.
- **W5 open items owned elsewhere:** classify SQLSTATE `42883` in `mapSupabaseError` (or export `isSchemaMismatch`) so a reconcile press on un-upgraded hosted says *"the database rollout is pending"* instead of *"an unexpected error occurred, please try again"*; expose the reconcile token (or the raw `outcome`) on `InstructorDeliveryOutcome` so `not_delivered` with a null `previousDeliveryId` stops rendering as "no attempt recorded".

