# V14 Security Audit

Date: 2026-12-06 · Hosted project: `uyallpcykygkdcezpgym`

## Method

- Read the official Cloudflare `security-audit-skill` repository (MIT) and the Cloudflare skills index.
- Applied its phases sequentially: reconnaissance → coverage-led hunting → candidate validation → structured findings → reporting.
- **Single-Agent constraint:** the skill normally uses isolated hunters plus an independent adversarial verifier and an OS sandbox. Those were not used, so no independent-agent verification is claimed. Findings below are source- and controlled-query-verified by one agent.
- No third-party scripts were downloaded or executed. The skill was not installed into the user's skill directory.

## Trust boundaries

Android client · Expo Web · Supabase Auth · PostgREST/RPC · PostgreSQL RLS · Storage · Admin Studio · GitHub Releases · local RAM cache · deep links · provider callbacks.

## Findings

| # | Status | Severity | Finding | Evidence / fix |
|---|--------|----------|---------|----------------|
| 1 | CONFIRMED → FIXED | P1 | `public.v_course_catalog` ran with owner rights (`reloptions=(none)`), bypassing `courses` RLS. A future unpublished/draft course would have been readable by `anon` through PostgREST, including title, description, instructor and counts. The view definition had no `published` predicate. | Migration `supabase/migrations/v14_secure_catalog_views.sql`: `security_invoker = true`; like totals now read the published-only aggregate `course_like_counts`. Verified in a transaction: with cybersec set `published=false`, `set role anon` returned 2 published rows and hid the draft; rollback restored data. |
| 2 | FIXED | P2 | Views granted `TRIGGER`/`TRUNCATE` to `anon`/`authenticated`; only `SELECT` is needed. | Same migration revokes all and re-grants `SELECT` only. Verified `information_schema.role_table_grants` now returns only `SELECT` for both views. |
| 3 | VERIFIED | — | RLS enabled on every public table (54 tables). `profiles`, `course_likes`, `course_progress`, `learning_notes`, `lesson_highlights`, `support_requests`, `privacy_requests`, `notifications` scope rows to `auth.uid()`. | `pg_class.relrowsecurity` + `pg_policies` review. |
| 4 | VERIFIED | — | All `SECURITY DEFINER` functions set an explicit `search_path`; no function relies on caller search path. | `pg_proc.proconfig` review. |
| 5 | VERIFIED | — | Admin RPCs (`api_publish_course`, `api_restore_course`, `api_save_quiz_questions`, `api_studio_*`, `api_project_progress`) call `is_admin()`; learner mutation RPCs use `auth.uid()` and ownership/enrollment checks. | `pg_get_functiondef` review. |
| 6 | VERIFIED | — | `api_set_course_like` requires authentication, rejects unpublished courses (`COURSE_NOT_FOUND`), writes only the caller's row and returns the public total. | Function source review + V13F negative E2E. |
| 7 | VERIFIED | — | Quiz/final submit require an attempt owned by `auth.uid()`; grading happens server-side; options/grading keys are not returned before submission. | Function source review + existing assessment security tests. |
| 8 | VERIFIED | — | Storage buckets are public-read, 2 MB limit, MIME allowlist `image/png|jpeg|webp`; avatar writes require `(storage.foldername(name))[1] = auth.uid()`; only admins write course/lesson media. | `storage.buckets` + `storage.objects` policy review. |
| 9 | FIXED | P2 | `cross-spawn` critical advisory (Windows command injection) in the dependency graph. | `npm audit fix` (non-breaking) → `cross-spawn@7.1.2`; audit now reports 0 critical/high. |
| 10 | NEEDS_VALIDATION | — | 20 moderate advisories remain in Expo CLI / Jest tooling (`minimatch`, `glob`, `@expo/fingerprint`). `npm audit fix --force` would downgrade Expo to 52 and break SDK 58. | Kept at current SDK. These are build/test tooling paths, not shipped app code. Re-check when Expo publishes a patched CLI. |
| 11 | BLOCKED_EXTERNAL | — | Cloudflare WAF/rate-limiting/Turnstile cannot protect the direct `*.supabase.co` origin without a proxy, and no Cloudflare account/credentials were provided. | Documented; no DNS/WAF change made. RLS/RPC authorization remains the enforcement layer. |
| 12 | VERIFIED | — | No `.env` file is tracked (`.env.example` only, placeholders). No service-role key, private key or production secret in tracked source. | `git ls-files` + secret-pattern grep; filenames only reviewed. |

## V14F follow-up

### Catalog view role regression (controlled SQL, rolled back)

Inside one transaction `course-beun-cybersec-101` was unpublished and the view queried as three roles. Rollback restored it.

| Role | Visible | Draft | Modules | Lessons | Minutes | Enrollments | Likes | Categories | Search | Page 1 → Page 2 |
|------|---------|-------|---------|---------|---------|-------------|-------|------------|--------|-----------------|
| anon | 2 | 0 | 10 | 30 | 293 | 4 | 1 | 2 | 1 | linux,network → null |
| student | 2 | 0 | 10 | 30 | 293 | 4 | 1 | 2 | 1 | linux,network → null |
| admin | 3 | 1 | 15 | 45 | 442 | 5 | 1 | 3 | 1 | linux,network → cybersec |

Most-liked order: `network (1), linux (0), cybersec (0)`; admin sees the draft last. Pagination is stable. No private table grant was widened.

### Server-side rate limits (`v14_rate_limits.sql`)

Reuses `app_private.enforce_write_rate_limit`; trigger-enforced in the DB transaction, admins bypass, ledger pruned after 7 days.

| Action | Limit |
|--------|-------|
| Course likes | 60/min |
| Support request | 5/hour |
| Content report | 10/hour |
| Enrollment | 30/min |
| Quiz/final start | 10/min |
| Assessment submit | 20/min |
| Avatar upload | 10/hour |

Controlled test (rolled back): 6 support inserts as QA student → **5 inserted, 6th `RATE_LIMITED`**; 6 as admin → **6 inserted**.

### Avatar privacy

`avatars` bucket remains public-read for product compatibility (profile photos are displayed in lists to other users). Object paths are `<auth.uid()>/avatar-<timestamp>.<ext>`; Storage policies restrict writes to the owner folder; bucket limit 2 MB; MIME allowlist; the client now sniffs magic bytes and rejects non-JPEG/PNG/WebP content instead of trusting picker metadata. If the institution requires private avatars, migrate to a private bucket plus short-lived signed URLs or an authenticated proxy; that is a product decision and was not changed here.

### Dependency advisory detail

- `cross-spawn` fixed to **7.1.2**. Advisories: GHSA-3xgq-45jj-v275 / CVE-2024-21538 (<7.0.5), GHSA-ghv9-86vm-4v8m / CVE-2026-137199 (<7.1.0), GHSA-w3gc-668g-rf8f / CVE-2026-137197 (<7.1.1). Path: eslint / @expo/cli transitive build tooling.
- Current audit: 0 critical, 0 high; 20 moderate in production tree are Expo CLI/Jest tooling (`@expo/fingerprint`, `minimatch`, `glob`); full audit 22 moderate. `npm audit fix --force` would downgrade Expo to 52 and was not run.

### Evidence classification

- **Source-reviewed:** RLS/policies, SECURITY DEFINER search paths, grants, Storage policies, Android manifest/config, client validation, logging.
- **Controlled-query-tested:** view role matrix, draft isolation, pagination/sorting, rate-limit triggers.
- **Real E2E (Expo Web):** login, session restore, logout, account switch, saved/system theme, invalid recovery callback, admin real light/dark, reader dark consistency.
- **NOT_RUN:** native keyboard, real device backup/restore, merged release manifest, native FPS/GPU/MASVS.
- **BLOCKED_EXTERNAL:** SMTP/recovery email, Google/Apple provider credentials, Cloudflare WAF/Turnstile, public deletion URL/legal approval.

## Residual risks

- Independent adversarial verification was not performed (single-agent constraint).
- Rate limits are database-level; volumetric DDoS protection still depends on Supabase/Cloudflare infrastructure.
- Public avatar URLs remain accessible to anyone who knows them; documented institutional decision required for private mode.
- Native binary hardening (MASVS-RESILIENCE) is not verified without a built device binary; no claim is made.
