-- V12.1.1: remove all pre-grading answer material from quiz detail.
-- - fill/image options are never returned (fill options hold accepted answers)
-- - matching prompts and target labels are independently shuffled
-- - ordering/match prompts use neutral positions
-- - payloads are rebuilt from safe keys only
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

  SELECT z.id, z.lesson_id, z.course_id, z.title, z.description, z.quiz_version,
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
      'payload', CASE
        WHEN q.type = 'matching' THEN jsonb_build_object(
          'matchOptions', coalesce((
            SELECT jsonb_agg(value ORDER BY md5(q.id || ':' || (value #>> '{}')))
            FROM jsonb_array_elements(coalesce(q.payload_json->'matchOptions', '[]'::jsonb))
          ), '[]'::jsonb)
        )
        WHEN q.type = 'image' THEN jsonb_build_object(
          'imageUrl', q.payload_json->'imageUrl',
          'imageAlt', q.payload_json->'imageAlt',
          'aspectRatio', q.payload_json->'aspectRatio',
          'selectionMode', q.payload_json->'selectionMode',
          'regions', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
              'regionId', r->'regionId', 'label', r->'label', 'shape', r->'shape',
              'xNorm', r->'xNorm', 'yNorm', r->'yNorm',
              'widthNorm', r->'widthNorm', 'heightNorm', r->'heightNorm'
            ) ORDER BY ord)
            FROM jsonb_array_elements(coalesce(q.payload_json->'regions', '[]'::jsonb))
              WITH ORDINALITY AS t(r, ord)
          ), '[]'::jsonb)
        )
        WHEN q.type = 'multiple' THEN jsonb_build_object(
          'minSelections', q.payload_json->'minSelections',
          'maxSelections', q.payload_json->'maxSelections'
        )
        WHEN q.type = 'fill' THEN jsonb_build_object(
          'placeholder', q.payload_json->'placeholder',
          'maxLength', q.payload_json->'maxLength',
          'caseSensitive', q.payload_json->'caseSensitive',
          'normalizationPolicyVersion', q.payload_json->'normalizationPolicyVersion'
        )
        ELSE '{}'::jsonb
      END,
      'points', q.points,
      'position', q.position,
      'options', CASE
        WHEN q.type IN ('fill', 'image') THEN '[]'::jsonb
        ELSE (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
              'id', o.id,
              'label', o.label,
              'position', CASE WHEN q.type IN ('ordering', 'matching') THEN 0 ELSE o.position END
            ) ORDER BY CASE
              WHEN q.type IN ('ordering', 'matching') THEN md5(q.id || ':' || o.id)
              ELSE lpad(o.position::text, 10, '0')
            END), '[]'::jsonb)
          FROM public.answer_options o
          WHERE o.question_id = q.id
        )
      END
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
