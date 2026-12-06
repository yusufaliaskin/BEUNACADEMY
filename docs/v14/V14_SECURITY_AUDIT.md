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

## Residual risks

- Independent adversarial verification was not performed (single-agent constraint).
- Backend rate limiting relies on Supabase platform quotas; per-user abuse protection for likes/support is application-level only.
- Native binary hardening (MASVS-RESILIENCE) is not verified without a built device binary; no claim is made.
