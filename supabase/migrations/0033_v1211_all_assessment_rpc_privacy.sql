-- V12.1.1: shared safe question serialization for every pre-grading RPC.
-- Helpers are internal (no client EXECUTE) and never emit answer keys.
begin;

create or replace function public.api_public_question_payload(p_type text, p_payload jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when p_type = 'matching' then jsonb_build_object(
      'matchOptions', coalesce((
        select jsonb_agg(value order by md5(value #>> '{}'))
        from jsonb_array_elements(coalesce(p_payload->'matchOptions', '[]'::jsonb))
      ), '[]'::jsonb)
    )
    when p_type = 'image' then jsonb_build_object(
      'imageUrl', p_payload->'imageUrl',
      'imageAlt', p_payload->'imageAlt',
      'aspectRatio', p_payload->'aspectRatio',
      'selectionMode', p_payload->'selectionMode',
      'regions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'regionId', r->'regionId', 'label', r->'label', 'shape', r->'shape',
          'xNorm', r->'xNorm', 'yNorm', r->'yNorm',
          'widthNorm', r->'widthNorm', 'heightNorm', r->'heightNorm'
        ) order by ord)
        from jsonb_array_elements(coalesce(p_payload->'regions', '[]'::jsonb))
          with ordinality as t(r, ord)
      ), '[]'::jsonb)
    )
    when p_type = 'multiple' then jsonb_build_object(
      'minSelections', p_payload->'minSelections',
      'maxSelections', p_payload->'maxSelections'
    )
    when p_type = 'fill' then jsonb_build_object(
      'placeholder', p_payload->'placeholder',
      'maxLength', p_payload->'maxLength',
      'caseSensitive', p_payload->'caseSensitive',
      'normalizationPolicyVersion', p_payload->'normalizationPolicyVersion'
    )
    else '{}'::jsonb
  end;
$$;

create or replace function public.api_public_quiz_options(p_question_id text, p_type text)
returns jsonb
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when p_type in ('fill', 'image') then '[]'::jsonb
    else (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', o.id,
          'label', o.label,
          'position', case when p_type in ('ordering', 'matching') then 0 else o.position end
        ) order by case
          when p_type in ('ordering', 'matching') then md5(p_question_id || ':' || o.id)
          else lpad(o.position::text, 10, '0')
        end), '[]'::jsonb)
      from public.answer_options o
      where o.question_id = p_question_id
    )
  end;
$$;

create or replace function public.api_public_final_options(p_question_id text, p_type text)
returns jsonb
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when p_type in ('fill', 'image') then '[]'::jsonb
    else (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', o.id,
          'label', o.label,
          'position', case when p_type in ('ordering', 'matching') then 0 else o.position end
        ) order by case
          when p_type in ('ordering', 'matching') then md5(p_question_id || ':' || o.id)
          else lpad(o.position::text, 10, '0')
        end), '[]'::jsonb)
      from public.final_answer_options o
      where o.question_id = p_question_id
    )
  end;
$$;

revoke all on function public.api_public_question_payload(text, jsonb) from public, anon, authenticated;
revoke all on function public.api_public_quiz_options(text, text) from public, anon, authenticated;
revoke all on function public.api_public_final_options(text, text) from public, anon, authenticated;

create or replace function public.api_quiz_attempt_json(p_attempt uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_questions jsonb;
  v_answers jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt;
  IF v_attempt.id IS NULL OR (v_attempt.profile_id IS DISTINCT FROM v_uid AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'ATTEMPT_NOT_FOUND';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', z.id, 'type', z.type, 'prompt', z.prompt, 'points', z.points, 'position', z.position,
      'payload', public.api_public_question_payload(z.type, coalesce(z.payload_json, '{}'::jsonb)),
      'options', public.api_public_quiz_options(z.id, z.type)
    ) ORDER BY z.position), '[]'::jsonb) INTO v_questions
  FROM public.questions z WHERE z.quiz_id = v_attempt.quiz_id;
  SELECT coalesce(jsonb_object_agg(question_id, response_json), '{}'::jsonb) INTO v_answers
  FROM public.quiz_answers WHERE attempt_id = p_attempt;
  RETURN jsonb_build_object(
    'id', v_attempt.id, 'quizId', v_attempt.quiz_id, 'status', v_attempt.status,
    'startedAt', v_attempt.started_at, 'questions', v_questions, 'answers', v_answers
  );
END;
$$;

create or replace function public.api_practice_start(p_quiz text, p_source_attempt uuid, p_client_attempt text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
DECLARE
  v_uid uuid := auth.uid();
  v_source record;
  v_attempt record;
  v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_source FROM public.quiz_attempts
    WHERE id = p_source_attempt AND profile_id = v_uid AND status = 'completed';
  IF v_source.id IS NULL THEN RAISE EXCEPTION 'SOURCE_ATTEMPT_NOT_FOUND'; END IF;
  IF v_source.quiz_id <> p_quiz THEN RAISE EXCEPTION 'QUIZ_MISMATCH'; END IF;

  SELECT * INTO v_attempt FROM public.practice_attempts
    WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt;
  IF v_attempt.id IS NULL THEN
    INSERT INTO public.practice_attempts (profile_id, quiz_id, source_attempt_id, client_attempt_id)
    VALUES (v_uid, p_quiz, p_source_attempt, p_client_attempt)
    RETURNING * INTO v_attempt;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'type', q.type, 'prompt', q.prompt, 'points', q.points, 'position', q.position,
      'payload', public.api_public_question_payload(q.type, coalesce(q.payload_json, '{}'::jsonb)),
      'options', public.api_public_quiz_options(q.id, q.type)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = p_quiz AND EXISTS (
    SELECT 1 FROM public.quiz_answers a
    WHERE a.attempt_id = p_source_attempt AND a.question_id = q.id AND a.is_correct = false
  );

  RETURN jsonb_build_object('attemptId', v_attempt.id, 'quizId', p_quiz, 'questions', v_questions);
END;
$$;

create or replace function public.api_final_detail(p_course text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
DECLARE v_uid uuid := auth.uid(); v_final record; v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'finalId', q.final_id, 'type', q.type, 'prompt', q.prompt,
      'payload', public.api_public_question_payload(q.type, coalesce(q.payload_json, '{}'::jsonb)),
      'points', q.points, 'position', q.position,
      'options', public.api_public_final_options(q.id, q.type)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.final_questions q WHERE q.final_id = v_final.id;

  RETURN jsonb_build_object(
    'id', v_final.id, 'courseId', v_final.course_id, 'title', v_final.title,
    'description', v_final.description, 'version', v_final.version,
    'passPercent', v_final.pass_percent, 'timeLimitSeconds', v_final.time_limit_seconds,
    'questionCount', coalesce(jsonb_array_length(v_questions), 0), 'questions', v_questions
  );
END;
$$;

create or replace function public.api_final_start(p_course text, p_client_attempt text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
DECLARE v_uid uuid := auth.uid(); v_final record; v_attempt record; v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  IF p_client_attempt IS NULL OR length(trim(p_client_attempt)) = 0 THEN RAISE EXCEPTION 'CLIENT_ATTEMPT_REQUIRED'; END IF;

  SELECT * INTO v_attempt FROM public.final_attempts
    WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt;
  IF v_attempt.id IS NULL THEN
    INSERT INTO public.final_attempts (profile_id, course_id, final_id, final_version, client_attempt_id)
    VALUES (v_uid, p_course, v_final.id, v_final.version, p_client_attempt)
    RETURNING * INTO v_attempt;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'type', q.type, 'prompt', q.prompt, 'points', q.points, 'position', q.position,
      'payload', public.api_public_question_payload(q.type, coalesce(q.payload_json, '{}'::jsonb)),
      'options', public.api_public_final_options(q.id, q.type)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.final_questions q WHERE q.final_id = v_final.id;

  RETURN jsonb_build_object('attemptId', v_attempt.id, 'finalId', v_final.id, 'status', v_attempt.status,
    'startedAt', v_attempt.started_at, 'questions', v_questions);
END;
$$;

revoke all on function public.api_quiz_attempt_json(uuid) from public, anon;
revoke all on function public.api_practice_start(text, uuid, text) from public, anon;
revoke all on function public.api_final_detail(text) from public, anon;
revoke all on function public.api_final_start(text, text) from public, anon;
grant execute on function public.api_quiz_attempt_json(uuid) to authenticated;
grant execute on function public.api_practice_start(text, uuid, text) to authenticated;
grant execute on function public.api_final_detail(text) to authenticated;
grant execute on function public.api_final_start(text, text) to authenticated;

commit;
