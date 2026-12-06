# Supabase Advisor Remediation — Snapshot and Rollback

Applied by the single migration owner via Supabase MCP on 2026-12-06. Hosted project `uyallpcykygkdcezpgym`.

## Schema snapshot summary (post-remediation)

- New: `app_private.course_like_totals` (RLS on, public read policy, owner-only writes), trigger `trg_sync_course_like_total` on `course_likes`.
- Replaced: `public.course_like_counts` — `security_invoker=true`, published-only join to internal totals; column type `like_count bigint`.
- Replaced: `public.v_course_catalog` — invoker rights, uses `app_private.course_enrollment_count`.
- Policies: 40 auth.uid policies use scalar subqueries; admin ALL policies split; anon/authenticated SELECT policies split; support read/update/delete combined; anon EXECUTE revoked on `is_admin` and public entry count.
- Indexes added: `idx_announcements_audience_user`, `idx_lesson_bookmarks_course`, `idx_lesson_bookmarks_lesson`, `idx_lesson_highlights_lesson`, `idx_study_sessions_lesson`, `idx_user_legal_acceptances_document`.
- Function: `app_private.enforce_write_rate_limit` now samples global prune with `txid_current()` per transaction.
- Data: no user rows deleted/reset; existing likes backfilled into totals.

## Rollback outline (emergency only; not applied)

1. `drop trigger trg_sync_course_like_total on public.course_likes; drop function app_private.sync_course_like_total(); drop table app_private.course_like_totals;`
2. Recreate `course_like_counts` as the pre-remediation owner-rights aggregate (published-only join to `course_likes`/`courses`, `count(*)`), restore grants. This reopens Advisor 0010; only do it to recover from a runtime regression.
3. Restore `v_course_catalog` to use `public.course_enrollment_count` if the app_private route fails.
4. Restore policy roles/references from `pg_policies` backup or the previous migration files; `auth.uid()` scalar wrapping is behavior-preserving and does not need reverting for correctness.
5. Drop the six added indexes only if write cost is proven worse; they are cheap at current scale.
6. Restore the previous `enforce_write_rate_limit` definition from `supabase/migrations/v14f_rate_limit_atomicity.sql` if prune sampling causes issues; atomic lock/idempotent triggers must remain.

No hosted snapshot file contains secrets. A full logical backup should be taken by the owner before any E/F production release; this document is a targeted rollback map, not a data backup.
