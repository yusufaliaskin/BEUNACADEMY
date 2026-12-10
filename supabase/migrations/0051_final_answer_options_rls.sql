-- 0051: Enable RLS on final_answer_options.
--
-- Migration 0015 creates final_answer_options and attaches admin/owner policies
-- (p_final_answer_options_admin_all, p_final_answer_options_owner_write) and a
-- GRANT to authenticated, but it never runs ENABLE ROW LEVEL SECURITY on the
-- table (0015 lines 99-102 enable RLS only on course_finals, final_questions,
-- final_attempts and final_answers). PostgreSQL ignores policies on a table
-- whose RLS is disabled, so any authenticated role holding the grant could read
-- and write final answer options directly — exposing is_correct keys and
-- allowing tampering outside the SECURITY DEFINER RPCs.
--
-- Studio editors keep working: the 0035 owner_write policy grants
-- is_content_manager + can_edit_final_question, and admins are covered by the
-- 0015 admin policy. Learners already read sanitized final content through the
-- api_final_* SECURITY DEFINER RPCs (0019), which bypass table RLS.
--
-- Idempotent and additive: safe to replay on hosted where the table exists.

ALTER TABLE public.final_answer_options ENABLE ROW LEVEL SECURITY;

-- Defence in depth: the table is served to editors via RLS-scoped policies and
-- to learners via SECURITY DEFINER RPCs only. Anon must never touch it.
REVOKE ALL ON TABLE public.final_answer_options FROM PUBLIC, anon;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'final_answer_options'
      AND policyname = 'p_final_answer_options_admin_all'
  ) THEN
    CREATE POLICY p_final_answer_options_admin_all ON public.final_answer_options
      FOR ALL TO authenticated
      USING (public.is_admin()) WITH CHECK (public.is_admin());
  END IF;
END $$;
