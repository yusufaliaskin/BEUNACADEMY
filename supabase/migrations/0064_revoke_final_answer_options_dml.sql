-- 0064_revoke_final_answer_options_dml.sql — Revoke direct write DML on final_answer_options (A03).
-- Precondition satisfied by API2-RPC-1: supabaseStudioRepository.saveFinal now routes through
-- api_save_course_final_v2 (SECURITY DEFINER).
-- SELECT is intentionally preserved for authenticated because getFinalEditor
-- (src/features/studio/data/supabaseStudioRepository.ts:437) reads final_answer_options directly
-- under admin/course-owner RLS (students are blocked by RLS).
--
-- ROLLBACK (only if a direct Studio writer is temporarily restored):
--   GRANT INSERT, UPDATE, DELETE ON public.final_answer_options TO authenticated;

BEGIN;

REVOKE ALL ON public.final_answer_options FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.final_answer_options FROM authenticated;

COMMIT;
