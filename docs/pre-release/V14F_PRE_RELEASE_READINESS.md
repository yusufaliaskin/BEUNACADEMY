# BEÜN Academy — Pre-Release Readiness (GitHub-first, v1.0.0 target)

Status: **READY_FOR_SIGNING_APPROVAL**
No APK/AAB/Gradle/EAS/Dev Client build, keystore, signing, push, release or DNS/WAF change was performed.

## A. Security / data contract

- Atomic rate limiting: transaction-scoped advisory lock per user+bucket, bounded retry; AFTER-INSERT triggers for idempotent paths; separate `course_unlikes`; bounded 7-day ledger pruning; trigger EXECUTE revoked from PUBLIC.
- Real concurrency proof: 8 parallel support inserts → 5 accepted / 3 `RATE_LIMITED` / 0 server errors; concurrent like/unlike no-ops produced exactly one state change per pair. QA rows/events removed.
- Catalog/RLS retained: `v_course_catalog` invoker-rights, `course_like_counts` published-only, anon cannot read drafts; role/count/sort/pagination matrix unchanged from V14F.
- Avatar remains public-read by product decision; writes owner-folder only, 2 MB, MIME allowlist, client magic-byte sniff. Legal text must state public avatar visibility.
- Account deletion remains a request + prepared server-side contract (Storage removal → Admin `deleteUser` cascade), disabled pending legal approval.
- Dependency: 0 critical/high; 20 moderate remain in Expo CLI/Jest tooling; cross-spawn 7.1.2 fixes GHSA-3xgq-45jj-v275, GHSA-ghv9-86vm-4v8m, GHSA-w3gc-668g-rf8f. No `--force`.

## B. Experience / performance

- Latest screen set preserved (AuthLayout, compact ContinueCourseCard, real Light/Dark, reader palette).
- Active offline proven with a temporary QA enrollment created through the real course CTA, then removed: Active tab online 1 → offline 1 with no full-screen error → Home active carousel offline 1 → online recovered 1.
- Lesson context duplicates eliminated: **19 REST GET / 0 duplicates**, including 1→2→1 navigation.
- Home covers remain 3×320 WebP, 23,438 B vs 5,033,510 B originals (99.53%); no 960 prefetch.
- Native device checks: **NOT_RUN_DEVICE** (ADB unavailable). Manual checklist: `docs/pre-release/MANUAL_DEVICE_TEST_CHECKLIST.md`.

## C. Web shared backend

- `docs/web-handoff/V14F_SHARED_BACKEND_HANDOFF.md`, `V14F_CONTRACT.json`, `V14F_WEB_DELTA.md`, plus `hosted.types.ts` and the new migration in the handoff package.
- No Web source changed; cross-client matrix is `PENDING_WEB_INTEGRATION`.
- Migration history names verified against live `list_migrations` (24 entries). No simultaneous DDL; mobile remains migration owner until handoff.

## D. GitHub-first release readiness

### Verified configuration (source, not a build)

- `EXPO_PUBLIC_APP_ENV=production` + `EXPO_PUBLIC_DISTRIBUTION_CHANNEL=github` required.
- Package `dev.beun.academy`; scheme `beunacademy`; version `1.0.0`; dev debug suffix makes `dev.beun.academy.dev` / `beunacademy-dev`.
- Play channel fails closed, omits/blocks `REQUEST_INSTALL_PACKAGES`.
- Update preview/fixture is development-only and disabled on Play.
- `npx expo config` production/GitHub output stored in `artifacts/pre-release-readiness/production-config.json`.

### Release contract

- Manifest generator: `scripts/release/generate-update-manifest.mjs`; now requires `apksigner` and emits `signingCertSha256`.
- Manifest: versionName/versionCode/package/channel/apkFileName/SHA-256/signer fingerprint/size/minSdk/ABI/publishedAt/releaseNotes.
- Workflow is manual; default creates a **draft**; stable/latest requires `publish=true` after approval.
- App installer still verifies package/version/minSdk/ABI and that the downloaded APK has the same signer as the installed app; SHA-256 alone is not treated as signer trust.

### Repository/asset scan

- `.env` not tracked (`.env.example` only); no service-role/keystore/token/QA password in tracked source or artifacts; no APK/build cache in the release package.
- QA accounts are not bundled as default admins. Public-release admin access/MFA must be managed by the owner.

### Required external approvals (release blockers)

1. Owner approval of signing strategy, package/versionCode and app owner; permanent keystore created/held outside repo.
2. Institutional name/logo/student-data authorization and approved privacy/terms/data-retention text.
3. Supabase SMTP production for verification, recovery and email change; real-email tests before public signup.
4. Public account-deletion request URL and identity verification.
5. Supabase backup/restore, plan limits, monitoring/incident plan.
6. Web download page bound to the immutable release tag + manifest (PENDING_WEB_INTEGRATION).
7. Real signed RC install/upgrade/update and device QA (E/F gates).

## Stop gate

A–D applicable development is complete. Next step requires explicit user approval for E (signing/build/RC). No release or public signup should be enabled before the D2 items and real-device tests are signed off.
