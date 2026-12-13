-- 0052_fix_quiz_bridge_search_path.sql
-- Fix pg_temp search_path hijacking vector in the two quiz bridge RPCs from 0014.
-- SET search_path = public, pg_temp allows a transient schema to shadow public objects
-- inside SECURITY DEFINER functions. Replace with pg_catalog, public which is safe.
-- Also revoke app_private schema USAGE that was over-granted in v14f_advisor_like_totals.

-- ---------------------------------------------------------------------------
-- 1) api_quiz_detail — search_path hardened
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_detail(p_quiz text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT z.*, c.published INTO v_quiz
  FROM public.quizzes z
  JOIN public.courses c ON c.id = z.course_id
  WHERE z.id = p_quiz;

  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
  IF NOT public.is_admin() AND NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_quiz.course_id
  ) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'quizId', q.quiz_id,
      'type', q.type,
      'prompt', q.prompt,
      'payload', coalesce(q.payload_json, '{}'::jsonb),
      'points', q.points,
      'position', q.position,
      'options', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', o.id, 'label', o.label, 'position', o.position
          ) ORDER BY o.position), '[]'::jsonb)
        FROM public.answer_options o
        WHERE o.question_id = q.id
      )
    ) ORDER BY q.position), '[]'::jsonb)
    INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = p_quiz;

  RETURN jsonb_build_object(
    'id', v_quiz.id,
    'lessonId', v_quiz.lesson_id,
    'courseId', v_quiz.course_id,
    'title', v_quiz.title,
    'description', coalesce(v_quiz.description, ''),
    'quizVersion', v_quiz.quiz_version,
    'questionCount', coalesce(jsonb_array_length(v_questions), 0),
    'timeLimitSeconds', v_quiz.time_limit_seconds,
    'passPercent', v_quiz.pass_percent,
    'xpReward', coalesce(v_quiz.xp_reward, 0),
    'position', coalesce(v_quiz.position, 0),
    'questions', v_questions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_quiz_detail(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_quiz_detail(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) api_quiz_receipt_by_client — search_path hardened
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_receipt_by_client(p_client_attempt text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_client_attempt IS NULL OR length(trim(p_client_attempt)) = 0 THEN
    RAISE EXCEPTION 'CLIENT_ATTEMPT_REQUIRED';
  END IF;

  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt
  ORDER BY started_at DESC
  LIMIT 1;

  IF v_attempt.id IS NULL OR v_attempt.status <> 'completed' THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id,
    'clientAttemptId', v_attempt.client_attempt_id,
    'quizId', v_attempt.quiz_id,
    'quizVersion', v_attempt.quiz_version,
    'result', public.api_quiz_result(v_attempt.id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_quiz_receipt_by_client(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_quiz_receipt_by_client(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3) app_private schema USAGE is intentionally retained
-- ---------------------------------------------------------------------------
-- An earlier draft revoked USAGE on app_private from anon/authenticated. That
-- breaks the two security_invoker views from v14/v14f: public.v_course_catalog
-- calls app_private.course_enrollment_count and public.course_like_counts
-- selects app_private.course_like_totals. Invoker-rights views check schema
-- USAGE and function EXECUTE as the calling role.
-- Keep USAGE; v14f already revoked EXECUTE on the trigger/maintenance routines
-- (enforce_write_rate_limit, sync_course_like_total) from PUBLIC, and
-- app_private.course_enrollment_count is explicitly granted to anon and
-- authenticated. app_private is not a PostgREST-exposed schema, and the two
-- client-visible relations are read-only aggregates under RLS.
