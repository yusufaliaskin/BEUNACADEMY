-- 0062_least_privilege_direct_dml.sql — V19.1 W1 additive least-privilege hardening (A03).
-- Scope: docs/qoder-v19-discovery/14_W1_PRIVILEGE_DEPENDENCY_MAP.md §5, confirmed against
-- a read-only hosted catalog probe 2026-12-14 and a repo-wide caller grep (src/**).
--
-- WHY (hosted-observed, project ref masked <ref>):
--   * answer_options: zero anon/authenticated ACL rows hosted + no mobile caller -> the repository
--     chain (0004-era GRANT, never replayed/applied) is the only divergence; revoke closes it.
--   * contact_messages: ABSENT from the hosted catalog entirely (0001-era table never applied) and
--     absent from the 0012+ replay chain -> guarded with to_regclass so application cannot fail on
--     environments that lack it; where it exists (full-history clones), legacy anon/authenticated
--     DML has no caller and is closed.
--   * final_answers / practice_answers / practice_attempts: authenticated holds direct DML hosted
--     (0015 grant) with ZERO mobile callers (writes go through SECURITY DEFINER api_* RPCs, which
--     run as owner and are unaffected) -> full DML revoke.
--   * final_attempts / mini_project_progress / notifications: same direct DML hosted, but the
--     client READS them directly (supabaseAssessmentExtrasRepository.ts:414/518/533,
--     supabaseStudentExtras.ts:308/380, supabaseNotificationRepository.ts:128/196,
--     supabaseStudioRepository.ts:1017/1021) -> SELECT kept, INSERT/UPDATE/DELETE revoked.
--
-- DO NOT REVOKE (deferred, precondition = per-domain SECURITY DEFINER RPC layer, pattern:
--   api_publish_course_revision): courses, course_modules, lessons, categories, mini_projects,
--   learning_paths, learning_path_courses, course_finals, final_questions, announcements,
--   lesson_blocks, quizzes, content_reports (admin status), and FINAL_ANSWER_OPTIONS specifically
--   (studio inserts options directly at supabaseStudioRepository.ts:443 until RPC-backed; it is
--   NOT the same table as answer_options and 0051 must not be widened to revoke authenticated).
--
-- DEFAULT-PRIVILEGES DECISION (option (a), per A02 §5 + hosted probe):
--   hosted pg_default_acl for public splits by creator role: tables created by postgres (migration
--   route) default to anon/authenticated WITHOUT any DML privilege (only non-DML table rights);
--   tables created by supabase_admin (dashboard/provisioning route) still default to FULL DML.
--   A narrow platform default-privilege tightening cannot be proven safe for every consumer of
--   future tables (sibling web repo baseline, dashboard-created tables, invite edge function paths),
--   so this repo changes NO defaults: revokes are per-table, and the standing rule is enforced by
--   scripts/db/test-migration-security-audit.cjs ("authenticated writes stay within the
--   caller-backed allowlist") — any future table granting authenticated DML outside that list
--   fails the audit until it is either caller-backed or revoked here.
--
-- ROLLBACK (only if a hidden direct-DML consumer is discovered; re-run is unnecessary for data):
--   GRANT SELECT, INSERT, UPDATE, DELETE ON public.answer_options, public.final_answers,
--     public.practice_answers, public.practice_attempts TO authenticated;
--   GRANT INSERT, UPDATE, DELETE ON public.final_attempts, public.mini_project_progress,
--     public.notifications TO authenticated;
--   (contact_messages: restore per 0004:308-309 if it is ever introduced.)
-- No data is touched; no rows, identities, or history are modified or removed.
BEGIN;

-- 1. Caller-less quiz answer key table: close all direct DML for authenticated.
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.answer_options FROM authenticated;

-- 2. Caller-less final/practice answer storage: server-owned via SECURITY DEFINER RPCs only.
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.final_answers FROM authenticated;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.practice_answers FROM authenticated;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.practice_attempts FROM authenticated;

-- 3. Legacy contact table (hosted-absent; full-history environments only). Guarded so the
--    batch never aborts where the table was never created.
DO $$
BEGIN
  IF to_regclass('public.contact_messages') IS NOT NULL THEN
    EXECUTE 'REVOKE SELECT, INSERT, UPDATE, DELETE ON public.contact_messages FROM authenticated, anon';
  END IF;
END
$$;

-- 4. SELECT-only conversion: client reads survive, direct writes are refused.
REVOKE INSERT, UPDATE, DELETE ON public.final_attempts FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.mini_project_progress FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated;

COMMIT;
