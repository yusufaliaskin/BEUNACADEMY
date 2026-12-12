-- Restore invoker-view access and scope learning-path policies after the original
-- 0049 and 0052. Apply together with 0052 in a reviewed atomic rollout.
BEGIN;

GRANT USAGE ON SCHEMA app_private TO anon, authenticated;
ALTER POLICY p_paths_read ON public.learning_paths TO authenticated;
ALTER POLICY p_path_courses_read ON public.learning_path_courses TO authenticated;

COMMIT;
