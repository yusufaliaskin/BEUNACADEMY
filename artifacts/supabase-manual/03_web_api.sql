-- BEÜN Academy Web — production API layer (2026-12-01)
-- Security-definer RPCs used by the Supabase provider. Hosted verification is BLOCKED
-- until a Supabase project is connected; the functions are exercised by local PGlite tests.

-- The catalog view must honour the caller's RLS (otherwise drafts leak to anon).
CREATE OR REPLACE VIEW public.v_course_catalog AS
SELECT c.id, c.slug, c.category_id, cat.slug AS category_slug, cat.name AS category_name,
       cat.accent AS category_accent, c.title, c.subtitle, c.description, c.cover_key,
       c.difficulty, c.language, c.estimated_minutes, c.skills_json, c.outcomes_json,
       c.instructor_name, c.published, c.content_version, c.published_at, c.created_at, c.updated_at,
       (SELECT count(*)::int FROM public.course_modules m WHERE m.course_id = c.id) AS module_count,
       (SELECT count(*)::int FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
         WHERE m.course_id = c.id) AS lesson_count,
       (SELECT coalesce(sum(l.estimated_minutes), 0)::int FROM public.lessons l
         JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = c.id) AS total_minutes,
       c.search_vector,
       (SELECT count(*)::int FROM public.enrollments e WHERE e.course_id = c.id) AS enrollments_count,
       c.prerequisites_json,
       c.target_audience,
       c.instructor_title
FROM public.courses c
LEFT JOIN public.categories cat ON cat.id = c.category_id;

ALTER VIEW public.v_course_catalog SET (security_invoker = true);
GRANT SELECT ON public.v_course_catalog TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Quiz scoring helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_empty_answer(p jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p IS NULL OR p = 'null'::jsonb OR p = '{}'::jsonb OR p = '[]'::jsonb OR p = '""'::jsonb;
$$;

CREATE OR REPLACE FUNCTION public.api_score_question(p_type text, p_points int, p_response jsonb, p_options jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_correct jsonb;
  v_correct_ids text[];
  v_given text[];
  v_ok boolean := false;
  v_answer jsonb;
  v_response jsonb := coalesce(p_response, '{}'::jsonb);
  v_text text;
BEGIN
  SELECT coalesce(jsonb_agg(o), '[]'::jsonb) INTO v_correct
  FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
  WHERE coalesce((o->>'is_correct')::boolean, false);

  IF p_type IN ('single', 'boolean', 'image') THEN
    v_correct_ids := ARRAY(SELECT o->>'id' FROM jsonb_array_elements(v_correct) o ORDER BY o->>'id');
    v_answer := jsonb_build_object(
      'optionIds', to_jsonb(v_correct_ids),
      'labels', (SELECT coalesce(jsonb_agg(o->>'label'), '[]'::jsonb) FROM jsonb_array_elements(v_correct) o)
    );
    IF v_response ? 'optionId' THEN
      v_ok := (v_response->>'optionId') = ANY(v_correct_ids);
    ELSIF v_response ? 'regionId' THEN
      v_ok := EXISTS (SELECT 1 FROM jsonb_array_elements(v_correct) o WHERE o->>'match_key' = v_response->>'regionId');
    END IF;
  ELSIF p_type = 'multiple' THEN
    v_correct_ids := ARRAY(SELECT o->>'id' FROM jsonb_array_elements(v_correct) o ORDER BY o->>'id');
    v_given := ARRAY(SELECT jsonb_array_elements_text(coalesce(v_response->'optionIds', '[]'::jsonb)) ORDER BY 1);
    v_answer := jsonb_build_object(
      'optionIds', to_jsonb(v_correct_ids),
      'labels', (SELECT coalesce(jsonb_agg(o->>'label'), '[]'::jsonb) FROM jsonb_array_elements(v_correct) o)
    );
    v_ok := array_length(v_given, 1) = array_length(v_correct_ids, 1) AND v_given = v_correct_ids;
  ELSIF p_type = 'fill' THEN
    v_text := coalesce(v_response->>'text', '');
    v_ok := EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_correct) o
      WHERE public.tr_normalize_text(coalesce(o->>'label', '')) = public.tr_normalize_text(v_text)
    );
    v_answer := jsonb_build_object(
      'accepted', (SELECT coalesce(jsonb_agg(o->>'label'), '[]'::jsonb) FROM jsonb_array_elements(v_correct) o)
    );
  ELSIF p_type = 'ordering' THEN
    SELECT ARRAY(
      SELECT o->>'id' FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
      ORDER BY CASE
        WHEN coalesce(o->>'match_key', '') ~ '^-?[0-9]+$' THEN (o->>'match_key')::int
        ELSE (o->>'position')::int
      END
    ) INTO v_correct_ids;
    v_given := ARRAY(SELECT jsonb_array_elements_text(coalesce(v_response->'order', '[]'::jsonb)));
    v_answer := jsonb_build_object(
      'order', to_jsonb(v_correct_ids),
      'labels', (
        SELECT coalesce(jsonb_agg(t.label ORDER BY t.ord), '[]'::jsonb)
        FROM (
          SELECT o->>'label' AS label,
            CASE
              WHEN coalesce(o->>'match_key', '') ~ '^-?[0-9]+$' THEN (o->>'match_key')::int
              ELSE (o->>'position')::int
            END AS ord
          FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
        ) t
      )
    );
    v_ok := array_length(v_given, 1) = array_length(v_correct_ids, 1) AND v_given = v_correct_ids;
  ELSIF p_type = 'matching' THEN
    v_ok := jsonb_array_length(coalesce(p_options, '[]'::jsonb)) > 0 AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
      WHERE public.tr_normalize_text(coalesce(v_response->'matches'->>(o->>'id'), ''))
            IS DISTINCT FROM public.tr_normalize_text(coalesce(o->>'match_key', ''))
    );
    v_answer := jsonb_build_object(
      'pairs', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('optionId', o->>'id', 'label', o->>'label', 'matchKey', o->>'match_key') ORDER BY o->>'position'), '[]'::jsonb)
        FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
      )
    );
  ELSE
    v_ok := false;
    v_answer := '{}'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'correct', v_ok,
    'awarded', CASE WHEN v_ok THEN p_points ELSE 0 END,
    'correctAnswer', v_answer
  );
END; $$;

-- ---------------------------------------------------------------------------
-- Quiz lifecycle (server-authoritative; answer keys never leave this function
-- before a completed attempt review)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_intro(p_quiz text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_last jsonb := NULL;
BEGIN
  SELECT z.id, z.title, z.description, z.course_id, c.title AS course_title, z.lesson_id,
         z.question_count, z.pass_percent, z.time_limit_seconds, c.published
    INTO v_quiz
  FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id
  WHERE z.id = p_quiz;
  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
  IF v_uid IS NOT NULL THEN
    SELECT jsonb_build_object('id', a.id, 'percent', a.percent, 'passed', a.passed, 'completedAt', a.completed_at)
      INTO v_last
    FROM public.quiz_attempts a
    WHERE a.profile_id = v_uid AND a.quiz_id = p_quiz AND a.status = 'completed'
    ORDER BY a.completed_at DESC LIMIT 1;
  END IF;
  RETURN jsonb_build_object(
    'id', v_quiz.id, 'title', v_quiz.title, 'description', v_quiz.description,
    'courseId', v_quiz.course_id, 'courseTitle', v_quiz.course_title, 'lessonId', v_quiz.lesson_id,
    'questionCount', v_quiz.question_count, 'passPercent', v_quiz.pass_percent,
    'timeLimitSeconds', v_quiz.time_limit_seconds, 'lastAttempt', v_last
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_attempt_json(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_attempt record;
  v_questions jsonb;
  v_answers jsonb;
BEGIN
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', z.id, 'type', z.type, 'prompt', z.prompt, 'points', z.points, 'position', z.position,
      'payload', z.payload_json,
      'options', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
        FROM public.answer_options o WHERE o.question_id = z.id
      )
    ) ORDER BY z.position), '[]'::jsonb) INTO v_questions
  FROM public.questions z WHERE z.quiz_id = v_attempt.quiz_id;
  SELECT coalesce(jsonb_object_agg(question_id, response_json), '{}'::jsonb) INTO v_answers
  FROM public.quiz_answers WHERE attempt_id = p_attempt;
  RETURN jsonb_build_object(
    'id', v_attempt.id, 'quizId', v_attempt.quiz_id, 'status', v_attempt.status,
    'startedAt', v_attempt.started_at, 'questions', v_questions, 'answers', v_answers
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_start(p_quiz text, p_client_attempt text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_attempt record;
  v_attempt_id uuid;
  v_questions int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT z.*, c.published INTO v_quiz
  FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id WHERE z.id = p_quiz;
  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
  IF NOT public.is_admin() AND NOT EXISTS (
    SELECT 1 FROM public.enrollments e WHERE e.profile_id = v_uid AND e.course_id = v_quiz.course_id
  ) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  SELECT count(*)::int INTO v_questions FROM public.questions WHERE quiz_id = p_quiz;
  IF v_questions = 0 THEN RAISE EXCEPTION 'QUIZ_EMPTY'; END IF;

  IF p_client_attempt IS NOT NULL THEN
    SELECT * INTO v_attempt FROM public.quiz_attempts
    WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt;
    v_attempt_id := v_attempt.id;
  END IF;
  IF v_attempt_id IS NULL THEN
    SELECT * INTO v_attempt FROM public.quiz_attempts
    WHERE profile_id = v_uid AND quiz_id = p_quiz AND status = 'in_progress'
    ORDER BY started_at DESC LIMIT 1;
    v_attempt_id := v_attempt.id;
  END IF;
  IF v_attempt_id IS NULL THEN
    INSERT INTO public.quiz_attempts (profile_id, quiz_id, lesson_id, quiz_version, client_attempt_id)
    VALUES (v_uid, p_quiz, v_quiz.lesson_id, v_quiz.quiz_version, p_client_attempt)
    RETURNING * INTO v_attempt;
    v_attempt_id := v_attempt.id;
  END IF;
  RETURN public.api_quiz_attempt_json(v_attempt_id);
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_save(p_attempt uuid, p_question text, p_response jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_limit int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status <> 'in_progress' THEN RAISE EXCEPTION 'ATTEMPT_COMPLETED'; END IF;
  SELECT time_limit_seconds INTO v_limit FROM public.quizzes WHERE id = v_attempt.quiz_id;
  IF v_limit IS NOT NULL AND now() > v_attempt.started_at + make_interval(secs => v_limit) THEN
    RAISE EXCEPTION 'TIME_EXPIRED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.questions WHERE id = p_question AND quiz_id = v_attempt.quiz_id) THEN
    RAISE EXCEPTION 'QUESTION_MISMATCH';
  END IF;
  INSERT INTO public.quiz_answers (attempt_id, question_id, response_json)
  VALUES (p_attempt, p_question, coalesce(p_response, '{}'::jsonb))
  ON CONFLICT (attempt_id, question_id) DO UPDATE SET response_json = EXCLUDED.response_json;
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_result(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_quiz record;
  v_question record;
  v_response jsonb;
  v_options jsonb;
  v_out jsonb;
  v_review jsonb := '[]'::jsonb;
  v_correct int := 0;
  v_answered int := 0;
  v_total int := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status <> 'completed' THEN RAISE EXCEPTION 'ATTEMPT_INCOMPLETE'; END IF;
  SELECT z.*, c.title AS course_title INTO v_quiz FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id WHERE z.id = v_attempt.quiz_id;

  FOR v_question IN SELECT * FROM public.questions WHERE quiz_id = v_attempt.quiz_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.answer_options o WHERE o.question_id = v_question.id;
    SELECT response_json INTO v_response FROM public.quiz_answers WHERE attempt_id = p_attempt AND question_id = v_question.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    v_out := public.api_score_question(v_question.type, v_question.points, v_response, v_options);
    v_total := v_total + 1;
    IF NOT public.api_empty_answer(v_response) THEN v_answered := v_answered + 1; END IF;
    IF (v_out->>'correct')::boolean THEN v_correct := v_correct + 1; END IF;
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', v_question.id, 'type', v_question.type, 'prompt', v_question.prompt,
      'points', v_question.points, 'pointsAwarded', (v_out->>'awarded')::int,
      'isCorrect', (v_out->>'correct')::boolean, 'response', v_response,
      'correctAnswer', v_out->'correctAnswer', 'explanation', v_question.explanation,
      'options', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'isCorrect', o.is_correct, 'matchKey', o.match_key) ORDER BY o.position), '[]'::jsonb)
        FROM public.answer_options o WHERE o.question_id = v_question.id
      ),
      'payload', v_question.payload_json
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id, 'quizId', v_attempt.quiz_id, 'title', v_quiz.title,
    'courseId', v_quiz.course_id, 'courseTitle', v_quiz.course_title, 'lessonId', v_quiz.lesson_id,
    'score', v_attempt.score, 'maxScore', v_attempt.max_score, 'percent', v_attempt.percent,
    'passPercent', v_quiz.pass_percent, 'passed', v_attempt.passed,
    'correctCount', v_correct, 'incorrectCount', v_answered - v_correct, 'unansweredCount', v_total - v_answered,
    'completedAt', v_attempt.completed_at, 'review', v_review
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_state(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN
    RETURN jsonb_build_object('status', 'completed', 'result', public.api_quiz_result(p_attempt));
  END IF;
  RETURN jsonb_build_object('status', 'in_progress', 'attempt', public.api_quiz_attempt_json(p_attempt));
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_quiz record;
  v_question record;
  v_response jsonb;
  v_options jsonb;
  v_out jsonb;
  v_score int := 0;
  v_max int := 0;
  v_percent int;
  v_passed boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN RETURN public.api_quiz_result(p_attempt); END IF;
  SELECT z.*, c.id AS course_ref INTO v_quiz FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id WHERE z.id = v_attempt.quiz_id;

  FOR v_question IN SELECT * FROM public.questions WHERE quiz_id = v_attempt.quiz_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.answer_options o WHERE o.question_id = v_question.id;
    SELECT response_json INTO v_response FROM public.quiz_answers WHERE attempt_id = p_attempt AND question_id = v_question.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    IF p_answers IS NOT NULL AND p_answers ? v_question.id THEN v_response := p_answers->v_question.id; END IF;
    v_out := public.api_score_question(v_question.type, v_question.points, v_response, v_options);
    INSERT INTO public.quiz_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, v_question.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::int)
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      response_json = EXCLUDED.response_json, is_correct = EXCLUDED.is_correct, points_awarded = EXCLUDED.points_awarded;
    v_score := v_score + (v_out->>'awarded')::int;
    v_max := v_max + v_question.points;
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max) END;
  v_passed := v_percent >= v_quiz.pass_percent;

  UPDATE public.quiz_attempts
  SET status = 'completed', score = v_score, max_score = v_max, percent = v_percent,
      passed = v_passed, completed_at = now()
  WHERE id = p_attempt AND status = 'in_progress';

  INSERT INTO public.quiz_receipts (attempt_id, profile_id, quiz_id, quiz_version, score, max_score, percent, pass_percent, passed)
  VALUES (p_attempt, v_uid, v_attempt.quiz_id, v_attempt.quiz_version, v_score, v_max, v_percent, v_quiz.pass_percent, v_passed)
  ON CONFLICT (attempt_id) DO NOTHING;

  INSERT INTO public.learning_activity (profile_id, course_id, lesson_id, kind)
  VALUES (v_uid, v_quiz.course_id, v_quiz.lesson_id, 'quiz_submitted');

  IF v_passed AND v_quiz.lesson_id IS NOT NULL THEN
    BEGIN
      PERFORM public.complete_lesson(v_uid, v_quiz.lesson_id);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN public.api_quiz_result(p_attempt);
END; $$;

-- ---------------------------------------------------------------------------
-- Publishing and rollback
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_publish_course(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_course record;
  v_modules int;
  v_issues text[] := '{}';
  v_revision int;
  v_snapshot jsonb;
  v_published_at timestamptz := now();
BEGIN
  IF v_admin IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT * INTO v_course FROM public.courses WHERE id = p_course;
  IF v_course.id IS NULL THEN RAISE EXCEPTION 'COURSE_NOT_FOUND'; END IF;
  IF length(btrim(coalesce(v_course.title, ''))) < 3 THEN v_issues := array_append(v_issues, 'Kurs başlığı en az 3 karakter olmalıdır.'); END IF;
  IF length(btrim(coalesce(v_course.description, ''))) < 20 THEN v_issues := array_append(v_issues, 'Yayın için en az 20 karakterlik bir açıklama gerekir.'); END IF;
  SELECT count(*)::int INTO v_modules FROM public.course_modules WHERE course_id = p_course;
  IF v_modules = 0 THEN v_issues := array_append(v_issues, 'En az bir modül eklenmelidir.'); END IF;
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" modülünde ders bulunmuyor.', m.name)
    FROM public.course_modules m WHERE m.course_id = p_course
      AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.module_id = m.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersinde içerik bloğu yok.', l.title)
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course AND NOT EXISTS (SELECT 1 FROM public.lesson_blocks b WHERE b.lesson_id = l.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersine bağlı "%s" quizinde soru yok.', l.title, z.title)
    FROM public.quizzes z JOIN public.lessons l ON l.id = z.lesson_id JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course AND z.lesson_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.questions q WHERE q.quiz_id = z.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersi quiz ile tamamlanıyor ancak bağlı quiz yok.', l.title)
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course AND l.completion_rule = 'quiz_pass'
      AND NOT EXISTS (SELECT 1 FROM public.quizzes z WHERE z.lesson_id = l.id)
  );
  IF array_length(v_issues, 1) > 0 THEN
    RAISE EXCEPTION 'PUBLISH_VALIDATION: %', array_to_string(v_issues, ' | ');
  END IF;

  SELECT coalesce(max(revision), 0) + 1 INTO v_revision FROM public.course_revisions WHERE course_id = p_course;
  SELECT jsonb_build_object(
    'course', to_jsonb(v_course),
    'modules', (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.position), '[]'::jsonb) FROM public.course_modules m WHERE m.course_id = p_course),
    'lessons', (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.position), '[]'::jsonb)
                FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course),
    'blocks', (SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.position), '[]'::jsonb)
               FROM public.lesson_blocks b JOIN public.lessons l ON l.id = b.lesson_id
               JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course),
    'quizzes', (SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.position), '[]'::jsonb) FROM public.quizzes z WHERE z.course_id = p_course),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.position), '[]'::jsonb)
                  FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id WHERE z.course_id = p_course),
    'options', (SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb)
                FROM public.answer_options o JOIN public.questions q ON q.id = o.question_id
                JOIN public.quizzes z ON z.id = q.quiz_id WHERE z.course_id = p_course),
    'capturedAt', now()
  ) INTO v_snapshot;

  INSERT INTO public.course_revisions (course_id, revision, status, snapshot_json, created_by)
  VALUES (p_course, v_revision, 'published', v_snapshot, v_admin);
  UPDATE public.courses
  SET published = true, published_at = coalesce(published_at, now()),
      content_version = content_version + 1, updated_at = now()
  WHERE id = p_course;
  INSERT INTO public.publication_receipts (course_id, revision, published_by) VALUES (p_course, v_revision, v_admin);
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, result, meta_json)
  VALUES (v_admin, 'studio.course.publish', 'course', p_course, 'success', jsonb_build_object('revision', v_revision));
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE href = '/course/' || p_course) THEN
    INSERT INTO public.notifications (audience, type, title, body, href)
    VALUES ('all', 'course', 'Yeni bir kurs yayında', v_course.title || ' artık BEÜN Academy kataloğunda.', '/course/' || p_course);
  END IF;
  RETURN jsonb_build_object('revision', v_revision, 'publishedAt', v_published_at);
END; $$;

CREATE OR REPLACE FUNCTION public.api_restore_course(p_course text, p_revision int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_snapshot jsonb;
  v_course jsonb;
  v_next int;
  v_module jsonb;
  v_lesson jsonb;
  v_block jsonb;
BEGIN
  IF v_admin IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT snapshot_json INTO v_snapshot FROM public.course_revisions WHERE course_id = p_course AND revision = p_revision;
  IF v_snapshot IS NULL THEN RAISE EXCEPTION 'REVISION_NOT_FOUND'; END IF;
  v_course := v_snapshot->'course';
  SELECT coalesce(max(revision), 0) + 1 INTO v_next FROM public.course_revisions WHERE course_id = p_course;

  UPDATE public.courses SET
    title = v_course->>'title', subtitle = v_course->>'subtitle', description = v_course->>'description',
    cover_key = v_course->>'cover_key', difficulty = v_course->>'difficulty', language = v_course->>'language',
    estimated_minutes = NULLIF(v_course->>'estimated_minutes', '')::int,
    outcomes_json = coalesce(v_course->'outcomes_json', '[]'::jsonb),
    prerequisites_json = coalesce(v_course->'prerequisites_json', '[]'::jsonb),
    skills_json = coalesce(v_course->'skills_json', '[]'::jsonb),
    target_audience = v_course->>'target_audience', instructor_name = v_course->>'instructor_name',
    instructor_title = v_course->>'instructor_title', updated_at = now()
  WHERE id = p_course;

  FOR v_module IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'modules', '[]'::jsonb)) LOOP
    INSERT INTO public.course_modules (id, course_id, name, description, position)
    VALUES (v_module->>'id', p_course, v_module->>'name', v_module->>'description', (v_module->>'position')::int)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, position = EXCLUDED.position;
  END LOOP;
  FOR v_lesson IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'lessons', '[]'::jsonb)) LOOP
    INSERT INTO public.lessons (id, module_id, title, type, estimated_minutes, objective, completion_rule, preview, position)
    VALUES (v_lesson->>'id', v_lesson->>'module_id', v_lesson->>'title', v_lesson->>'type',
      NULLIF(v_lesson->>'estimated_minutes', '')::int, v_lesson->>'objective', v_lesson->>'completion_rule',
      (v_lesson->>'preview')::boolean, (v_lesson->>'position')::int)
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, type = EXCLUDED.type,
      estimated_minutes = EXCLUDED.estimated_minutes, objective = EXCLUDED.objective,
      completion_rule = EXCLUDED.completion_rule, preview = EXCLUDED.preview, position = EXCLUDED.position;
  END LOOP;
  FOR v_block IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'blocks', '[]'::jsonb)) LOOP
    INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)
    VALUES (v_block->>'id', v_block->>'lesson_id', v_block->>'type', (v_block->>'position')::int, coalesce(v_block->'payload_json', '{}'::jsonb))
    ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type, position = EXCLUDED.position, payload_json = EXCLUDED.payload_json;
  END LOOP;

  INSERT INTO public.course_revisions (course_id, revision, status, snapshot_json, created_by)
  VALUES (p_course, v_next, 'restored', v_snapshot, v_admin);
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, result, meta_json)
  VALUES (v_admin, 'studio.course.restore', 'course', p_course, 'success', jsonb_build_object('fromRevision', p_revision, 'newRevision', v_next));
  RETURN jsonb_build_object('revision', v_next);
END; $$;

CREATE OR REPLACE FUNCTION public.api_save_quiz_questions(p_quiz text, p_questions jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_question jsonb;
  v_option jsonb;
  v_qid text;
  v_pos int;
  v_opt_pos int;
BEGIN
  IF v_admin IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.quizzes WHERE id = p_quiz) THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF EXISTS (SELECT 1 FROM public.quiz_attempts WHERE quiz_id = p_quiz) THEN
    RAISE EXCEPTION 'QUIZ_HAS_ATTEMPTS';
  END IF;
  IF p_questions IS NULL OR jsonb_array_length(p_questions) = 0 THEN RAISE EXCEPTION 'QUESTIONS_REQUIRED'; END IF;
  DELETE FROM public.questions WHERE quiz_id = p_quiz;
  v_pos := 0;
  FOR v_question IN SELECT * FROM jsonb_array_elements(p_questions) LOOP
    v_pos := v_pos + 1;
    v_qid := 'q-' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO public.questions (id, quiz_id, type, prompt, payload_json, explanation, points, position)
    VALUES (v_qid, p_quiz, v_question->>'type', v_question->>'prompt',
      coalesce(v_question->'payload', '{}'::jsonb), v_question->>'explanation',
      coalesce((v_question->>'points')::int, 10), coalesce((v_question->>'position')::int, v_pos));
    v_opt_pos := 0;
    FOR v_option IN SELECT * FROM jsonb_array_elements(coalesce(v_question->'options', '[]'::jsonb)) LOOP
      v_opt_pos := v_opt_pos + 1;
      INSERT INTO public.answer_options (id, question_id, label, is_correct, match_key, position)
      VALUES ('o-' || replace(gen_random_uuid()::text, '-', ''), v_qid, v_option->>'label',
        coalesce((v_option->>'isCorrect')::boolean, false), v_option->>'matchKey',
        coalesce((v_option->>'position')::int, v_opt_pos));
    END LOOP;
  END LOOP;
  UPDATE public.quizzes SET question_count = jsonb_array_length(p_questions), quiz_version = quiz_version + 1, updated_at = now() WHERE id = p_quiz;
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, result, meta_json)
  VALUES (v_admin, 'studio.quiz.save', 'quiz', p_quiz, 'success', jsonb_build_object('questions', jsonb_array_length(p_questions)));
  RETURN jsonb_build_object('ok', true);
END; $$;

-- ---------------------------------------------------------------------------
-- Studio aggregates
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_studio_summary()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_published int; v_draft int; v_lessons int; v_quizzes int; v_students int;
  v_enrollments int; v_completions int; v_avg int; v_audit jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT count(*) FILTER (WHERE published), count(*) FILTER (WHERE NOT published) INTO v_published, v_draft FROM public.courses;
  SELECT count(*) INTO v_lessons FROM public.lessons;
  SELECT count(*) INTO v_quizzes FROM public.quizzes;
  SELECT count(*) INTO v_students FROM public.profiles WHERE role = 'user';
  SELECT count(*) INTO v_enrollments FROM public.enrollments;
  SELECT count(*) INTO v_completions FROM public.course_progress WHERE completed_at IS NOT NULL;
  SELECT round(avg(percent))::int INTO v_avg FROM public.quiz_attempts WHERE status = 'completed';
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'targetType', a.target_type,
      'targetId', a.target_id, 'createdAt', a.created_at, 'result', a.result) ORDER BY a.created_at DESC), '[]'::jsonb)
    INTO v_audit FROM (SELECT * FROM public.audit_logs ORDER BY created_at DESC LIMIT 8) a;
  RETURN jsonb_build_object(
    'publishedCourses', v_published, 'draftCourses', v_draft, 'lessons', v_lessons,
    'quizzes', v_quizzes, 'students', v_students, 'enrollments', v_enrollments,
    'completions', v_completions, 'avgQuizPercent', v_avg, 'latestAudit', v_audit
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_studio_students()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', coalesce(p.display_name, u.email, 'Öğrenci'), 'email', coalesce(u.email, ''),
      'enrolled', (SELECT count(*)::int FROM public.enrollments e WHERE e.profile_id = p.id),
      'completedLessons', (SELECT count(*)::int FROM public.lesson_progress lp WHERE lp.profile_id = p.id AND lp.status = 'completed'),
      'lastActivityAt', (SELECT max(lp.updated_at) FROM public.lesson_progress lp WHERE lp.profile_id = p.id)
    ) ORDER BY p.created_at DESC), '[]'::jsonb)
    FROM public.profiles p LEFT JOIN auth.users u ON u.id = p.id
    WHERE p.role = 'user'
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_studio_analytics()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_per_course jsonb; v_activity jsonb; v_attempts int; v_avg int; v_passed int;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title,
      'enrollments', (SELECT count(*)::int FROM public.enrollments e WHERE e.course_id = c.id),
      'completions', (SELECT count(*)::int FROM public.course_progress cp WHERE cp.course_id = c.id AND cp.completed_at IS NOT NULL),
      'avgPercent', (SELECT coalesce(round(avg(cp.percent)), 0)::int FROM public.course_progress cp WHERE cp.course_id = c.id),
      'quizAvg', (SELECT round(avg(a.percent))::int FROM public.quiz_attempts a JOIN public.quizzes z ON z.id = a.quiz_id
                  WHERE z.course_id = c.id AND a.status = 'completed')
    ) ORDER BY c.title), '[]'::jsonb) INTO v_per_course FROM public.courses c;
  SELECT coalesce(jsonb_agg(jsonb_build_object('date', d.day, 'lessons', d.lessons, 'quizzes', d.quizzes) ORDER BY d.day), '[]'::jsonb)
    INTO v_activity
  FROM (
    SELECT to_char(g.day::date, 'YYYY-MM-DD') AS day,
      (SELECT count(*)::int FROM public.learning_activity a WHERE a.kind = 'lesson_completed' AND a.occurred_at::date = g.day) AS lessons,
      (SELECT count(*)::int FROM public.learning_activity a WHERE a.kind = 'quiz_submitted' AND a.occurred_at::date = g.day) AS quizzes
    FROM generate_series(current_date - 13, current_date, interval '1 day') AS g(day)
  ) d;
  SELECT count(*)::int, round(avg(percent))::int, count(*) FILTER (WHERE passed)::int
    INTO v_attempts, v_avg, v_passed
  FROM public.quiz_attempts WHERE status = 'completed';
  RETURN jsonb_build_object(
    'perCourse', v_per_course, 'activity', v_activity,
    'quizzes', jsonb_build_object('attempts', v_attempts, 'avgPercent', v_avg,
      'passRate', CASE WHEN v_attempts > 0 THEN round(v_passed * 100.0 / v_attempts) ELSE NULL END)
  );
END; $$;

DROP POLICY IF EXISTS p_blocks_read ON public.lesson_blocks;
CREATE POLICY p_blocks_read ON public.lesson_blocks FOR SELECT USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.lessons l
    JOIN public.course_modules m ON m.id = l.module_id
    JOIN public.courses c ON c.id = m.course_id
    WHERE l.id = lesson_id AND c.published AND (l.preview OR EXISTS (
      SELECT 1 FROM public.enrollments e WHERE e.profile_id = auth.uid() AND e.course_id = c.id
    ))
  )
);

-- ---------------------------------------------------------------------------
-- Execute grants: authenticated only; admin checks are inside the functions.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.api_quiz_intro(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_start(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_save(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_submit(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_result(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_state(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_publish_course(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_restore_course(text, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_save_quiz_questions(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_studio_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_studio_students() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_studio_analytics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_quiz_intro(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_start(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_save(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_submit(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_result(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_state(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_publish_course(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_restore_course(text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_quiz_questions(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_studio_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_studio_students() TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_studio_analytics() TO authenticated;

-- ---------------------------------------------------------------------------
-- Production write abuse controls (DB-enforced; direct PostgREST cannot bypass)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_limit_quiz_attempts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_admin() THEN RETURN NEW; END IF;
  IF (SELECT count(*) FROM public.quiz_attempts
      WHERE profile_id = NEW.profile_id AND started_at > now() - interval '1 minute') >= 10 THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_rate_quiz_attempts ON public.quiz_attempts;
CREATE TRIGGER trg_rate_quiz_attempts BEFORE INSERT ON public.quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_quiz_attempts();

CREATE OR REPLACE FUNCTION public.api_limit_bookmarks()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM public.course_bookmarks
      WHERE profile_id = NEW.profile_id AND created_at > now() - interval '1 minute') >= 60 THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_rate_bookmarks ON public.course_bookmarks;
CREATE TRIGGER trg_rate_bookmarks BEFORE INSERT ON public.course_bookmarks
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_bookmarks();
