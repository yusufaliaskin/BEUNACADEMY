-- V12.1.1: make quiz detail independent of the quizzes.published column and
-- stop returning ordering options in their correct sequence.
begin;

create or replace function public.api_quiz_detail(p_quiz text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT
    z.id, z.lesson_id, z.course_id, z.title, z.description, z.quiz_version,
    z.question_count, z.time_limit_seconds, z.pass_percent, z.xp_reward, z.position,
    c.published AS course_published
  INTO v_quiz
  FROM public.quizzes z
  JOIN public.courses c ON c.id = z.course_id
  WHERE z.id = p_quiz;

  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.course_published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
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
            'id', o.id,
            'label', o.label,
            'position', CASE WHEN q.type = 'ordering' THEN 0 ELSE o.position END
          ) ORDER BY CASE WHEN q.type = 'ordering' THEN md5(q.id || ':' || o.id) ELSE lpad(o.position::text, 10, '0') END), '[]'::jsonb)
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

revoke all on function public.api_quiz_detail(text) from public, anon;
grant execute on function public.api_quiz_detail(text) to authenticated;

commit;
