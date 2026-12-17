# Project Status

## 2026-12-17 V25 visual-review tooling phase closed at `6c577a8` — `0` screenshots, `0` ZIPs, `PRODUCTION_READY = NO`

- **Status flags:** `V25_TOOLING_PHASE_CLOSED`, `SCREENSHOT_BASELINE_READY = NO` (`0` PNGs, re-measured), `EXTERNAL_VISUAL_REVIEW: PENDING_OWNER_RELEASE`, `DEVICE_VERIFICATION_PENDING`, `PRODUCTION_READY = NO`. Product version unchanged: `0.1.3` / `versionCode 10` — no new product version introduced.
- **What V25 is:** a pure tooling/QA wave that stood up and then hardened the device-screenshot → redaction → external-visual-review pipeline. Chain (local only, **no push**): `cb55f7e → c2a4812 → 20ea882 → 2ccea11 → 0a03d00 → f129ae5 → 3f7536f → db43f65 → 08df712 → 00768ff → 5703f22 → 6c577a8` — `git rev-list --count cb55f7e..HEAD` = `11`. `git diff --name-only cb55f7e..6c577a8` = **`13` files** (`7` scripts under `scripts/{android,release,v25}/`, `4` suites under `__tests__/scripts/`, `2` status docs); **`src/` = `0`, `supabase/` = `0`, `app.config.ts`/`package.json` = `0`** — nothing user-facing shipped.
- **The three hardening commits, in fail-closed terms:**
  - `08df712` — every path flag (`--v25/--idx/--csv/--stagedir/--out`) must resolve inside `artifacts/`, outside ⇒ exit `1`; the contact-sheet exemption is earned by a SHA-verified sibling manifest at the canonical directory, never by a folder basename; provenanced PNGs are re-verified against the row's `bytes` + `sha256`, and a healthy row missing them is refused; `--min-png` may only **raise** the `1024` floor; an empty stage emits `empty-package` at exit `1` and a missing stage dir emits `missing-stage-dir` at exit `1`, both writing no ZIP. No `--allow-empty`/`--force` escape was added.
  - `5703f22` — confinement became **physical** rather than textual via one shared helper (`scripts/v25/v25-path-guard.cjs`: no reparse component, `realpath` contained), closing the NTFS-junction escape (external PNG shipping, `--out` landing outside the tree) and applied to the packager, the contact-sheet producer and the device-capture helper. It also closed three side-car gaps: a dropped personal PNG no longer ships its manifest side-car, an "earned" contact-sheet manifest is re-verified tile by tile against the filesystem, and any PNG under `00-index/export/` must be accounted for by provenance or by the redaction-variant rule. The local scrubber stopped carrying a plaintext copy of the serial it hides and discovers it at runtime through the shared shape predicate. No escape knobs added.
  - `6c577a8` — a ZIP target that already exists is refused **before** `mkdirSync` and before a single byte is written (`zip-target-hardlinked` when `statSync().nlink > 1`, otherwise `zip-target-exists`), and the packager never unlinks a file it did not create; `--zip-name` passes one validator requiring a bare, Windows-legal filename (no separator, no `:stream` colon, no `<>|?"`, no control character, no trailing dot or space), which closes the NTFS alternate-data-stream write that left the visible artifact at `0` bytes. Operational consequence: **a re-run into the same `--out` now exits `1`**, so every run needs a fresh `--out`; it was verified that no automated caller invokes the packager, so this affects manual invocation only.
- **Gate state measured on the committed tree (`6c577a8`, working tree clean at run start):** `jest __tests__/scripts/` exit `0` — **`4` suites / `72` tests**; `eslint --max-warnings=0` over the `7` V25 scripts + `4` suites (`11` files) exit `0` with **`0` output lines**; `tsc --noEmit` exit `0` with `0` error lines; A02's live harnesses re-run here — `w8-live.cjs` **`26`/`26`** steps exit-0 and `w9-live.cjs` **`10`/`10`** steps exit-0 (both exit `0`). Independent QA re-ran the same suite at the same commit and measured **`72`/`72`** (`.argon/v25/a04-w9.done`, `A04-W9-RECHECK.md` §8), with `git status` at `0` entries. Targeted-test growth across the wave: `5 → 8 → 11 → 17 → 24 → 39 → 57 → 72`. Full-suite Jest **not** run this wave. Real-tree control re-proved on this machine: `node scripts/release/v25-package-visual-review.cjs --stage before --out artifacts/visual-review/V25/__a01w9out --json` → **exit `1`**, `empty-package: 0 app/contact-sheet PNGs would ship — refusing to write an empty review ZIP`, and `__a01w9out` was **never created**; `SCREENSHOT_BASELINE_READY` therefore stays `NO`. Web results are helpers, never native proof.
- **Doc-truth, now closed:** the `db43f65` wording that "the packager refuses at 0 PNGs, so a ZIP cannot exist" **overstated the guarantee** — at `db43f65` it wrote a CRC-valid ZIP at `entryCount 3, appPngCount 0` with exit `0` (A04 finding W6-5). That guarantee is now **true in code at `08df712` and independently verified**: A04 measured exit `1` / no ZIP in scenario `6a`, the behaviour is unchanged at `5703f22` and `6c577a8` (`28`/`28` battery rows identical), and the live control above re-confirms it here. The earlier "independent re-verification pending" hedge is **retired** from this section.

- **NOT done — this phase produced no visual evidence:**
  - **`0` real screenshots** (`find artifacts/visual-review -type f -name '*.png'` → `0`) and **`0` shipped review ZIPs** (`find artifacts/visual-review/V25 -type f -name '*.zip'` → `0`). Other `artifacts/` content is unrelated to V25 and was re-attributed rather than assumed: `512` PNGs under `verification`, `42` under `design`, `5` under `v10.3`, `3` under `frontend-visual-review`, and `2` ZIPs that are `artifacts/tools/postgresql-17.12-portable` downloads. Nothing has left the machine.
  - `SCREENSHOT_BASELINE_READY = NO`, `EXTERNAL_VISUAL_REVIEW: PENDING_OWNER_RELEASE`, `PRODUCTION_READY = NO`, device verification and hosted CAPTCHA enforcement and push delivery all still `PENDING` / `BLOCKED_EXTERNAL`.
  - **W8-3 (P4, screening depth):** personal-frame screening is **filename-based**, so a prose side-car such as `05-contact-sheets/review-notes.md` still ships. Source: `A04-W8-RECHECK.md`, carried forward in `A04-W9-RECHECK.md` §9.
  - **W8-4 (P4, shape under-block):** scenario `6m` — a `13`-character **non-interleaved** token still exits `0` with the plaintext inside the archive. The documentation now names the missed class honestly (prefix-digit or suffix-digit runs, not just all-letter/all-digit); the predicate itself is unchanged **by design**, because the fail-closed direction is preserved and real Android/Samsung serials interleave. Re-measured here against the shared module: the real serial → `true` (refused), while `FAKE-SERIAL-DEVICE`, `NOTAREALSERIAL`, `PLACEHOLDER0000`, `FAKEDEVICE123`, `abcdefghij`, `1234567890` and `BEUNACADEMY25` → `false` (allowed).
  - **W9-1 (P4, test hygiene — real and recurring):** `__tests__/scripts/v25-package-visual-review.test.ts:613-629` returns early when `fs.symlinkSync` throws `EPERM` and thereby skips its `finally` cleanup, so **one** `beun-w8-ziplink-<pid>` fixture directory survives per worker per Jest run. A04 measured `2` re-created by its gate run; **this run re-created `1`** (`beun-w8-ziplink-14148`, contents `smuggled.png` + `05-contact-sheets`, i.e. synthetic fixtures with no device data), removed after measurement — `0` remain. The fix belongs to A02's seat; it is not a product defect.
  - **W9-2 (P4, workstation hygiene):** re-measured with an `lstat`-safe walk of `os.tmpdir()` — **`128` `beun-*` entries totalling `436.3` MB** are left by unrelated suites (notifications, quiz-loopback, local-catalog-http, authority-content and earlier release work). A04's narrower figure was `120` foreign entries / `457,538,551` B at 14:01Z. Method note worth keeping: a naive walk that follows junctions reported the same set as `1032` MB, so `lstat` enumeration is mandatory for any temp accounting. **Not deleted** — no agent owns those paths; owner call.
  - **Two classes UNTESTABLE on this box and therefore labelled not-passed, never passed:** file symlinks (`EPERM` without developer mode) and in-tree `8.3` short-path spellings.
  - **W7-7 (P3, owner decision only):** the identifier is absent from every tracked file (`git grep` → `0`) and was masked in place in the delivered audit docs to `R5…(11)` (W8b: `17` of `20` `artifacts/` occurrences, in `5` docs; the `3` left deliberately sit in `DEVICE-METADATA.json` and `_captures.jsonl`, which are structurally excluded from the ZIP and are the scrubber's runtime discovery source). It still exists in pre-W6 local git-history blobs (`f129ae5` introduced, `3f7536f` removed). Rewriting published history is owner-only, and **nothing has been pushed**.
- **A P4 fix wave (W10) was deliberately NOT run** so that the phase could close. Every item above is handed forward with its P-level and its source document rather than hidden or downgraded.

- **Owner gates (refreshed; none cleared by this phase, which made code fixes, not provisioning):** phone unlock **and stay unlocked**, plus hiding lock-screen notification previews (secure keyguard blocks every pixel — `0` of `352` rows captured); manual QA password entry and owner presence for the TalkBack / airplane-mode / biometric rows; an instructor QA account with confirmed email and owned content (A03 measured the hosted role distribution as `1` admin / `4` users / `0` instructor, and instructor fixtures are all `created_by = NULL`); `legal_documents = 0` (`8` `NEEDS_OWNER_PROVISION` rows); `media_assets = 0` with `position_seconds > 0` also `0` (lesson player / resume rows stay `BLOCKED_HOSTED`); `2` `[QA-V23-INST]` published catalog-junk courses that must be excluded at source, not post-cropped; `uri_allow_list` missing `beunacademy-qa://auth/callback`; hosted CAPTCHA off (`security_captcha_enabled = false`); `push_devices = 0` with FCM undeployed; `content_reports`, `privacy_requests` and `course_assignments` all `0`; redaction approval for **`54`** rows — re-measured this turn, and the flag lives in the CSV `blocker_note` column rather than in `capture_status`, with exactly `54` rows carrying it, proven by A04 to hard-block the BEFORE ZIP. Ledger re-measured here with an RFC4180 parser: `352` data rows × `16` columns, `81` distinct `screen_id`, distribution `EXECUTABLE 280 / BLOCKED_OWNER 32 / BLOCKED_HOSTED 12 / EMPTY_STATE_CAPTURE 12 / NEEDS_OWNER_PROVISION 8 / NOT_RUN 6 / NEEDS_DEEPLINK 2` (sums to `352`). The hosted counts are **carried forward** from A03's read-only audit; this wave had no hosted access. Two new owner calls are added: the git-history scrub (above) and the `436` MB of foreign temp leftovers. Full table: `.argon/v25/CONTINUATION_STATE.md` §4 and §11.

## 2026-12-16 Auth CAPTCHA hardening, held 0067 deletion guard & independent QA checkpoint (after `7aedea1`)

- **Status flags:** `AUTH_CAPTCHA_PLUMBING_IN_CODE`, `CAPTCHA_NOT_ACTIVE_IN_PRODUCTION`, `HELD_0067_NOT_APPLIED`, `EDGE_FUNCTION_NOT_DEPLOYED`, `INDEPENDENT_QA_CONDITIONAL_PASS`, `DEVICE_VERIFICATION_PENDING`, `PRODUCTION_APK_VERIFIED` (unchanged `8bd1f1b6…`), `PRODUCTION_READY = NO`.
- **Commits (local only, no push):** `d923b18` `feat(auth): wire Turnstile CAPTCHA into auth and deletion flows` (13 files, +1013/−14); `93b67e0` `fix(auth): gate auth and deletion calls on expected CAPTCHA` (9 files, +344/−63); `aa327af` `chore(db): add held 0067 deletion-request guard and account-delete CAPTCHA patch` (7 files, +944/−52); `5de9c22` `test(v24): add CAPTCHA regression suites and browser QA harnesses` (13 files, +2719/−0). `7aedea1` → `5de9c22`, working tree clean.
- **Shipped in code:** Cloudflare Turnstile is wired end to end — a rewritten widget (typed site-key resolution, locked-down native WebView with CSP and lazy `react-native-webview` load, explicit-render web loader, inline-HTML `<` escaping so a challenge message cannot break out of the injected script) plus a shared `useTurnstileCaptcha` hook on Login, Register, ResetPassword, VerifyEmail and the delete-account dialog. `src/config/env.ts` is the single source of truth for `EXPO_PUBLIC_TURNSTILE_SITE_KEY` (shape check → `unset`/`valid`/`invalid`, malformed key dropped with a non-echoing startup error) and splits `isTurnstileConfigured` from `isTurnstileCaptchaExpected`. Token forwarding is fail-closed on **both** the Edge-function branch and the functions-API-less compatibility path; the dead `SupabaseProfileRepository.deleteAccount` duplicate is gone; `errorMapper` decodes Edge error payloads with the CAPTCHA branch ahead of transport-timeout heuristics; auth-callback deep links forward only allowlisted params so an unknown `next`/`redirect` key cannot act as an open redirect.
- **HELD — owner action required, in this order as one atomic sequence:** the patched `account-delete` Edge function is **undeployed**, `0067_guard_direct_deletion_requests.sql` (raw SHA-256 `9e9532ecc5583d359752adcd3c84681bd5bcd777ef8877e0fe1fb36b74df3cb0`, `4820` B, staged step `20261214090007`, order `34` of the regenerated `80`-row manifest) is **not applied to hosted**, `TURNSTILE_SECRET_KEY` / `TURNSTILE_ALLOWED_HOSTNAMES` are **unset**, and hosted `security_captcha_enabled` is still **`false`**. Deploying the client gate alone protects nothing; applying `0067` without deploying the function makes every deletion request fail. Exact commands: `.argon/v24/A03-hosted-verification.md` §9 approval block.
- **NOT verifiable from this environment:** all physical Android/iOS behavior (`0` ADB devices all wave — every native item is `PENDING`, never `PASS`); live hosted CAPTCHA enforcement; the production Turnstile hostname allowlist; real-inbox recovery/invite redemption; signed-release APK behavior. In headless browsers the auth-screen widget mounts and blocks submit correctly on Chromium/Firefox/WebKit, but Cloudflare's *test* widget never injected `cf-turnstile-response`, so an auth POST carrying `captcha_token` was proven by Jest and by the deletion dialog in a real browser rather than a captured auth request — confirm widget render plus login completion on a real device with a production site key before enabling CAPTCHA on auth endpoints.
- **Gates at `7aedea1` on this tree:** full Jest `npx jest --ci --silent --maxWorkers=2` exit `0` — **178 suites / 1138 tests**; `npx tsc --noEmit` exit `0`; `npx eslint .` exit `0` with **0 warnings**; `npm run db:check` exit `0` (`19/19` + `22/22`, `0067` included); `node scripts/db/replay-to-real-pg.cjs` exit `0` (PG 17.12); manifest self-test `19/19`; migration security audit `22/22` with the anon-EXECUTE hole on `file_deletion_request` closed; client secret scan clean. Attestation markers `.argon/v24/*.done` capture `HEAD` at run START plus per-gate exit codes, durations and `os.freemem()` samples. No `--forceExit` was used anywhere.
- **Independent QA verdict:** **CONDITIONAL PASS** for the code wave — no `P0`, no security bypass found. Full ledger: `.argon/v24/A04-final-qa.md`.
- **Documented-figure corrections:** route/screen inventory is `87` Expo Router files = `81` route screens + `4` layouts + `2` special (`+not-found`, `+native-intent`), superseding the earlier `89`/`83` claim; the repo-wide lint baseline is `0` errors / `0` warnings; the stale `typecheck exit 2` report is superseded by exit `0`; the `account-delete` Edge-function suite is now `13` tests, not `11`.

## 2026-12-15 V23 exhaustive QA, hosted integrity & 0066 fix checkpoint (HEAD ce621dd + docs commit)

- **Status flags:** `V23_INDEPENDENT_QA: ACCEPT`, `HOSTED_DATABASE_RECONCILED`, `HOSTED_MIGRATIONS_APPLIED` (`63` ledger rows; `0066` HELD for owner approval), `PRODUCTION_APK_VERIFIED` (V22 APK `8bd1f1b6...` still current — `0` mobile TS/JS/native changes), `DEVICE_VERIFICATION_PENDING`, `PUBLIC_RELEASE_PENDING`, `PRODUCTION_READY = NO`.
- **Commits (local only, no push):** `ce621dd` (`ce621ddb6730b7a9a2976206a5ac99f24a3d78c1`, 4 files: `0066_fix_publish_revision_saved_items.sql`, `gen-rollout-manifest.cjs`, `test-gen-rollout-manifest.cjs`, `supabase/ROLLOUT_MANIFEST.md`); plus this `docs/PROJECT_STATUS.md` commit.
- **Exhaustive Route & Browser QA (A01 + A04):** `87/87` Expo Router files (`81` route screens + `+not-found` + `4` layouts `PASS`, `+native-intent` `NOT_APPLICABLE`) and `63/63` Separate Web `<Route>` entries (`PASS`) verified against live hosted `uyallpcykygkdcezpgym` in Chromium (plus Firefox/WebKit smoke), `0` axe WCAG 2.2 AA violations, `0` horizontal overflows across 8 viewports, offline/500 resilience verified. Native-only features (`SQLite`, `SecureStore`, `TalkBack`, push, APK installer, Liquid Glass GPU, biometric/app-lock) strictly classified `NATIVE_DEVICE_REQUIRED`; SMTP delivery classified `BLOCKED_EXTERNAL`.
- **Backend, Instructor, Admin & Assessment Integrity (A02 + A03):** A02 live 3-role backend/instructor/admin/upload QA `21/21 PASS` + offline/sync unit tests `9/9` suites (`64/64`). A03 live assessment/CAS/idempotency/RLS/Storage integrity suite `41/42 PASS` + `1` confirmed P1 defect (`DEFECT-V23-DB-01`). All `qa-v23-*` accounts and `[QA-V23-*]` test rows cleaned up (`qa_v23_users = 0`, `qa_db_courses = 0`, `12/13` baseline tables `0` diffs, `profiles = 5` non-QA).
- **`DEFECT-V23-DB-01` (P1) & HELD `0066`:** `api_publish_course_revision` (`0045:265`) referenced absent `public.saved_items` (`42P01`). Exhaustive live `pg_proc` scan confirmed zero other latent `42P01` references. Local additive `supabase/migrations/0066_fix_publish_revision_saved_items.sql` (raw SHA-256 `f0b0a72987cfde77029130a64c2585231e33a4da46949d5624677e61152122bc`, staged `batch-preview-2026-12-15T18-14-18-889Z/steps/20261214090006_0066_fix_publish_revision_saved_items.sql` SHA-256 `9f7a52e0c85c71e1440d858016f6ece9515c0a361fd8b0d42a7ca95716d57fdb`, `MANIFEST.json` SHA-256 `7a2c785f3c65950c52dff8cb00359d8df41ae93b73ba8782b98a228633debb80`) verified 19/19 `test-course-revision-drafts.cjs`, `db:check`, `replay-to-real-pg.cjs`, and disposable PG 17.12 real-dump `api_publish_course_revision` + immutable `review_snapshot_json` (`exit=0`); **HELD** for owner hosted apply approval.
- **Owner Setup Guide & Evidence:** `.argon/v23/OWNER-SETUP-GUIDE.md`, `.argon/v23/ROUTE-COVERAGE-MATRIX.md`, `.argon/v23/DEFECT-REGISTER.md`, `.argon/v23/A01-browser-functional-audit-and-fixes.md`, `.argon/v23/A02-backend-instructor-admin-and-fixes.md`, `.argon/v23/A03-hosted-functional-and-integrity.md`, `.argon/v23/A04-v23-independent-acceptance.md`.

## 2026-12-15 V22 live production-execution checkpoint (HEAD 4e27c82 + docs commit)

- **Status flags:** `BACKUP_VERIFIED`, `HOSTED_DATABASE_RECONCILED`, `HOSTED_MIGRATIONS_APPLIED`, `HOSTED_SECURITY_VERIFIED`, `EDGE_FUNCTIONS_VERIFIED`, `PRODUCTION_APK_VERIFIED`, `DEVICE_VERIFICATION_PENDING`, `PUBLIC_RELEASE_PENDING`, `BLOCKED_EXTERNAL`, `PRODUCTION_READY = NO`.
- **Commits (local only, no push):** `4e27c82` `fix(db): guard optional 0012 routines in 0053 for hosted parity (V22)` (2 files: `0053_least_privilege_execute.sql`, `supabase/ROLLOUT_MANIFEST.md`), after `cea5ddf` & `e909f46`; plus this `docs/PROJECT_STATUS.md` commit.
- **Hosted Supabase (`uyallpcykygkdcezpgym`):** All 32/32 batch steps (`batch-preview-2026-12-15T16-58-16-793Z/`, `APPROVAL_PACKAGE.md` SHA-256 `35746ec39e531075739aba61df919f31b2d55ff8180f7f3d3e68b42d916a0f00`) applied cleanly (`schema_migrations = 63`, `max = 20261214090005`). Verified: `56/56` public tables RLS enabled, `0` anon-executable SECURITY DEFINER (20→0), `0` unindexed FKs (5→0), `0060`/`0063`/`0064`/`0065` live, `0` real user rows lost (`profiles = 4`, 13-table diffs `{}`).
- **Edge Functions & Hosted QA:** `admin-invite-instructor` v2 (`c9b1d8a8...`) & `account-delete` v2 (`22b4008a...`) `ACTIVE`, `verify_jwt = true`; `26/26` isolated 3-role hosted QA passed & cleaned up (`leftover_qa = 0`).
- **Production Keystore & APK:** `C:\Users\yusuf\.beun-academy-signing\beun-academy-release.jks` (public cert SHA-256 `c271cf36755b79842c7944681a9a8234c4b193185fb69f0bedd2f488467b9ce1`), cross-platform PKCS12 offline backup (`beun-academy-release.p12.bak`) + `RECOVERY-README.md`; `artifacts/release/BEUN-Academy-v0.1.2.apk` (`108,799,772` B, SHA-256 `8bd1f1b696a57abc5be6846657c9fa306abd498f2c0fe807e7e0c63679fd9bfd`, `productionSigningVerified = true`, 4 ABIs + 16 KiB, A04 MASVS PASS).
- **Web (`BEUN Academy Web`):** Hosted API compatibility verified, `96/96` Vitest + `typecheck` + `build` + `guard-production --scan-dist-only` (`72` files, `0` APKs) PASS, not deployed.
- **Consolidated Regression Gates & Cleanup:** `tsc --noEmit` exit `0`, `eslint` exit `0`, `db:check` exit `0` (`19/19` + `22/22`), focused Jest `6/6` suites `62/62` tests exit `0`; build intermediates cleaned (`8.82 GB` logical / `+3.39 GB` C: free reclaimed, all 4 protected hashes verified).
- **Remaining owner/external actions:** Physical Android device verification (`0` ADB devices), Dashboard custom SMTP / final Auth redirect URLs / `APP_WEB_ORIGINS` / MFA / leaked-password toggle, institutional/KVKK legal sign-off, and explicit public release approval for Git push / GitHub Release / Cloudflare deploy.
- **Evidence:** `.argon/v22/A01-web-hosted-compatibility.md`, `.argon/v22/A02-edge-auth-and-hosted-qa.md`, `.argon/v22/A03-hosted-migration-execution.md`, `.argon/v22/A04-production-apk-masvs.md`, `.argon/v22/A04-final-production-acceptance.md`.

## 2026-12-15 V22 production takeover checkpoint (HEAD cea5ddf)

- **Commits (local only, no push):** `cea5ddf` (`cea5ddf1a967e408431f1c5686a6c736605632ad`, 16 files: reconciled `account-delete` + `admin-invite-instructor` Edge Functions, `supabase/config.toml` `verify_jwt=true`, `0065_account_delete_service_grants.sql`, mobile auth validation/repo + tests, `preflight-hosted-connection.py` read-only session fix, `gen-rollout-manifest.cjs`, `stage-hosted-batch.cjs`, `test-gen-rollout-manifest.cjs`, `supabase/ROLLOUT_MANIFEST.md`); plus this `docs/PROJECT_STATUS.md` commit.
- **Backup & Restore (`BACKUP_VERIFIED`):** `artifacts/backup-20261215/hosted-uyallpcykygkdcezpgym-20261215.dump` = `932,246` B, SHA-256 `c0c7e6ad2ff1f6e574ec183f7107f02bdec2cca04c34c646252d7d16bbd9703d`, `pg_restore --list` exit `0` (1,478 TOC entries), gitignored (`.gitignore:82:/artifacts/`), isolated PG 17.12 restore verified (55/55 tables, 1,218/1,218 rows, 30/30 ledger rows; 0 live hosted drift).
- **32-step Migration Batch (`MIGRATION_BATCH_VERIFIED`):** Reconciled 4 untracked Web migrations (already-applied/superseded pre-ledger baseline) + `seed/0001_normalize_brand_accent.sql` (excluded), verified `0035` (`20261213130000`), and added `0065_account_delete_service_grants.sql` (`GRANT INSERT ON public.audit_logs TO service_role;`). New 32-step batch `artifacts/verification/hosted-migration-manifest/batch-preview-2026-12-15T16-34-19-113Z/` (preserving historical 31-step `batch-preview-2026-12-15T12-16-39-942Z/` untouched): `bundle_sha256 = 20fc86eb2c7fd55d9b04954ce33f2b2342cd39abdefa97aeecdce3a3dc99b465` (`source_count: 32` at `cea5ddf`), root+batch `APPROVAL_PACKAGE.md` SHA-256 = `72e3e8aa5dd908b884c49fe84c116bb2f98e1fa5c1a2597e8bc25c18dcbd0ef1`, `post-deploy-verification.sql` SHA-256 = `e30b706c86c3353eab2caeff967049e2ed90140046fed9d7880ebb6bbb8a1cde`. Gates: `db:check` (19/19 + 22/22), `test-twice-apply.cjs` (32×2), `replay-to-real-pg.cjs` (70 files), `test-restore-parity.cjs` all exit `0`.
- **Hosted Supabase Read-Only & Advisors (2026-12-15T16:32Z, no mutations):** `uyallpcykygkdcezpgym` ledger = 30 rows (`max 20261206132044`), 55/55 RLS, 5 buckets, 0 Edge Functions (`[]`). Advisors: Security = 20 anon-SD (covered by 0053), 61 auth-SD (0060 revokes 1 → 60), 1 leaked-password off (owner Dashboard), 1 INFO `app_private.write_rate_events`; Performance = 5 unindexed FKs (covered by 0054), 34 initplan, 61 multi-permissive, 17 unused indexes (keep).
- **Edge/Auth, Web & APK Security (`LOCALLY_VERIFIED`, `INDEPENDENTLY_ACCEPTED`):** A02 reconciled `account-delete` + `admin-invite-instructor` (focused Jest 4 suites 37/37, `tsc`, `eslint --max-warnings=0` all exit `0`). A01 Web completed (`typecheck`, `vitest` 8/8 files 96/96, `build`, `guard-production --scan-dist-only` 0 APKs in `dist/`, all exit `0`). A04 Part 1 & Part 2 **ACCEPT** (MASVS APK audit: `BEUN-Academy-QA.apk` 17/17, `debuggable=false`, 4 ABIs + 16 KiB, 0 high/crit `npm audit --omit=dev`).
- **Status:** `BACKUP_VERIFIED`, `MIGRATION_BATCH_VERIFIED`, `LOCALLY_VERIFIED`, `INDEPENDENTLY_ACCEPTED`, `PRODUCTION_SIGNING_PENDING`, `DEVICE_VERIFICATION_PENDING`, `PUBLIC_RELEASE_PENDING`, `BLOCKED_EXTERNAL` (NOT `PRODUCTION_READY`).
- **Evidence:** `.argon/v22/A01-web-completion.md`, `.argon/v22/A02-edge-auth-android.md`, `.argon/v22/A03-backup-and-migration-reconciliation.md`, `.argon/v22/A04-part1-backup-migration-apk-security.md`, `.argon/v22/A04-part2-edge-web-final-review.md`.

## 2026-12-15 V21 live production completion checkpoint (HEAD d9239b1)

- **Model binding verification:** runtime catalog `getModels` reports qfmodel/mmodel/dfmodel/gfmodel enabled at 0.1 price factor; Agent tool binding to custom role definitions fails with `Model '[<name>](<key>)' is unavailable` (a01 verified V21; a02/a03 verified V20); `create_chat_session` with explicit agentId + model key succeeds (a04/dfmodel Q2 + Q4 reviews, a02/mmodel Q3 actions, a03/dfmodel finalize). Reasoning effort per session not selectable (harness limitation). A00 is this main conversation (model not selectable in-session). No paid/expensive automatic fallback, no credit purchase.
- **V21 commits (no push):** `c3427d9` test(mocks): lazy react-native-gesture-handler descriptors (3 test files +39/-18; focused 3 suites 40/40 exit 0, 0 `DrawerLayoutAndroid is deprecated` lines — warnings originated from eager jest.requireActual spread in test mocks, no suppression/prod change); `d9239b1` docs(release): RELEASE.md current versionCode 8->9; plus this docs commit.
- **Release artifact correction per V21 §7 with A04 approval:** re-verified `artifacts/release/BEUN-Academy.apk` byte-identical to canonical QA APK (107,590,952 B, sha256 cc654375425316837cf274e22800b89c5ab497930c9a589b0c5c00db9c596c56, internal-qa-debug, productionSigningVerified=false, 17/17); deleted 3 files from `artifacts/release/` (`BEUN-Academy.apk`, stale `update-manifest.json` vc8/arm64/wrong hash, `SHA256SUMS.txt`) = 107,592,414 B; release dir now empty/0 APKs; canonical `artifacts/qa-20261215/android-qa/BEUN-Academy-QA.apk` + metadata preserved and verify-apk --verify-only exit 0 (17/17). Sibling web dist 0 APKs. Production signing env vars (BEUN_RELEASE_STORE_FILE/_STORE_PASSWORD/_KEY_ALIAS/_KEY_PASSWORD/_CERT_SHA256 + CI _STORE_BASE64) all unset; no keystore; no keys generated (PRODUCTION_SIGNING_PENDING).
- **Hosted Supabase read-only re-verification (no mutation; ref uyallpcykygkdcezpgym):** ledger 30 rows latest 20261206132044; 0/31 staged + 0035 absent; 0063 objects absent; 0064 authenticated DML still granted; 55/55 public tables RLS; 89 routines/81 SD; 166 policies; 5 buckets; 0 edge functions; package `batch-preview-2026-12-15T12-16-39-942Z` 31 steps/migrations, MANIFEST stepSha256 31/31, APPROVAL_PACKAGE root+batch sha256 fe2fc22c4f31102523630248b6f96fcb8ac24deb4e918aaca678a032130e10c7, post-deploy sha256 7a5207e78b16ec21a7f58fbd26de7499f990dd2b8dced73233e636f49d456f69, anchor daad28e7…02689a source_count 31. Backup BLOCKED_EXTERNAL: preflight exit 2, Windows generic credential `BEUN Academy:database-backup` absent; owner must store session-pooler password in Windows Credential Manager (never in repo/chat), then physical pg_dump + isolated restore proof before approval; schema restore parity previously PASS via PGlite + real PG 17.12.
- **Advisor classification (unchanged counts security 20 anon-SD/61 auth-SD/leaked-password off/1 INFO; performance 5 FK/34 initplan/61 multi-permissive/17 unused):** 20 anon-SD all covered by pending 0053; 61 auth-SD intentional (0060 revokes only admin_assign_course_owner -> 61->60 after apply); 5 unindexed FKs covered by pending 0054; 34 initplan + 61 multiple-permissive performance-only WARNs at <=225 rows — no migration now, optional deferred additive 0065; keep 17 unused indexes (limited stats); leaked-password protection is owner-side Dashboard toggle (may require Pro plan; plan unknown). Edge function audit: local `admin-invite-instructor` no confirmed defect (DB-enforced admin/claim/rate-limit 5/hour, origin allowlist fail-closed); gaps: no logging; deploy blocked on batch approval + secrets (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_AUTH_REDIRECT_URL, APP_WEB_ORIGINS) + SMTP; hosted 0 edge functions. Hosted functional QA blocked: needs approved migrations, backup, edge deploy/SMTP/secrets, Management token, instructor QA account; no real user records touched.
- **Web sibling audit (read-only, untouched):** HEAD fb7f4d6, 129 porcelain entries = 72 M / 6 D / 51 ?? (132 untracked files); risks: 4 untracked web migrations + account-delete fn + seed, no .env.production (production guard fails closed), supabase/.temp untracked/unignored, config.toml lacks verify_jwt entry, CSP hash rebuild requirement, SVGs->rasters atomic commit; no .apk in dist; wrangler.jsonc + _headers present; no GitHub Releases download bridge in web source (owner decision); GitHub repo 0 releases; gh CLI absent. All unique web changes preserved.
- **Q4 A04 final verification ACCEPT:** HEAD d9239b1 clean, focused Jest 3 suites/40 tests exit 0 with 0 deprecation lines, tsc exit 0, lint exit 0, artifacts/release empty, canonical QA APK hash matches + 17/17, hosted unchanged, Graphify FRESH (built d9239b1, surface head_moved=false dirty=0). No full mobile suite rerun (no relevant app changes since V20 accepted 168/168 1008 tests; test-mock-only + docs changes). No new storage cleanup repeated; V20 4.88 GiB physical saving preserved; ADB still empty -> DEVICE_VERIFICATION_PENDING.
- **Status:** LOCAL V21 CHANGES INDEPENDENTLY_ACCEPTED; HOSTED_MIGRATIONS_APPLIED NO; HOSTED_DATABASE_RECONCILED NO (read-only only); PRODUCTION_SIGNING_PENDING; PUBLIC_RELEASE_PENDING; DEVICE_VERIFICATION_PENDING; BLOCKED_EXTERNAL (hosted 31-step approval + backup credential; edge deploy/secrets/SMTP/Auth dashboard; production keystore/GitHub release; web deploy decisions). PRODUCTION_READY not declared.
- **Consolidated owner approval queue:** (1) credential `BEUN Academy:database-backup` then backup/restore; (2) explicit approval of 31-step batch bound to APPROVAL_PACKAGE sha fe2fc22c…10c7 + post-apply verification + 0063/0064 checks; (3) edge function deploy + secret names + SMTP + APP_WEB_ORIGINS + auth redirect allowlist + email verification/password recovery/MFA/leaked-password toggle; (4) instructor QA account + isolated three-role hosted QA; (5) production keystore + BEUN_RELEASE_* + versioned manifest regeneration + GitHub Release publication approval; (6) whether web should link GitHub Releases download; (7) physical device testing.
- **Evidence locations:** `.argon/v21/q1/A01-frontend-web.md`, `.argon/v21/q1/A02-release-signing.md`, `.argon/v21/q1/A03-hosted-backup-advisors.md`, `.argon/v21/q2/A04-review.md`, `.argon/v21/q3/A02-actions.md`, `.argon/v21/q3/A04-final-review.md`.

## 2026-12-15 V20 takeover, hardening, cleanup & final QA checkpoint (HEAD c064a60)

- **Commits (local only, no push, no amend, no reset):** `85ebbe3` checkpoint of the accepted local implementation before V20 hardening (120 files); `729d2b3` V20 Q1+Q3 — RNTL async/act fixes, QueryClient `gcTime: 0`, release artifact separation guards (33 files); `4a39fbe` V20 Q4 — 31-step rollout harness sync, 0063/0064 post-deploy checks, approval package (3 scripts); `c064a60` V20 Q6 — remaining QueryClient `gcTime: 0` and act flush (7 test files); plus this docs commit.
- **Q1–Q3 local hardening (`LOCAL_HARDENING_ACCEPTED`):** lint 0 errors / 0 warnings (the historical 12-warning claim did not reproduce at the clean checkpoint); full Jest 168/168 suites, 1008/1008 tests passed, 0 skipped, 0 React `act` warnings, 0 worker-exit notices (root cause: QueryClient default `gcTime` timers, fixed test-only); prebuild-gated `network-security-config` tests now execute 10/10 (`android/` prebuild present); release workflow / QA script guards hardened; QA APK verified 107,590,952 B, sha256 `cc654375425316837cf274e22800b89c5ab497930c9a589b0c5c00db9c596c56`, 4 ABIs × 27 libs, 17/17 checks, `internal-qa-debug`; protected artifacts unchanged; `adb devices` empty → `DEVICE_VERIFICATION_PENDING`.
- **Q4 hosted read-only reconciliation + approval package (`HELD`, nothing applied):** hosted ref `uyallpcykygkdcezpgym` untouched (30 ledger rows, latest `20261206132044`; 0/31 staged applied; 0063/0064 confirmed pending; 55/55 public tables with RLS; 5 storage buckets; 0 Edge Functions). Newest approval batch `artifacts/verification/hosted-migration-manifest/batch-preview-2026-12-15T12-16-39-942Z` (31 steps / 31 migrations, MANIFEST 31/31, `APPROVAL_PACKAGE.md` sha256 `fe2fc22c4f31102523630248b6f96fcb8ac24deb4e918aaca678a032130e10c7`, `post-deploy-verification.sql` sha256 `7a5207e78b16ec21a7f58fbd26de7499f990dd2b8dced73233e636f49d456f69`, anchor `daad28e7…02689a`, `source_count 31`); twice-apply PASS 31×2 with identical snapshots; `gen-rollout-manifest --check` exit 0; `test-gen-rollout-manifest` 19/19; security audit 22/22. Hosted apply blocked pending explicit user approval + missing `BEUN Academy:database-backup` credential; local functions contain only `admin-invite-instructor` while hosted has 0; Auth config / MFA / leaked-password protection (off) still owner-side; advisors status noted.
- **Q5 cleanup (user-authorized V20 §48/50/51):** 19 `node_modules/**/android/build` dirs (24,020,792,928 B) + 8 build/cache outputs (271,991,802 B: `android/app/build`, `android/.gradle`, `android/build`, `modules/*/android/build`, `.expo`, `dist`) + 8 hash-verified duplicate APK copies (315,214,496 B) = 24,607,999,226 B logical (~22.92 GiB); observed C: free delta 5,240,041,472 B (~4.88 GiB) with a physical/hardlink/concurrency reconciliation caveat — reported separately, never equated to logical bytes. Worktree `beun-a04-w18` removed non-force (clean, 0 unique commits). Canonical/protected APKs, `artifacts/tools`, the Desktop APK folder and `prettier` retained (`prettier` justified as editor tooling, no automated usage). Test inventory scan found no test proven redundant → all preserved. Next native build will recompile the deleted build dirs.
- **Q6 final gates:** mobile `tsc --noEmit` exit 0, lint 0/0, full Jest 168/168 suites / 1008/1008 tests / 0 skipped / 0 failed (~174.6 s; 0 act, 0 worker-exit), APK verify 17/17 exit 0; sibling web `typecheck` 0, `vitest` 7 files / 85 tests 0, `build` 0 (`dist` 112 files, 0 APK), `wrangler`/CSP headers present; 11 DB gates all exit 0 including DB1-PG17 4/4, role/content 5/5, invite security 13/13, lifecycle PASS, restore-parity PASS, real-PG 69/69 files with dump/restore equal; device `NOT_RUN_DEVICE`.
- **Status classification:** `IMPLEMENTED`, `LOCALLY_VERIFIED`, `INDEPENDENTLY_ACCEPTED` / `LOCAL_HARDENING_ACCEPTED`; NOT `HOSTED_DATABASE_RECONCILED` (read-only only), NOT `HOSTED_MIGRATIONS_APPLIED`; `DEVICE_VERIFICATION_PENDING`; `PRODUCTION_SIGNING_PENDING`; `PUBLIC_RELEASE_PENDING`; `BLOCKED_EXTERNAL` (hosted approval + backup credential + Edge/secrets/SMTP/Auth dashboard + production keystore/GitHub Release); `PRODUCTION_READY` not declared. Model-binding limitation: dedicated role agent models (MiniMax-M3.1-Flash / DeepSeek-Flash / GLM-5.3-Flash / Qwen3.8-Flash) were unavailable in the harness; logical A00–A04 roles executed on the supported general-purpose runtime, no expensive fallback or paid credits used.
- **Owner action list:** (1) add the `BEUN Academy:database-backup` credential → physical dump/restore proof; (2) explicit approval for the 31 hosted steps + pre-apply dump; (3) deploy `admin-invite-instructor` with secret names / SMTP / `APP_WEB_ORIGINS` and Auth SMTP config; (4) toggle leaked-password protection; (5) create the instructor QA account; (6) production keystore / `BEUN_RELEASE_*` and GitHub Release publication; (7) physical device testing.
- **Evidence locations:** `.argon/v20/q0-git-state.md`, `.argon/v20/q1/{A01-frontend,A02-backend-native,A03-hosted-storage}.md`, `.argon/v20/q2/A04-review.md`, `.argon/v20/q3/{A01-q3,A03-storage-plan,A04-q3-review,commit-q1q3}.md`, `.argon/v20/q4/A03-approval-package.md`, `.argon/v20/q5/A02-cleanup.md`, `.argon/v20/q6/A04-final-gates.md`, `.argon/v20/q6/A04-final-gates-rerun.md`, `.argon/v20/q6/A04-q4q5-review.md`, `.argon/v20/q6/A01-q6-fix.md`.

## 2026-12-15 Architecture Commission Implementation Checkpoint (`24da047`, dirty=103)

- **Status summary**: `LOCAL_IMPLEMENTATION_ACCEPTED` (`QA5-LOCAL` accepted at #73; `REL6-QA-APK` built at #75, pending `QA5-FINAL`), `NOT_RUN_DEVICE`, `BLOCKED_EXTERNAL` (`HOST7A` hosted Supabase, `HOST7B` production signing/publication, destructive cleanup approval).
- **Database & OFF3**:
  - Added `0063_db1_atomic_contracts_and_cas.sql` (Notes v2, Restore v2, Announcement v2, Learning Path v2, Course Final v2 + Final Publish v2, Lesson Blocks v2, `operation_idempotency` RLS lock, submit/enroll hardening, `DB-SEM-10` immutable `review_snapshot_json`) and `0064_revoke_final_answer_options_dml.sql` (31 staged rollout steps in `supabase/ROLLOUT_MANIFEST.md`).
  - Installed `expo-sqlite ~58.0.19`, configured `app.config.ts` & `plugins/with-secure-store-backup.js` SQLite backup exclusions, and implemented `src/lib/offline/` (migrations, account-scoped durable drafts, 5-op allowlisted outbox, single-flight `syncRunner`) wired into `supabaseAssessmentRepository.ts` & `appServices.ts`.
- **Frontend, Backend & Sibling Web**:
  - Completed `UI2-LOCAL-1/2`, `UI2-INTEGRATION-1/2`, `UI4-SWEEP-1/2`, `OFF3-UI-PRIMITIVES-1`, `OFF3-UI-WIRING-1`, `UI-I18N-FINAL-SYNC` (0 missing translations), `API2-LOCAL-1/2`, `API2-RPC-1/2` (mobile + sibling web `0063` wiring), and `INFRA-WEB-CLOUDFLARE-1`.
- **Local Verification Gates**:
  - Mobile `tsc --noEmit` EXIT `0`, `npm run lint` EXIT `0` (`0` errors), Jest `167/167` suites (`1000` passed / `2` skipped) EXIT `0`, all 7 DB/PG 17.12 gates EXIT `0`.
  - Sibling Web `typecheck` EXIT `0`, `vitest run` `7/7` (`85/85`) EXIT `0`, `npm run build` EXIT `0` (`0` `.apk` in `dist/`).
  - Isolated 4-ABI QA APK: `artifacts/qa-20261215/android-qa/BEUN-Academy-QA.apk` (`107,590,952` B, SHA-256 `cc654375425316837cf274e22800b89c5ab497930c9a589b0c5c00db9c596c56`); all protected prior APKs untouched.

## 2026-12-14 V14.2 final implementation checkpoint (local, single-agent execution)

Head was `d04fc09`; efficient tier only; no hosted write, no device, no paid service, no
secret printed. Prior checkpoints untouched.

- **APK rebuild evidence closed (the item V14.1 left open).** The four-ABI internal QA artifact is
  `artifacts/v14-1-font-20261214/android-qa/BEUN-Academy-QA.apk`: **100,732,883 B**, i.e.
  **−2,175,516 B (−2.11 %)** against the preserved `102,908,399 B` baseline, and the delta reconciles
  to zero residual (`res/fonts` −1,826,972 · bundle −344,540 · `resources.arsc` −2,292 · zip overhead
  −1,712). SHA-256 `a0998f96…9de965b1`, `dev.beun.academy.qa`, 0.1.2 / versionCode 9, 4/4 ABIs × 26
  libraries, 26/26 ELF 16 KiB page-aligned, `res/CU.ttf` byte-identical to `Ionicons.ttf`, bundle
  6,999,580 → 6,655,040 B. Signing certificate is **Android Debug** and `aapt2 dump xmltree` shows no
  `android:debuggable`, so the artifact is internal QA and **not** a production release. Old APKs and
  `artifacts/release/` remain on disk.
- **Resource shrinking evaluated and rejected on measurement.** The reachable ceiling is 2.86 MB
  (2.84 %) against 85.66 MB of contract-required native payload, and the failure mode (AAPT2 short-name
  resource rewriting) cannot be verified without a device, so `shrinkResources` was not enabled. The
  19→1 font fix and its guard test are kept; R8 is already active.
- **Uncertain invitation deliveries no longer lock forever.** The new additive migration
  `0061_invite_delivery_reconciliation.sql` adds the admin-only
  `admin_reconcile_instructor_invitation_delivery(uuid)` RPC, which decides from `auth.users` evidence —
  the same fact GoTrue's single-transaction invite path makes authoritative. `admin-invite-instructor`
  now reconciles before it gives up (`planAfterReconciliation`) and retries the claim exactly once; the
  admin client surfaces the real token through `readFunctionErrorToken`, because supabase-js exposes the
  Edge Function body only on `error.context`. Proven test-first: the PGlite lifecycle harness grew to 11
  PASS sections (lost send, in-flight, landed, pre-existing account, outsider 42501, audit exactly once
  per state-changing outcome), plus 2 new validation tests and a 5-test repository mapping suite.
- **Hosted GoTrue behaviour was checked against the deployed version, not assumed.**
  `auth.schema_migrations.max(version)` = `20261116120000`, which maps to release `v2.198.0`; the invite
  handler at that tag confirms the transactional create+send and the `422` duplicate-e-mail path, so the
  definitive/deferred/uncertain split holds on the live instance.
- **Rollout grew to 28 steps and every local gate was re-run with 0061 in the chain**: real-PostgreSQL
  rehearsal **PASS** (66 files, inventory `59/135/188/592/224/67/57`, dump→restore schema identical,
  cluster deleted), PGlite parity **PASS**, revision drafts 19/19, migration security audit 16 checks,
  `tsc --noEmit` clean, ESLint `--max-warnings=0` clean, 16 tests across the translation-coverage and
  invite suites. No hosted migration has been applied and none will be before a real backup exists.
- **Distribution architecture verified read-only.** GitHub Releases allows 1,000 assets per release and
  **2 GiB per file with no total-size or bandwidth limit** (GitHub docs, fetched 2026-12-14), so the
  0.094 GiB QA APK fits with ~20× headroom. `yusufaliaskin/BEUNACADEMY` is already public with zero
  releases; the updater already pins downloads to `github.com/**/releases/download/**`
  (`src/features/updates/domain/releaseManifest.ts:68-74`) behind SHA-256 + certificate + versionCode
  checks, so no rewrite is needed. A live unauthenticated-download proof needs an actual published
  release, which is a user-approval action. Cloudflare Free stays the promo/download surface and the
  separate BEUN Academy web project was not touched.
- **Signing readiness is documented without values**: `.env.example` now lists the
  `BEUN_RELEASE_*` names in comments only, and `plugins/with-release-signing.js` still fails the build
  closed while any of them is unset. A real production-signed APK needs an operator-owned keystore.
- **Dependency findings assessed, no safe compatible update exists.** `npm audit --omit=dev` reports
  23 moderate and zero high/critical, all rooted in old nested `minimatch` copies reached through the
  Jest test toolchain and `@expo/fingerprint`; `expo` is on `58.1.1` against the `~58.1.0` range and the
  only remediation npm offers is `audit fix --force`, which would swap in `expo@52.0.49` — a breaking
  downgrade. No vulnerable package is imported by app runtime code, so the findings stay accepted with
  that evidence rather than being hidden by an override or an audit flag.
- Still open and external: **P01** row-level hosted backup (needs the
  `BEUN Academy:database-backup` Windows credential), the 28-step hosted migration approval, Edge
  Function deploy plus SMTP/Google/Apple/FCM secrets, the instructor QA account, three-role hosted QA,
  and device tests — **NOT_RUN_DEVICE** (the SDK `platform-tools/adb.exe devices` probe returned an
  empty list on a one-shot check; no polling).

## 2026-12-14 V14.1 continuation checkpoint (local, single-agent execution)

Continued from `5b7971b` on the free `efficient` tier only. Commits `bd6a483`, `9cb534c`, `d1c5232`; all
earlier checkpoints preserved. No hosted write, no device, no paid service.

- **Invite delivery (P04) closed against the provider contract.** GoTrue runs invite creation and the
  mail send inside one transaction, so a 429 proves nothing was sent while 408 and transport failures do
  not. `classifySendError` now returns `definitive`/`deferred`/`uncertain`; throttled sends release the
  claim and answer retryable 429, uncertain sends keep it so no duplicate invitation can exist. Proven by
  8 + 9 unit tests and the new `scripts/db/test-invite-delivery-lifecycle.cjs` PGlite harness (7 PASS
  sections over the real 0037/0053/0057/0058 functions).
- **Icon font weight (P03) measured and gated.** The barrel `@expo/vector-icons` requires all fifteen sets,
  so 19 `.ttf` files reached the graph; `Icon.tsx` now deep-imports Ionicons. Measured: 19→1 fonts,
  −430,000 B of minified JS, 3,687,116 B of font bytes dropped, 54 fewer modules. A static guard test keeps
  the barrel and any second family out.
- **Backup readiness (P01) proven as far as it can be without the credential.** `scripts/db/replay-to-real-pg.cjs`
  builds a disposable real PostgreSQL 17.12 cluster from the pinned portable binaries, applies the same
  65-file chain the PGlite harness replays with an identical inventory, then verifies a physical
  `pg_dump -Fc` → `pg_restore` round trip. Hosted rows are still not backed up: P01 stays
  **BLOCKED_EXTERNAL** on the missing `BEUN Academy:database-backup` credential.
- **Grant audit (P02) resolved, not hidden.** The +392 hosted `table_grants` rows are Supabase-provisioned
  `ALTER DEFAULT PRIVILEGES` (TRIGGER/TRUNCATE/REFERENCES), replay-only tables, and this batch's own
  narrowing; every narrowing was checked against mobile and web call sites, and `course_like_counts`
  plus the `app_private` like ledger now have named regression gates in the parity harness. Full
  decomposition: `artifacts/backup-20261213/GRANT_DELTA.md`.
- Still open: device tests (**NOT_RUN_DEVICE** — `adb devices` empty on a one-shot check, no polling),
  the instructor QA account, Edge Function deploy, and the rebuild evidence for the APK size saving.

## 2026-12-13 V13 continuation checkpoint (local, single-agent execution)

Continued from `5b7971b` on the free `efficient` tier only, as directed. The delegated role sessions
were reduced to read-only research after three of them failed mid-turn with `执行失败` while credits
were unchanged; every code change, build and gate below was run and re-measured in this thread.

Closed this wave:

- **Deep-link back navigation** became a governed invariant: `src/design-system/navigation/safeBack.ts`
  is the only file in `src/**` allowed to pop history, 92 call sites across 53 screens migrated with
  per-domain fallbacks, and `__tests__/frontend/back-navigation-guard.test.ts` now scans the whole tree
  with no ownership exclusions. `back-navigation-runtime.test.tsx` proves eight representative screens
  replace to their intended parent on cold entry and pop when history exists.
- **Hosted-only parity defect found and fixed**: `public.course_likes` and `api_set_course_like` are
  actively used by the app but exist in **no committed migration of either repository** (verified: the
  only mobile definition is the new guarded backfill; web repo has zero references). A restore built
  from the repository would therefore silently break course likes. The isolated replay proved the gap
  is wider than first recorded — `public.course_like_counts` is hosted-only too, and without it the
  committed chain aborts at `v14_secure_catalog_views.sql`. Additive remedy
  `supabase/migrations/20261213150000_hosted_only_parity_backfill.sql` needs **zero hosted writes**
  against the current database and is asserted by the revision harness.
- **APK signing classification is now enforced where it matters**: `classifySigning` was implemented
  from its test contract and wired into `scripts/release/verify-apk.cjs`, so `verification.json` and
  `report.md` carry `artifactKind`, `productionSigningVerified` and a plain-language verdict, and the
  local debug certificate is read for QA artifacts too instead of only production ones.
- **Rollout manifest** `supabase/ROLLOUT_MANIFEST.md` regenerated from `scripts/db/gen-rollout-manifest.cjs`:
  73 rows × 12 fields, tally CLI 3 / DIRECT_SQL+LEDGER_INSERT 24 / NOT_APPLICABLE 46.
  `stage-hosted-batch.cjs` now stages the CLI-admissible `20261213120000_v16_push_device_registry.sql`
  repack and states the true 0052 working-copy position (it retains `app_private` USAGE because invoker
  views check schema USAGE as the calling role).
- **Update-system contract audited by source**: SHA-256, exact byte size, published cert pin,
  same-signer-as-installed, package ID, versionCode, device and manifest minSdk, ABI compatibility,
  stall timeout, retry limited to transport errors, cancel, and fail-closed behaviour when the native
  inspector is unavailable are all enforced before the installer intent fires; no update path clears
  session or learner data. Manifest-absent cert pinning is deliberate and test-locked
  (`__tests__/native/update-release-gate.test.ts:88`), left unchanged.
- **Fresh four-ABI internal QA APK** built and independently verified: `dev.beun.academy.qa`,
  versionCode **9**, 0.1.2, 102,908,399 B, SHA-256 `0e73fb60…9aa9288e`, four ABIs × 26 libraries all
  `PASS`, `debuggable=false`, per-ABI page alignment verified, embedded bundle 6,999,580 B (different
  from the v8 artifact's 6,989,872 B, proving the bundler re-ran). Classified honestly as
  `internal-qa-debug` — **debug-signed, not a production release**. The previous `97dac66f…f73afae4`
  QA artifact and `artifacts/release/BEUN-Academy.apk` remain untouched.

Gate evidence for this tree: `npx jest --silent --maxWorkers=2` → 129 suites / 783 tests, exit 0;
`npx tsc --noEmit` → exit 0; `npx eslint . --max-warnings=0` → exit 0;
`node scripts/db/test-course-revision-drafts.cjs` → exit 0 (includes the parity-backfill assertion);
`node scripts/db/test-migration-security-audit.cjs` → `PASS — 16 checks`;
`node scripts/db/test-restore-parity.cjs` → `verdict: PASS`, exit 0.

**P01 backup and restore verification** (user-approved, read-only, 2026-12-13) closed the
`BLOCKED_EXTERNAL` restore claim for **schema** only. Eight artifacts in `artifacts/backup-20261213/`
capture the hosted baseline, including `hosted-guard-state.json` (read-only presence of all 27 objects the
pending batch drops or renames, which is what makes destructive steps reportable as hosted no-ops);
`scripts/db/test-restore-parity.cjs` replays 65 committed files into an
isolated PGlite from empty and diffs them against the measured live catalog with one shared
fingerprint formula (`scripts/db/restore-parity-fingerprint.sql`). Result: zero hosted-only tables and
zero hosted-only routines, identical views and sequences digests, local-only tables exactly the
pending batch, and the parity backfill (now including the hosted-only `course_like_counts` view)
proven a no-op on live state. Data is **not** restorable from the repository: 1,218 live rows across
39 tables, 4 auth users with 149 refresh tokens and email-only identities, and 13 Storage objects
(5,874,486 B) exist outside migration scope. `pg_dump`/`psql` 17.12 binaries are already present and
hash-pinned under `artifacts/tools/postgresql-17.12-portable/`, and `supabase/.temp/pooler-url`
provides the validated session-pooler endpoint, so the **only** missing input for a physical dump is
the database password — it must be stored as the Windows generic credential
`BEUN Academy:database-backup` (username `postgres.uyallpcykygkdcezpgym`), which
`scripts/db/preflight-hosted-connection.py` reports absent (error 1168). Until a dump is verified, the
row-level backup remains **BLOCKED_EXTERNAL** and gates production migration. The one replay-side shape
change (`0049:63` rename of `learning_path_courses.learning_path_id`) is a **measured hosted no-op** —
it is column-guarded and hosted already has `path_id` with the target primary and foreign keys, so the
5 live rows are unaffected; the only hosted-visible destructive step is `0037:51-55` consolidating the
profiles role guard into `trg_profiles_guard_role BEFORE INSERT OR UPDATE`, which tightens enforcement
and needs a post-apply QA smoke check. Full write-up: `docs/BACKEND.md` → Backup and restore
verification.

Still open: physical-device validation (`adb devices -l` empty, no emulator) is **NOT_RUN_DEVICE**;
the isolated restore rehearsal now **PASSES for schema** (`scripts/db/test-restore-parity.cjs`,
65 files replayed from empty; see `docs/BACKEND.md` → Backup and restore verification) but the
**physical row dump stays BLOCKED_EXTERNAL** — 1,218 live rows, 4 auth users / 149 refresh tokens and
13 Storage objects have no verified backup, so hosted migration application still requires a real dump
plus explicit approval. Production keystore and signing, OAuth/SMTP/FCM credentials, Edge Function
deployment, Site URL and redirect allowlist, QA account creation and publication all require explicit
approval. All thirteen required external accesses are consolidated with their measured status in
`docs/BACKEND.md` → Required external access; items 1, 2, 7, 8, 10 and 11 are the hard gates, and no
secret value is requested in chat anywhere.

**P04 invitation Edge Function** was audited against source and one real defect was fixed: the function
never called `release_instructor_invitation_delivery`, so a definitively rejected send stayed locked under
`0058`. It now releases the claim only on a provider 4xx and keeps it for every unknown outcome
(`supabase/functions/admin-invite-instructor/delivery.ts`), gated by 14 tests with a clean `tsc --noEmit`
and ESLint run. Deploying it still needs items 2, 7 and 8.

Product: BEÜN Academy · Version: 0.1.2 · VersionCode: 9

## 2026-12-12 working checkpoint (in progress)

This checkpoint supersedes historical gate and artifact claims below where they differ. HEAD is
`d9fc839`; the working tree contains preserved user changes. Final acceptance remains open.
Hosted Supabase was inspected read-only (CLI 3.6.0, `supabase db query --remote --read-only`,
exit 0): ledger 30, latest `20261206132044`; 0035/0049/0052 have no ledger entries. Catalog:
55 public tables, 89 public functions (47 `api_*`), 156 public policies, zero public tables with
RLS disabled. Several required learning, support, invitation and push RPCs are absent. Partial
0035 comparison matched 28 function bodies, 38 policy name/command/role tuples, five validated
constraints and seven indexes; full equivalence is unverified. No hosted writes occurred.

Hosted rollout remains HELD: complete 0035 reconciliation, migration ordering/version mapping,
verified backup and restore, fresh/upgrade/atomic rehearsal and explicit approval are required.
Candidate order is 0037–0052, `20261213120000_v16_push_device_registry` (CLI-admissible repack of the
legacy `v16_push_devices.sql`), 0053–0059; 0052/0053/0059 need an atomic
plan. The schema dump dry run exited 0, but the actual schema-only attempt exited 1 because Docker
was missing. No verified backup exists; Auth config, Storage bytes and restore are unverified.

Local focused media and invitation tests passed (15/15; 10/10 respectively), with mocked service
boundaries. Physical Android verification is NOT_RUN_DEVICE: `adb devices -l` returned no device,
and the user cannot attach one now; no SDK emulator executable was found. The existing QA APK was
archived and hash-verified (`93f2f6093bf1ca79bd8fdb6cb88e71d19dd23c169ee0046168691c2731cf1ddd`);
the original remains in place. The internal QA candidate was built and statically verified as recorded below.
Production signing, hosted deployment, push and publication remain blocked or require approval.


Product: BEÜN Academy · Version: 0.1.2 · VersionCode: 8

## 2026-12-13 Android and backend follow-up (local)

- The unchanged QA APK matches SHA-256 `97dac66f5e949361b6fd4846a904acc8ed043d675de641c4cc91d101f73afae4`.
  Its 26 arm64 native libraries pass static 16 KiB ELF alignment and ZIP alignment checks; this is
  not physical-device validation. Package `.qa`, version 0.1.2/code 8, minSdk 24, targetSdk 36,
  compileSdk 37 and debug signing were inspected. No ADB device was attached.
- Source now requests React Native's four default ABIs for general builds; the existing QA helper
  explicitly requests arm64 only. Production verification checks 16 KiB, the four ABI directories,
  per-ABI core libraries and a pinned certificate distinct from this workspace's debug certificate.
  That comparison alone does not classify every possible debug certificate. Architecture-specific optional
  libraries are reported for review, not automatically treated as failures. Cached React Android
  AAR covers four ABIs; other native modules and a production multi-ABI build remain unverified.
- Local update-check timeout now remains active when a caller supplies an abort signal. Notification
  startup avoids duplicate routing when a listener and initial response report the same tap. Mocked
  focused Jest passed 28/28; these source changes are absent from the preserved QA APK.
- Update downloads use a native streaming SHA-256 and size check, repeated immediately before the
  Android installer opens. The inspector checks actual ZIP ABIs against release metadata and the
  device, and requires identical active signer sets. Signer rotation is fail-closed pending a
  verified lineage implementation. Java fixture tests passed 13 cases; targeted offline Android
  Kotlin and Java Gradle compilation exited 0 in 56.1 seconds. No APK or device test was run.
- A04 reported full Jest 123 suites / 722 tests exit 0; after explicit Jest-global imports in two
  verifier tests, those tests passed again (2/2), full lint exited 0, and focused regression passed
  10 suites / 63 tests. Guest Chromium reduced-motion onboarding progressed through pages 1–3;
  `artifacts/qa-a04-20261213-regression/onboarding-browser.log` records that check. Authenticated
  role flows and physical-device acceptance remain unverified.
- An isolated native PostgreSQL 17 fixture rehearsal applied the 24-migration candidate and
  demonstrated rollback on an injected failure. Dummy backup/restore also passed locally; neither
  result is a backup of hosted data or authorization to deploy.
- Production signing and all real hosted migration, configuration, Edge deployment, push delivery
  and publication still require the project's explicit scoped approval. Provider credentials,
  protected backup, independent restore and real device acceptance remain open.

## 2026-12-12 backend readiness update

- Read-only Management API: no listed database backups and PITR disabled. Database token access
  state unavailable and own member-rule query returned 406; existing CLI access does not prove
  native database connectivity. A protected backup, Storage object coverage and isolated restore
  verification remain open. No hosted changes were made.
- Auth config reports email enabled, registration allowed, email confirmation required, Google
  and Apple disabled. Site URL is not loopback; the production callback is listed, while the QA
  callback was not found literally (wildcard coverage remains unverified). SMTP fields exist but
  actual delivery and credential validity are unverified. No hosted Edge Functions or custom Edge
  secrets were listed. Storage file limit is 50 MiB.
- Read-only Security Advisor returned 82 warnings: 20 anonymous and 61 authenticated executable
  security-definer notices, plus leaked-password protection. These are not automatic exploit
  findings. 0053 locally targets the 20 anonymous notices and one authenticated helper; remaining
  authenticated grants need contract-by-contract review. Hosted fixes are not deployed.
- `npm audit --json`: 25 moderate nodes; `npm audit --omit=dev --json`: 23 moderate nodes,
  including build/test tooling present in the production dependency tree. Root paths include
  `react-native-svg` → `css-select` → `css-what`, Expo fingerprint → minimatch and Jest → glob.
  Patched root versions require major transitive changes; no override was applied without
  compatibility proof. No dependency or lockfile was changed.
- A cancelled TUS upload's late success callback could remove the object used by a successful
  retry. The local callback now ignores settled uploads and does not delete the shared object;
  focused mocked media/lifecycle tests passed 18/18 and scoped ESLint exited 0. A successful late
  upload can leave an orphan needing separately authorized reconciliation. The delivered QA APK
  predates this source change; it has not been rebuilt.

## 2026-12-12 QA candidate evidence

- Source commit `61bbfe9e1a725e25581641e4ae9fa50fe1c3aa17`; tracked Android/app inputs match
  that commit. The checkout also retains unrelated dirty docs, an E2E script, CLI state and
  historical 0049/0052 edits; it was not clean. The candidate input/status manifest and build
  log are in `artifacts/qa-candidate-20261212/`.
- Offline `scripts/android/build-internal-qa.ps1` with isolated output paths: exit 0, 631.8 s.
  Canonical verifier passed 14/14 and QA verifier passed. APK: `dev.beun.academy.qa`, label
  `BEUN Academy`, version 0.1.2/code 8, min 24/target 36, arm64-v8a, non-debuggable,
  Android debug certificate, v2 signature and embedded Hermes. Size 39,401,812 bytes; SHA-256
  `97dac66f5e949361b6fd4846a904acc8ed043d675de641c4cc91d101f73afae4`. Desktop delivery
  was hash-verified; the prior APK and an additional pre-swap copy remain archived.
- Verification includes launcher, QA deep link isolation, widgets/shortcuts, manifest permission
  checks and bundle credential-pattern checks. Those checks do not establish absence of every
  possible secret. `verification/verification.json` and `qa/APK-QA.json` contain the check results.
- Local TypeScript and ESLint exited 0; Jest 116 suites / 706 tests passed. Guest browser render
  45/45 and guest axe 11/11 passed; evidence `artifacts/qa-a04-20261212-1935/qa-results.json`.
  These checks do not prove authenticated or physical-device behavior.
- The hosted rollout remains HELD; required hosted RPCs are absent. Production signing, real
  push and physical-device acceptance remain blocked or require approval. This debug-signed APK
  is for QA, not a production release.

## Gates

| Gate | Status | Evidence |
|---|---|---|
| G0 Existing project preserved | PASS | Previous commits preserved; source consolidated, nothing reset |
| G1 Repository clean/organized | PASS (canonical artifacts) | `artifacts/release/` + `artifacts/verification/` updated; `artifacts/v15/` removed; APKs/ZIPs stay out of Git |
| G2 Version 0.1.2 consistent | PASS | package version and app config `versionCode: 8` |
| G3 Branding | PASS (source) | BEÜN Academy label, safe-zone icons; launcher masks NOT_RUN_DEVICE |
| G4 Secure persistent session | SOURCE PASS | unit tests; native lifecycle NOT_RUN_DEVICE |
| G5 Splash/startup | SOURCE PASS | watchdog + bounded intro; device NOT_RUN_DEVICE |
| G6 Navbar/navigation | SOURCE PASS | persistent tab bar; device NOT_RUN_DEVICE |
| G7 All screens reviewed | WEB COVERAGE | 82 Expo Router screens opened in Chromium. See SCREEN_COVERAGE and implementation report for state coverage. Native visual pass NOT_RUN_DEVICE |
| G8 Light/dark | NOT_RUN_DEVICE | tokens in place |
| G9 Responsive/safe area | NOT_RUN_DEVICE | token/safe-area contracts in place |
| G10 Motion | PARTIAL | existing presets; device NOT_RUN_DEVICE |
| G11 Permission lifecycle | SOURCE PASS | central manager; device NOT_RUN_DEVICE |
| G12 Push delivery | BLOCKED_EXTERNAL | Firebase/EAS credentials and hosted `push_devices` migration approval missing |
| G13 Widgets | SOURCE PASS | APK receivers verified; launcher NOT_RUN_DEVICE |
| G14 Shortcuts | SOURCE PASS | APK resource verified; launcher NOT_RUN_DEVICE |
| G15 Offline behavior | PARTIAL | identity restore; content cache device check pending |
| G16 Backend/RLS | LOCAL PASS | 0037–0048 tested with isolated PostgreSQL/PGlite fixtures. Hosted rollout awaits approval |
| G17 Security regression | PASS | Jest/contracts, manifest review |
| G18 Performance measured | NOT_RUN_DEVICE | no release-device baseline |
| G19 Memory/battery | NOT_RUN_DEVICE | no device profiling |
| G20 Standalone APK | Archived evidence | Existing `versionCode: 8` APK was verified against its own source checkpoint |
| G21 Production signing | BLOCKED_EXTERNAL | needs user-approved keystore |
| G22 GitHub update pipeline | PARTIAL | workflow exists; signing secrets pending |
| G23 Physical Android QA | NOT_RUN_DEVICE | no ADB device |
| G24 Legal/release prerequisites | BLOCKED_EXTERNAL | brand/legal/Play approvals |

## Current automated baseline

- TypeScript 0 errors; ESLint 0 errors (15 accepted test-mock warnings); Jest 92/92 suites, 566/566 tests PASS (2026-12-08 continuation adds `bootstrap-routing`, `authgate-restore-race`, `primitives-a11y-contract`, sign-in/SIGNED_OUT race cases, exact network-identity coverage) + config/native plugin tests (`__tests__/native/native-plugins-and-config.test.ts` 6/6 PASS after `versionCode: 8` bump).
- P0/P1 real-device remediations included in this build: Kotlin `BeunLiquidGlassView.kt` layout fix, `BeunTabBar.android.tsx` static surface, `timedFetch` / `AuthGateContext` login-freeze fix, Guest Data Isolation, and `#0032A0` corporate blue root tokens.
- Web responsive & accessibility audit: 0 responsive overflows, 0 missing input labels, 0 `<44dp` touch targets.
- 0.1.2 internal APK: `artifacts/release/BEUN-Academy.apk`, 39,090,412 bytes,
  SHA-256 `42ea63a92e5fcfef82cd2cdfb70131203b9c2a181908451493bf9a8fcf15b736`,
  package `dev.beun.academy.qa` (internal test), versionCode 8, label `BEÜN Academy`,
  debug certificate `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`,
  arm64-v8a, minSdk 24 / targetSdk 36, `debuggable: false`,
  embedded Hermes bundle (force-rebundled and freshness-checked by the build script),
  4 widget receivers + `shortcuts.xml` + `Ionicons.ttf`.
- Build provenance: the earlier `versionCode 6` build was byte-identical to the previous APK (JS bundle task stayed UP-TO-DATE) and was rejected. The build script now deletes every generated bundle, fails closed if the bundle was not regenerated in that run, and then runs canonical `verify-apk.cjs`. Final `versionCode 8` build (4m52s) produced a distinct hash `42ea63a9…`; source committed at `08e2335`; file, `update-manifest.json` and `SHA256SUMS.txt` all report the same SHA/size/cert.
- Verification: `artifacts/verification/verification.json` + `report.md` (`verify-apk.cjs` 14/14 fail-closed checks PASS; legacy `verify-internal-qa.ps1` still expects superseded `Academy QA` label).
- Physical device re-verification: `NOT_RUN_DEVICE` (`adb devices -l` empty). External blockers (`BLOCKED_EXTERNAL`): Firebase/EAS credentials, hosted `push_devices` migration approval, production keystore, and public release.
- Update manifest: `artifacts/release/update-manifest.json` (channel `internal-test`, `versionCode: 8`) + `artifacts/release/SHA256SUMS.txt`, both matching the APK SHA-256.

## Repository consolidation

- Legacy artifacts (v10–v16, screenshots, logs, ZIPs) moved to
  `C:\Users\yusuf\Desktop\BEUN-Academy-Archive\2026-12-07-preconsolidation`.
- Legacy docs (v14/v16, pre-release, qa, screenshots, master) archived outside the repo.
- Canonical docs: README, CHANGELOG, ARCHITECTURE, DEVELOPMENT, DESIGN_SYSTEM, BACKEND, SECURITY,
  ANDROID, TESTING, RELEASE, PROJECT_STATUS, SCREEN_COVERAGE (78 route files classified).
- Removed unreferenced dependencies `@noble/hashes` and `@supabase/ssr`; lockfile sync.
- `artifacts/` canonical outputs: `release/` + `verification/`; APKs/ZIPs stay out of Git.

## 2026-12-08 implementation continuation (single agent + Codex read-only assist)

- **Baseline gates re-verified on `e7413dc` before changes:** `tsc --noEmit` 0; `eslint .` 0 errors; Jest 89/89 suites, 553/553 tests.
- **Bootstrap routing fix** (`src/app/index.tsx`): the entry router no longer navigates to `/(tabs)/home` while the session is still `loading`, and no longer routes past a `restoreError`. Regression suite `__tests__/frontend/bootstrap-routing.test.tsx` (4/4, RED→GREEN verified).
- **Sign-in race fix** (`src/providers/AppServicesProvider.tsx`): a queued empty auth event (`INITIAL_SESSION` null) landing during `AUTHENTICATING` is ignored instead of flipping the screen to `UNAUTHENTICATED`. Covered in `login-freeze-regression.test.tsx` (7/7).
- **Restore race fix** (`src/providers/AuthGateContext.tsx`): a late `resolveSession` result is applied only while the gate is still `loading`, so it can no longer override an explicit guest/sign-in transition. Covered in `authgate-restore-race.test.tsx`.
- **Module graph:** migrated `pushRegistration` from the `AppServices` type to a structural `PushRegistrationPort`; import cycles 0.
- **Graphify regenerated on current HEAD** with reproducible tooling (`npm run graphify` → `scripts/graphify/generate-graph.cjs` + `analyze_graph.py`): 362 nodes, 1554 edges, 0 cycles, 11 communities. External `graphify` CLI is not installed; this is reported as an AST-equivalent graph, not the official CLI.
- **Codex CLI assist:** `codex exec -s read-only` auth/navbar review (ChatGPT login, `codex-cli 0.174.0`). Six findings; the two real gaps (findings 1–2) are fixed above, findings 3–4 were already mitigated and covered by existing tests (synchronous `SIGNED_IN` callback, network/timeout error mapping), finding 5 confirmed no double safe-area padding.
- **Post-change gates:** `tsc` 0; `eslint .` 0 errors (15 accepted test-mock warnings); Jest **92/92 suites, 565/565 tests PASS**.
- **Final APK (versionCode 8):** hardened pipeline forced a JS re-bundle and failed closed on freshness; `verify-apk.cjs` 14/14 PASS; SHA-256 `42ea63a9…`; file, manifest and SHA256SUMS consistent.
- **Network identity hardened:** `timedFetch` coalescing now compares the exact authorization/apikey/header identity instead of an FNV digest, so hash collisions can never merge two callers; regression covered in `__tests__/services/timed-fetch.test.ts` (14/14).
- **Notifications pagination:** `useNotifications` is now `useInfiniteQuery`; the screen exposes an accessible "Daha fazla yükle" control (typed `AppError` preserved after verification).
- **Build pipeline hardened:** `scripts/android/build-internal-qa.ps1` deletes generated JS bundles, fails closed if the bundle was not regenerated in this run, and runs canonical `verify-apk.cjs`; legacy `verify-internal-qa.ps1` label expectation (`Academy QA`) fixed to accept `BEÜN Academy`.
- **Web render review:** 7 routes × light/dark captured with Playwright + axe (14 states, 0 WCAG A/AA violations, 0 console errors); evidence in `artifacts/verification/screen-review/`.
- **Device / external:** physical Android verification remains `NOT_RUN_DEVICE` (`adb devices -l` empty). Push credentials, hosted `push_devices` approval, production signing and public release remain `BLOCKED_EXTERNAL`.

## 2026-12-09 Graphify CLI integration and project memory

- **Graphify CLI `0.9.129` is now the code-discovery and architecture layer** (`C:\Users\yusuf\.local\bin\graphify.exe`; user PATH already contains it, current shells need `export PATH="$PATH:/c/Users/yusuf/.local/bin"`). No Graphify MCP server is configured; integration is terminal + `AGENTS.md`.
- **Graph:** `graphify extract . --code-only` → 693 code files, 5637 nodes, 19445 edges, 220 communities, 0 import cycles. Free local modes only; token cost 0 (no LLM API key in the environment).
- **Coverage:** TypeScript/JS, JSON, YAML, Python, PowerShell, Kotlin (8), Swift (2), SQL (59) and gradle are in the graph after installing `tree-sitter-sql 0.3.13` into the Graphify tool environment and root-anchoring `/android/`, `/ios/` in `.graphifyignore`. Markdown docs and images stay out of `--code-only` graphs.
- **Token economics:** `graphify benchmark` → corpus 281,850 words ≈ 375,800 tokens, ~1,599 tokens per query, **235.0x** reduction.
- **Complementary surface index** (`npm run graphify:surfaces` → `graphify-out/surfaces/project-index.json`) covers what the graph does not: 749 files, docs→code references, test→source links (graphify `tests` misses call edges from test files) and Supabase detail (63 tables, 4 views, 133 functions, 196 policies, 25 RLS tables, 42 grants).
- **Legacy src-only AST tooling** moved to `graphify-out/legacy-ast/` (`npm run graphify:legacy-ast`) so it can no longer overwrite Graphify's `graph.json`.
- **Rules:** Graphify usage, session-start freshness check and end-of-cycle update are in `AGENTS.md`; commands are in `docs/DEVELOPMENT.md`.
- **Gates on this tree:** `tsc --noEmit` exit 0; `eslint .` exit 0 (0 errors, 18 warnings); `jest` exit 0 — **98/98 suites, 596/596 tests PASS**.

## Next

1. Device connection for physical Android native gates (`NOT_RUN_DEVICE`).
2. User approvals: hosted `push_devices` migration, Firebase/EAS credentials, production keystore, public release.


## 2026-12-08 role architecture implementation (source + web, APK frozen)

Product roles are **Kullanıcı / Eğitmen / Yönetici** (`user | instructor | admin`) with a central capability contract (`src/features/auth/domain/permissions.ts`). Current source requires an explicit instructor role for studio access and retains legacy profile values in the database.

- **Guest mode removed from runtime:** `AuthGateStatus` is `loading | unauthenticated | authenticated`; `GUEST`, `isGuest`, `enterGuestMode`, guest CTAs (login, onboarding, session-expired), guest browse bypass and guest query-scope branches were deleted. Only `/legal/*` remains readable during registration consent; every product route renders `Giriş gerekli` or redirects to login.
- **Registration:** split `Ad` / `Soyad` fields with Unicode/Turkish-safe validation; no role selector. Auth metadata carries `first_name`, `last_name`, `display_name`.
- **Role routing:** session + backend profile role decide the workspace (`/studio` for instructor/admin, `/(tabs)/home` for user); entry router and login/register/MFA/provider flows share `resolveWorkspaceRoute`.
- **Instructor workspace:** studio layout and repository now accept instructor/admin (`canAccessStudio`). Draft creation stamps `owner_id` + `review_status='draft'`; instructors submit for review instead of publishing.
- **Admin instructor management:** `/studio/instructors` screen with promote-by-email, invitations, suspend/activate, revoke (audit-logged RPCs). Email delivery Edge Function source is present but **not deployed**.
- **Database (APPLIED unintentionally on 2026-12-08, additive):** `supabase/migrations/0035_role_architecture_instructor_workspaces.sql` added names/status, instructor role value, course ownership + assignments, review workflow, ownership-scoped RLS for courses/modules/lessons/blocks/assets/quizzes/finals/projects, the private `course-media` bucket, audit events, invitations and admin/user/stats RPCs. A shell command substitution executed the approved-format CLI command without user approval; read-only verification confirmed data preservation (4 profiles, 3 courses, 5 enrollments) and active policies/RPCs. Version is not recorded in `schema_migrations`; disclosed in USER_ACTIONS.
- **Expo Web smoke (`scripts/e2e/role-architecture-smoke.cjs`):** login has no guest CTA, registration shows split names and no role selector, `/home` without session is guarded, QA user lands on `/home`, QA admin lands on `/studio`, and `/studio/instructors` renders. The pre-migration directory 404s were resolved by the applied 0035 schema and follow-up signature fix.
- **Gates after source changes:** `tsc` 0; Jest **93/93 suites, 567/567 tests PASS**; ESLint 0 errors.
- **Artifact freeze respected:** no APK build, no versionCode change (stays 8), no push, no GitHub release.

Pending approvals: Edge Function deployment (`admin-invite-instructor` + secrets), recording migration 0035 in `schema_migrations`, physical Android device (`NOT_RUN_DEVICE`).


## 2026-12-08 cleanup pass (measured)

- Removed regenerable Android outputs `android/app/build`, `android/build`, `android/.gradle`
  (untracked; 0 tracked files): `android/` 1.2 GB → **295 MB**; repository excluding
  `node_modules` ≈ **305 MB**. Source, native Kotlin, migrations, assets, secrets and the
  Build 8 APK were not touched.
- Build 8 APK re-hashed after cleanup: `artifacts/release/BEUN-Academy.apk`, 39,090,412 B,
  SHA-256 `42ea63a9…`; manifest and SHA256SUMS remain consistent.
- `graphify-out/` is generated and now gitignored; canonical docs remain the files in `docs/`
  plus root `README`/`CHANGELOG`.
- No uncontrolled `git clean`/reset was used; untracked leftovers are the local graph output and
  a pre-existing `scripts/e2e/v111-audit.cjs`.


## 2026-12-09 full revision publication

- Migration `0045_full_course_revision_publication.sql` (local, not applied to hosted):
  published-course drafts now publish course metadata plus added/edited/moved/removed
  modules, lessons, blocks, assets, quizzes, finals and mini projects in one transaction.
  Removals carrying learner progress, notes, bookmarks, attempts or project progress are
  rejected and the whole publish rolls back. Quiz/final content edits bump only that
  assessment version, so stored attempts stay bound to their original version.
- Review screen receives the published snapshot (`live`) and shows a change summary
  (added/removed/renamed/moved modules and lessons, quiz/final/project changes, block delta).
- Revision editor is now tabbed (Course / Curriculum / Exams / Projects) and lives in the
  snapshot: module and lesson CRUD + reorder + move, block editing, video upload (50 MB,
  cancel), quiz/final question and option editing, mini-project fields, cover upload for
  published-course revisions (new immutable key; storage policy extended).
- Gates (2026-12-09): `tsc` 0; ESLint 0 errors (15 accepted test warnings); Jest 98 suites /
  596 tests PASS; `node scripts/db/test-course-revision-drafts.cjs` PASS (cover gate, full
  topology publish, learner-data guard + rollback, safe removal, quiz version bump);
  `0045` grant contract PASS; translation coverage PASS.
- Hosted rollout of `0037`–`0045`, Edge Function deployment, real hosted instructor
  scenario and physical-device gates remain pending approval (`NOT_RUN_DEVICE` /
  `BLOCKED_EXTERNAL`). No hosted mutation, APK build, versionCode change, tag, push or
  release in this session.


## 2026-12-09 V2 directive takeover

- Head `d00f524`, clean tree; revision system preserved (no rewrite).
- `AGENTS.md` now allows bounded, economical subagents only when the active directive grants
  conditional delegation; the main agent still owns contracts, migrations and verification.
- Three read-only audit subagents were attempted and all stopped with a daily-quota 403 before
  returning results, so work continued single-agent and the broad screen audit remains open.
- Gates: `tsc` 0; ESLint **0 errors / 9 warnings** (down from 15; the 6 auto-fixable import
  order warnings were fixed and their suite still passes; the remaining 9 are `require()`
  calls inside `jest.mock` factories); Jest 98 suites / 596 tests PASS; both PGlite SQL gates PASS.
- Screen inventory reconciled: `src/app` has 81 route files; five studio/revision routes were
  missing from `docs/SCREEN_COVERAGE.md` and are now listed.
- Hosted migration history (read-only `list_migrations`): last recorded version is
  `20261206132044` (v14f). 0035 has no history record (known, disclosed) and **0037–0045 are not
  applied**; the pending approval list is therefore 0037–0045 plus the 0035 history record.
- Fixed defect: `MfaScreen` called Supabase Auth MFA directly from the screen. The calls moved to
  `src/features/settings/data/mfaRepository.ts` behind `useMfaRepository`; new
  `__tests__/features/mfa-repository.test.ts` 5/5 PASS.

## 2026-12-09 mobile integration

- Local migration 0046 follows published revision support in 0045. Lesson writes
  resolve their owning module. Revision removal preserves learner-linked rows,
  including highlights and study sessions. Ordinary draft deletion still cascades.
- Compact quizzes place navigation above submit. Quiz and final navigation stays locked
  during submission. Video components invalidate pending work across lesson, tab,
  unmount or account changes.
- Local migration 0047 authorizes private media for new lessons in an owned, saved
  revision. The editor enables the upload control after a confirmed save. The
  isolated gate covers URI-only media publication and legacy alias conflicts.
- Chromium opened 82 screens across 182 route, role and theme states. Hosted rollout
  approval remains open for 0037–0047. The existing APK and physical-device verification
  status are recorded in the implementation report.

## 2026-12-10 quality refinement

- 0048 preserves quiz, final, and mini project history when revision publication
  removes their content. The isolated revision database runner passed 15 groups.
- Chromium opened and captured all 82 screen files across 182 role and theme states.
  Explore's filter sheet passed keyboard entry, cycling, Escape, and focus return.
  Firefox and WebKit passed the public navigation smoke.
- Revision authoring now offers an on-demand video preview. A Chromium fixture
  verifies actual playback time progression from intercepted range-served media,
  upload cancellation and retry, and review/publish. Published learner playback
  and a real hosted progress write remain pending.
- The current hosted ledger reports `20261206132044`, with 0035 and 0037–0048 missing
  from the ledger. A read-only catalog query confirmed 0035 role tables and absence of
  the sampled later revision objects. Deployment awaits separate approval.
- The Kotlin compile passed. Device evidence is `NOT_RUN_DEVICE` and the existing APK
  remains archived. Its version/build identity is tied to its source checkpoint.

## 2026-12-10 V8.5 implementation (real changes, verified)

Single agent; Expo Web + Chromium real render/interaction. Verified real product changes:

- **Auth tablet balance** (`AuthLayout.tsx`): ≥600dp forms use a vertically centered
  container; the tallest form (Register) does not clip (flexbox drops to top on overflow).
  Verified Chromium 834×1112 light/dark.
- **Register de-duplication** (`RegisterScreen.tsx`): password placeholder and helper both
  said "En az 8 karakter"; helper removed.
- **final_answer_options RLS** (`supabase/migrations/0051_final_answer_options_rls.sql`):
  0015 attached policies + an authenticated grant but never enabled RLS (only sibling final
  tables). Policies were inert → `is_correct` read/write exposure. 0051 enables RLS (idempotent)
  and revokes anon; studio editors keep working via the 0037 owner_write policy, learners use
  SECURITY DEFINER RPCs. PGlite asserts `relrowsecurity=true` (18/18).
- **Legal empty/error centering** (`LegalDocumentScreen.tsx`): empty/error branches centered
  below the header (header stays top).
- **Legal safe back** (`LegalDocumentScreen.tsx`): `router.back()` was a no-op on deep links
  (GO_BACK warning); `goBack()` falls back to `router.replace('/')`.
- **Not-found copy** (`+not-found.tsx`, `tr.ts`, `en.ts`): removed title/description repetition;
  shell test realigned to the new contract.
- **Cleanup**: removed unused `AdminSupportScreen` wrapper (0 production use); its render test now
  targets `StudioSupportScreen` (coverage preserved). Orphan scan now 0.

Verification harnesses (real Chromium): `scripts/e2e/v85-design-capture.cjs` (5 routes ×
2 viewports × light/dark = 20/20, 0 overflow), `scripts/e2e/v85-axe.cjs` (WCAG 2.0/2.1 A/AA =
0 violations), `scripts/e2e/v85-functional.cjs` (10/10 public-flow assertions, 0 console errors),
`scripts/e2e/v85-auth-interactions.cjs` (typing + tab + password reveal).

Gates: `tsc` 0; `eslint .` 0/0; Jest **102 suites / 629 tests PASS**; PGlite **18/18**.
Cleanup measurement: `src` 393→392 files; test files 101; migrations 59→61 (0049, 0050, 0051);
deps 48. Checkpoints: `612bdfb`, `38a060d`, `690bc22`, `fbfa78c`, `e28a8ca`, `f926e21`, `be65f89`, `85f2887`.

Blocked (external): authenticated screens and tablet master-detail need a hosted QA account;
hosted rollout 0037–0051, Edge Function/SMTP and physical device QA await approval.

## 2026-12-11 V12 wave

Base `17c9ddd`, all four agents' changes integrated and committed as one checkpoint.

Backend hardening (A02): courseMedia account-scoped upload cache with network-failure
resume wiring and orphan cleanup; useLearning serialized video checkpoint saves;
supabaseFinalPort cross-account draft guard; admin-invite-instructor edge function
validation extracted to `validation.ts`; N+1 course-title loop batched in
supabaseAssessmentExtrasRepository (single `.in()` query). New suites:
media-upload-recovery, video-checkpoint-order, admin-invite-instructor-validation,
updated final-draft-persistence and supabase-assessment-extras.

Frontend (A01/A03): locale fixes (NotificationsScreen, ContentReviewScreen,
UserManagementScreen, LessonVideoField), StudioManageAudit Divider token,
CourseDetailScreen copy unify; tablet pass — QuizHistoryScreen and
CourseRevisionQueueScreen 2-col grids, AnnouncementsScreen 2-col card grid,
InstructorDirectoryScreen and StudioManageScreen reading width; stale local-backend
empty-state copy replaced with connection-state copy and 6 orphaned en.ts keys removed.

QA harness (A04): `scripts/e2e/v12w04-qa.cjs` + probes; results in
`artifacts/verification/v12w04/qa-results.json` (local-only, gitignored dir).

Gates at this tree: `tsc` exit 0; `eslint . --max-warnings=0` exit 0; Jest **105 suites /
640 tests PASS**; PGlite revision harness **18/18** exit 0.

Hosted ledger (read-only): latest `20261206132044`; 0035 absent from ledger; 0037–0052
and v16_push_devices pending rollout. No hosted write.

Approval queue: backup → 0035 reconciliation → 0037–0052 + push-device migration rollout
→ Site URL / redirect allowlist / email template / SMTP → edge function deploy →
OAuth + push credentials → Android keystore/signing → legal text review.

Blocked (external): everything in the approval queue; physical device QA.
