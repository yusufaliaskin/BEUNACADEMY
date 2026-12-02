-- ══════════════════════════════════════════════════════════════════════════
-- BEÜN Academy Mobile — MOBILE_ALL_IN_ONE.sql
-- Supabase Dashboard → SQL Editor'a TEK SEFERDE yapıştırılıp çalıştırılabilir.
--
-- Kapsam: yalnız mobil sahipli nesneler (0014 + 0015).
-- Dört ortak web migration'ı (01–04) DAHİL DEĞİLDİR ve web sahibince uygulanmış olmalıdır.
-- Ön koşullar eksikse dosya HİÇBİR değişiklik yapmadan anlaşılır bir hata üretir.
--
-- Güvenlik: BEGIN/COMMIT tek transaction; idempotent (IF NOT EXISTS / OR REPLACE /
-- DROP POLICY IF EXISTS); mevcut verileri silmez; RLS'i devre dışı bırakmaz.
-- ══════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  missing text[];
BEGIN
  SELECT array_agg(name) INTO missing FROM (
    SELECT 'public.profiles' AS name WHERE to_regclass('public.profiles') IS NULL
    UNION ALL SELECT 'public.user_settings' WHERE to_regclass('public.user_settings') IS NULL
    UNION ALL SELECT 'public.categories' WHERE to_regclass('public.categories') IS NULL
    UNION ALL SELECT 'public.courses' WHERE to_regclass('public.courses') IS NULL
    UNION ALL SELECT 'public.course_modules' WHERE to_regclass('public.course_modules') IS NULL
    UNION ALL SELECT 'public.lessons' WHERE to_regclass('public.lessons') IS NULL
    UNION ALL SELECT 'public.lesson_blocks' WHERE to_regclass('public.lesson_blocks') IS NULL
    UNION ALL SELECT 'public.quizzes' WHERE to_regclass('public.quizzes') IS NULL
    UNION ALL SELECT 'public.questions' WHERE to_regclass('public.questions') IS NULL
    UNION ALL SELECT 'public.answer_options' WHERE to_regclass('public.answer_options') IS NULL
    UNION ALL SELECT 'public.enrollments' WHERE to_regclass('public.enrollments') IS NULL
    UNION ALL SELECT 'public.lesson_progress' WHERE to_regclass('public.lesson_progress') IS NULL
    UNION ALL SELECT 'public.course_progress' WHERE to_regclass('public.course_progress') IS NULL
    UNION ALL SELECT 'public.quiz_attempts' WHERE to_regclass('public.quiz_attempts') IS NULL
    UNION ALL SELECT 'public.quiz_answers' WHERE to_regclass('public.quiz_answers') IS NULL
    UNION ALL SELECT 'public.quiz_receipts' WHERE to_regclass('public.quiz_receipts') IS NULL
    UNION ALL SELECT 'public.notifications' WHERE to_regclass('public.notifications') IS NULL
    UNION ALL SELECT 'public.audit_logs' WHERE to_regclass('public.audit_logs') IS NULL
    UNION ALL SELECT 'public.course_revisions' WHERE to_regclass('public.course_revisions') IS NULL
    UNION ALL SELECT 'public.api_score_question(text,int,jsonb,jsonb)' WHERE to_regprocedure('public.api_score_question(text,int,jsonb,jsonb)') IS NULL
    UNION ALL SELECT 'public.is_admin()' WHERE to_regprocedure('public.is_admin()') IS NULL
    UNION ALL SELECT 'public.handle_new_user()' WHERE to_regprocedure('public.handle_new_user()') IS NULL
  ) s;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'BEUN mobile SQL: ortak web semasi eksik. Once web sahibinin 01-04 migration paketi uygulanmali. Eksik: %', array_to_string(missing, ', ');
  END IF;
END;
$$;

BEGIN;

-- ── FILE: 0014_quiz_mobile_bridges.sql ─────────────────────────────────
-- 0014_quiz_mobile_bridges.sql
-- Mobile quiz bridges over the shared quiz schema (additive, no new tables).
-- Apply AFTER the four web migrations (202611300001..202612010002) are deployed.
--
-- 1) api_quiz_detail  — pre-start quiz view for enrolled learners (no answer keys).
-- 2) api_quiz_receipt_by_client — replay a verified receipt by clientAttemptId.
--
-- Both are SECURITY DEFINER and revoke EXECUTE from PUBLIC/anon.

-- ---------------------------------------------------------------------------
-- 1) api_quiz_detail
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_detail(p_quiz text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
-- 2) api_quiz_receipt_by_client
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_receipt_by_client(p_client_attempt text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
-- Verification (run manually after apply; expected: rows below)
--   select public.api_quiz_detail('quiz-beun-python-m1');  -- as enrolled learner
--   select public.api_quiz_receipt_by_client('non-existent'); -- null
-- ---------------------------------------------------------------------------


-- ── FILE: 0015_mobile_missing_domains.sql ──────────────────────────────
-- 0015_mobile_missing_domains.sql
-- Additive schema + RPCs for the domains the shared contract marks MISSING:
-- practice attempts, course final assessment, completion policy, mini projects,
-- learning paths, content reports.
--
-- This file is a mobile proposal for the shared backend owner: review, dry-run on an
-- isolated Postgres/PGlite instance, then apply AFTER the four web migrations and 0014.
-- It never drops or rewrites existing objects and reuses shared tables (quizzes,
-- questions, answer_options, courses, course_modules, lessons, profiles, enrollments).

-- ---------------------------------------------------------------------------
-- 0) Shared helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_enrolled(p_course text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = auth.uid() AND e.course_id = p_course
  );
$$;
REVOKE ALL ON FUNCTION public.is_enrolled(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_enrolled(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 1) Completion policy columns (additive)
-- ---------------------------------------------------------------------------
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS requires_projects boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requires_final boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_quiz_percent int NOT NULL DEFAULT 0
    CHECK (min_quiz_percent BETWEEN 0 AND 100);

-- ---------------------------------------------------------------------------
-- 2) Course final assessment
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.course_finals (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  pass_percent int NOT NULL DEFAULT 70 CHECK (pass_percent BETWEEN 0 AND 100),
  time_limit_seconds int CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id)
);

CREATE TABLE IF NOT EXISTS public.final_questions (
  id text PRIMARY KEY,
  final_id text NOT NULL REFERENCES public.course_finals(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('single','multiple','boolean','fill','ordering','matching','image')),
  prompt text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  points int NOT NULL DEFAULT 10 CHECK (points > 0),
  position int NOT NULL CHECK (position > 0),
  UNIQUE (final_id, position)
);

CREATE TABLE IF NOT EXISTS public.final_answer_options (
  id text PRIMARY KEY,
  question_id text NOT NULL REFERENCES public.final_questions(id) ON DELETE CASCADE,
  label text NOT NULL,
  is_correct boolean NOT NULL DEFAULT false,
  match_key text,
  position int NOT NULL CHECK (position > 0),
  UNIQUE (question_id, position)
);
REVOKE ALL ON public.final_answer_options FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.final_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  final_id text NOT NULL REFERENCES public.course_finals(id) ON DELETE CASCADE,
  final_version int NOT NULL DEFAULT 1,
  client_attempt_id text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  score int NOT NULL DEFAULT 0,
  max_score int NOT NULL DEFAULT 0,
  percent int NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  passed boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, client_attempt_id)
);

CREATE TABLE IF NOT EXISTS public.final_answers (
  attempt_id uuid NOT NULL REFERENCES public.final_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.final_questions(id) ON DELETE CASCADE,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_correct boolean NOT NULL DEFAULT false,
  points_awarded int NOT NULL DEFAULT 0,
  PRIMARY KEY (attempt_id, question_id)
);

ALTER TABLE public.course_finals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_answers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_finals_read ON public.course_finals;
CREATE POLICY p_finals_read ON public.course_finals FOR SELECT USING (
  public.is_admin() OR (
    published AND EXISTS (
      SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.published AND public.is_enrolled(c.id)
    )
  )
);
DROP POLICY IF EXISTS p_final_questions_read ON public.final_questions;
CREATE POLICY p_final_questions_read ON public.final_questions FOR SELECT USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.course_finals f WHERE f.id = final_id AND f.published AND public.is_enrolled(f.course_id)
  )
);
DROP POLICY IF EXISTS p_finals_admin_all ON public.course_finals;
CREATE POLICY p_finals_admin_all ON public.course_finals FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_final_questions_admin_all ON public.final_questions;
CREATE POLICY p_final_questions_admin_all ON public.final_questions FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_final_answer_options_admin_all ON public.final_answer_options;
CREATE POLICY p_final_answer_options_admin_all ON public.final_answer_options FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_answer_options TO authenticated;

DROP POLICY IF EXISTS p_final_attempts_owner ON public.final_attempts;
CREATE POLICY p_final_attempts_owner ON public.final_attempts FOR ALL TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid())
  WITH CHECK (public.is_admin() OR profile_id = auth.uid());
DROP POLICY IF EXISTS p_final_answers_owner ON public.final_answers;
CREATE POLICY p_final_answers_owner ON public.final_answers FOR ALL TO authenticated
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.final_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ))
  WITH CHECK (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.final_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ));

-- Grading reuses api_score_question; answer options never leave the server before submit.
CREATE OR REPLACE FUNCTION public.api_final_intro(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_final record; v_last jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  SELECT jsonb_build_object('percent', a.percent, 'passed', a.passed, 'completedAt', a.completed_at)
    INTO v_last FROM public.final_attempts a
    WHERE a.profile_id = auth.uid() AND a.final_id = v_final.id AND a.status = 'completed'
    ORDER BY a.completed_at DESC LIMIT 1;
  RETURN jsonb_build_object(
    'id', v_final.id, 'courseId', v_final.course_id, 'title', v_final.title,
    'description', v_final.description, 'version', v_final.version,
    'passPercent', v_final.pass_percent, 'timeLimitSeconds', v_final.time_limit_seconds,
    'questionCount', (SELECT count(*)::int FROM public.final_questions q WHERE q.final_id = v_final.id),
    'lastAttempt', v_last
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_start(p_course text, p_client_attempt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
      'payload', coalesce(q.payload_json, '{}'::jsonb),
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
                  FROM public.final_answer_options o WHERE o.question_id = q.id)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.final_questions q WHERE q.final_id = v_final.id;

  RETURN jsonb_build_object('attemptId', v_attempt.id, 'finalId', v_final.id, 'status', v_attempt.status,
    'startedAt', v_attempt.started_at, 'questions', v_questions);
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_attempt record; v_final record; q record; v_options jsonb;
  v_response jsonb; v_out jsonb; v_score int := 0; v_max int := 0; v_percent int; v_passed boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.final_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN RETURN public.api_final_result(p_attempt); END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE id = v_attempt.final_id;

  FOR q IN SELECT * FROM public.final_questions WHERE final_id = v_attempt.final_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
      FROM public.final_answer_options o WHERE o.question_id = q.id;
    SELECT response_json INTO v_response FROM public.final_answers WHERE attempt_id = p_attempt AND question_id = q.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    IF p_answers IS NOT NULL AND p_answers ? q.id THEN v_response := p_answers->q.id; END IF;
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    INSERT INTO public.final_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, q.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::int)
    ON CONFLICT (attempt_id, question_id) DO UPDATE
      SET response_json = EXCLUDED.response_json, is_correct = EXCLUDED.is_correct, points_awarded = EXCLUDED.points_awarded;
    v_score := v_score + (v_out->>'awarded')::int;
    v_max := v_max + q.points;
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max) END;
  v_passed := v_percent >= v_final.pass_percent;
  UPDATE public.final_attempts SET status = 'completed', score = v_score, max_score = v_max,
    percent = v_percent, passed = v_passed, completed_at = now()
    WHERE id = p_attempt AND status = 'in_progress';
  PERFORM public.api_sync_course_completion(v_attempt.course_id);
  RETURN public.api_final_result(p_attempt);
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_result(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_attempt record; v_final record; q record; v_options jsonb;
  v_response jsonb; v_out jsonb; v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.final_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status <> 'completed' THEN RAISE EXCEPTION 'ATTEMPT_INCOMPLETE'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE id = v_attempt.final_id;

  FOR q IN SELECT * FROM public.final_questions WHERE final_id = v_attempt.final_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
      FROM public.final_answer_options o WHERE o.question_id = q.id;
    SELECT response_json INTO v_response FROM public.final_answers WHERE attempt_id = p_attempt AND question_id = q.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id, 'type', q.type, 'prompt', q.prompt, 'points', q.points,
      'pointsAwarded', (v_out->>'awarded')::int, 'isCorrect', (v_out->>'correct')::boolean,
      'response', v_response, 'correctAnswer', v_out->'correctAnswer', 'explanation', q.explanation,
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'isCorrect', o.is_correct) ORDER BY o.position), '[]'::jsonb)
                  FROM public.final_answer_options o WHERE o.question_id = q.id),
      'payload', q.payload_json
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id, 'finalId', v_final.id, 'courseId', v_attempt.course_id,
    'title', v_final.title, 'score', v_attempt.score, 'maxScore', v_attempt.max_score,
    'percent', v_attempt.percent, 'passPercent', v_final.pass_percent, 'passed', v_attempt.passed,
    'completedAt', v_attempt.completed_at, 'review', v_review
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_detail(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_final record; v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'finalId', q.final_id, 'type', q.type, 'prompt', q.prompt,
      'payload', coalesce(q.payload_json, '{}'::jsonb), 'points', q.points, 'position', q.position,
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
                  FROM public.final_answer_options o WHERE o.question_id = q.id)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.final_questions q WHERE q.final_id = v_final.id;

  RETURN jsonb_build_object(
    'id', v_final.id, 'courseId', v_final.course_id, 'title', v_final.title,
    'description', v_final.description, 'version', v_final.version,
    'passPercent', v_final.pass_percent, 'timeLimitSeconds', v_final.time_limit_seconds,
    'questionCount', coalesce(jsonb_array_length(v_questions), 0), 'questions', v_questions
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_receipt_by_client(p_course text, p_client_attempt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_attempt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.final_attempts
   WHERE profile_id = v_uid AND course_id = p_course AND client_attempt_id = p_client_attempt
   ORDER BY started_at DESC LIMIT 1;
  IF v_attempt.id IS NULL OR v_attempt.status <> 'completed' THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'attemptId', v_attempt.id, 'clientAttemptId', v_attempt.client_attempt_id,
    'courseId', v_attempt.course_id, 'finalId', v_attempt.final_id,
    'result', public.api_final_result(v_attempt.id)
  );
END; $$;

REVOKE ALL ON FUNCTION public.api_final_detail(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_receipt_by_client(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_final_detail(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_receipt_by_client(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.api_final_intro(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_start(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_submit(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_result(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_final_intro(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_start(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_submit(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_result(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3) Practice attempts (never affect graded results or completion)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.practice_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  source_attempt_id uuid REFERENCES public.quiz_attempts(id) ON DELETE SET NULL,
  client_attempt_id text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  score int NOT NULL DEFAULT 0,
  max_score int NOT NULL DEFAULT 0,
  percent int NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, client_attempt_id)
);

CREATE TABLE IF NOT EXISTS public.practice_answers (
  attempt_id uuid NOT NULL REFERENCES public.practice_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_correct boolean NOT NULL DEFAULT false,
  points_awarded int NOT NULL DEFAULT 0,
  PRIMARY KEY (attempt_id, question_id)
);

ALTER TABLE public.practice_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_answers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_practice_owner ON public.practice_attempts;
CREATE POLICY p_practice_owner ON public.practice_attempts FOR ALL TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid())
  WITH CHECK (public.is_admin() OR profile_id = auth.uid());
DROP POLICY IF EXISTS p_practice_answers_owner ON public.practice_answers;
CREATE POLICY p_practice_answers_owner ON public.practice_answers FOR ALL TO authenticated
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.practice_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ))
  WITH CHECK (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.practice_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ));

CREATE OR REPLACE FUNCTION public.api_practice_start(p_quiz text, p_source_attempt uuid, p_client_attempt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_source record; v_attempt record; v_questions jsonb;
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
      'payload', coalesce(q.payload_json, '{}'::jsonb),
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
                  FROM public.answer_options o WHERE o.question_id = q.id)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = p_quiz AND EXISTS (
    SELECT 1 FROM public.quiz_answers a
    WHERE a.attempt_id = p_source_attempt AND a.question_id = q.id AND a.is_correct = false
  );

  RETURN jsonb_build_object('attemptId', v_attempt.id, 'quizId', p_quiz, 'questions', v_questions);
END; $$;

CREATE OR REPLACE FUNCTION public.api_practice_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_attempt record; q record; v_options jsonb; v_response jsonb;
  v_out jsonb; v_score int := 0; v_max int := 0; v_percent int; v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.practice_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN RETURN jsonb_build_object('attemptId', p_attempt, 'status', 'completed'); END IF;

  FOR q IN SELECT pq.* FROM public.questions pq
           WHERE pq.quiz_id = v_attempt.quiz_id AND EXISTS (
             SELECT 1 FROM public.quiz_answers a
             WHERE a.attempt_id = v_attempt.source_attempt_id AND a.question_id = pq.id AND a.is_correct = false
           ) ORDER BY pq.position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
      FROM public.answer_options o WHERE o.question_id = q.id;
    v_response := coalesce(p_answers->q.id, '{}'::jsonb);
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    INSERT INTO public.practice_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, q.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::int)
    ON CONFLICT (attempt_id, question_id) DO UPDATE
      SET response_json = EXCLUDED.response_json, is_correct = EXCLUDED.is_correct, points_awarded = EXCLUDED.points_awarded;
    v_score := v_score + (v_out->>'awarded')::int;
    v_max := v_max + q.points;
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id, 'isCorrect', (v_out->>'correct')::boolean,
      'pointsAwarded', (v_out->>'awarded')::int, 'points', q.points, 'explanation', q.explanation
    ));
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max) END;
  UPDATE public.practice_attempts SET status = 'completed', score = v_score, max_score = v_max,
    percent = v_percent, completed_at = now() WHERE id = p_attempt AND status = 'in_progress';

  -- Practice intentionally never touches lesson_progress, course_progress or xp.
  RETURN jsonb_build_object('attemptId', p_attempt, 'status', 'completed', 'score', v_score,
    'maxScore', v_max, 'percent', v_percent, 'review', v_review);
END; $$;

REVOKE ALL ON FUNCTION public.api_practice_start(text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_practice_submit(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_practice_start(text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_practice_submit(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4) Completion policy sync
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_course_completion(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_course record; v_lessons int; v_done int; v_quizzes int;
  v_quiz_ok int; v_projects_required int; v_projects_done int; v_final_required boolean; v_final_passed boolean;
  v_completed boolean; v_min int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_course FROM public.courses WHERE id = p_course;
  IF v_course.id IS NULL THEN RAISE EXCEPTION 'COURSE_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT count(*)::int INTO v_lessons FROM public.lessons l
    JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course;
  SELECT count(*)::int INTO v_done FROM public.lesson_progress lp
    WHERE lp.profile_id = v_uid AND lp.course_id = p_course AND lp.status = 'completed';

  SELECT count(*)::int INTO v_quizzes FROM public.quizzes z
    WHERE z.course_id = p_course AND z.lesson_id IS NOT NULL;
  v_min := coalesce(v_course.min_quiz_percent, 0);
  SELECT count(*)::int INTO v_quiz_ok FROM (
    SELECT DISTINCT ON (a.quiz_id) a.quiz_id, a.percent
    FROM public.quiz_attempts a
    JOIN public.quizzes z ON z.id = a.quiz_id
    WHERE a.profile_id = v_uid AND z.course_id = p_course AND a.status = 'completed'
    ORDER BY a.quiz_id, a.completed_at DESC
  ) latest WHERE latest.percent >= v_min;

  SELECT count(*)::int INTO v_projects_required FROM public.mini_projects p
    WHERE p.course_id = p_course AND p.published;
  SELECT count(*)::int INTO v_projects_done FROM public.mini_project_progress pp
    JOIN public.mini_projects p ON p.id = pp.project_id
    WHERE pp.profile_id = v_uid AND p.course_id = p_course AND pp.completed_at IS NOT NULL;

  v_final_required := coalesce(v_course.requires_final, false);
  v_final_passed := false;
  IF v_final_required THEN
    SELECT EXISTS (
      SELECT 1 FROM public.final_attempts fa
      WHERE fa.profile_id = v_uid AND fa.course_id = p_course AND fa.status = 'completed' AND fa.passed
    ) INTO v_final_passed;
  END IF;

  v_completed := v_lessons > 0 AND v_done >= v_lessons
    AND (v_quizzes = 0 OR v_quiz_ok >= v_quizzes)
    AND (NOT coalesce(v_course.requires_projects, false) OR v_projects_done >= v_projects_required)
    AND (NOT v_final_required OR v_final_passed);

  RETURN jsonb_build_object(
    'completed', v_completed, 'lessons', v_lessons, 'completedLessons', v_done,
    'quizzes', v_quizzes, 'passedQuizzes', v_quiz_ok, 'minQuizPercent', v_min,
    'requiresProjects', coalesce(v_course.requires_projects, false),
    'projectsRequired', v_projects_required, 'projectsCompleted', v_projects_done,
    'requiresFinal', v_final_required, 'finalPassed', v_final_passed
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_sync_course_completion(p_course text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_state jsonb; v_total int; v_done int;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  v_state := public.api_course_completion(p_course);
  v_total := coalesce((v_state->>'lessons')::int, 0);
  v_done := coalesce((v_state->>'completedLessons')::int, 0);
  INSERT INTO public.course_progress (profile_id, course_id, percent, completed_lessons, total_lessons,
    completed_modules, total_modules, last_activity_at, completed_at)
  VALUES (v_uid, p_course,
    CASE WHEN v_total = 0 THEN 0 ELSE round(v_done * 100.0 / v_total) END, v_done, v_total,
    0, (SELECT count(*)::int FROM public.course_modules m WHERE m.course_id = p_course), now(),
    CASE WHEN (v_state->>'completed')::boolean THEN now() ELSE NULL END)
  ON CONFLICT (profile_id, course_id) DO UPDATE SET
    percent = EXCLUDED.percent, completed_lessons = EXCLUDED.completed_lessons,
    total_lessons = EXCLUDED.total_lessons, last_activity_at = now(),
    completed_at = COALESCE(public.course_progress.completed_at, EXCLUDED.completed_at);
  RETURN (v_state->>'completed')::boolean;
END; $$;

REVOKE ALL ON FUNCTION public.api_course_completion(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_sync_course_completion(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_course_completion(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5) Mini projects
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mini_projects (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner','intermediate','advanced')),
  estimated_minutes int NOT NULL DEFAULT 30 CHECK (estimated_minutes >= 0),
  goals_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  requirements_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  steps_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  starter_code text NOT NULL DEFAULT '',
  starter_language text NOT NULL DEFAULT 'python',
  hints_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_output text NOT NULL DEFAULT '',
  solution_code text NOT NULL DEFAULT '',
  solution_language text NOT NULL DEFAULT 'python',
  checklist_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mini_project_progress (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.mini_projects(id) ON DELETE CASCADE,
  checked_indexes int[] NOT NULL DEFAULT '{}',
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, project_id)
);

ALTER TABLE public.mini_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mini_project_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_projects_read ON public.mini_projects;
CREATE POLICY p_projects_read ON public.mini_projects FOR SELECT USING (
  public.is_admin() OR (published AND public.is_enrolled(course_id))
);
DROP POLICY IF EXISTS p_projects_write ON public.mini_projects;
CREATE POLICY p_projects_write ON public.mini_projects FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_project_progress_owner ON public.mini_project_progress;
CREATE POLICY p_project_progress_owner ON public.mini_project_progress FOR ALL TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid())
  WITH CHECK (public.is_admin() OR profile_id = auth.uid());

CREATE OR REPLACE FUNCTION public.api_project_progress(p_project text, p_checked int[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_project record; v_items int; v_valid int[]; v_completed boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_project FROM public.mini_projects WHERE id = p_project;
  IF v_project.id IS NULL OR (NOT v_project.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(v_project.course_id) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  v_items := coalesce(jsonb_array_length(v_project.checklist_json), 0);
  SELECT coalesce(array_agg(DISTINCT i), '{}') INTO v_valid
    FROM unnest(coalesce(p_checked, '{}')) i WHERE i >= 0 AND i < v_items;
  v_completed := v_items > 0 AND coalesce(array_length(v_valid, 1), 0) >= v_items;

  INSERT INTO public.mini_project_progress (profile_id, project_id, checked_indexes, completed_at, updated_at)
  VALUES (v_uid, p_project, coalesce(v_valid, '{}'), CASE WHEN v_completed THEN now() ELSE NULL END, now())
  ON CONFLICT (profile_id, project_id) DO UPDATE SET
    checked_indexes = EXCLUDED.checked_indexes,
    completed_at = CASE WHEN EXCLUDED.completed_at IS NOT NULL THEN EXCLUDED.completed_at ELSE public.mini_project_progress.completed_at END,
    updated_at = now();

  PERFORM public.api_sync_course_completion(v_project.course_id);
  RETURN jsonb_build_object('completed', v_completed, 'checked', coalesce(v_valid, '{}'), 'items', v_items);
END; $$;
REVOKE ALL ON FUNCTION public.api_project_progress(text, int[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_project_progress(text, int[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6) Learning paths
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.learning_paths (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner','intermediate','advanced')),
  published boolean NOT NULL DEFAULT false,
  position int NOT NULL DEFAULT 0,
  estimated_minutes int NOT NULL DEFAULT 0 CHECK (estimated_minutes >= 0),
  purpose text,
  audience text,
  prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_steps text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.learning_path_courses (
  path_id text NOT NULL REFERENCES public.learning_paths(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  position int NOT NULL DEFAULT 0,
  PRIMARY KEY (path_id, course_id)
);

ALTER TABLE public.learning_paths ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_path_courses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_paths_read ON public.learning_paths;
CREATE POLICY p_paths_read ON public.learning_paths FOR SELECT USING (public.is_admin() OR published);
DROP POLICY IF EXISTS p_paths_write ON public.learning_paths;
CREATE POLICY p_paths_write ON public.learning_paths FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_path_courses_read ON public.learning_path_courses;
CREATE POLICY p_path_courses_read ON public.learning_path_courses FOR SELECT USING (
  public.is_admin() OR EXISTS (SELECT 1 FROM public.learning_paths lp WHERE lp.id = path_id AND lp.published)
);
DROP POLICY IF EXISTS p_path_courses_write ON public.learning_path_courses;
CREATE POLICY p_path_courses_write ON public.learning_path_courses FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 7) Content error reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category text NOT NULL,
  message text NOT NULL CHECK (char_length(message) BETWEEN 5 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  resolution_note text,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  quiz_id text REFERENCES public.quizzes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_reports_insert ON public.content_reports;
CREATE POLICY p_reports_insert ON public.content_reports FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid());
DROP POLICY IF EXISTS p_reports_read ON public.content_reports;
CREATE POLICY p_reports_read ON public.content_reports FOR SELECT TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid());
DROP POLICY IF EXISTS p_reports_admin_update ON public.content_reports;
CREATE POLICY p_reports_admin_update ON public.content_reports FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 7b) Table privileges (RLS restricts rows; grants let the roles reach the table)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_finals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_answer_options TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_attempts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_answers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.practice_attempts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.practice_answers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mini_projects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mini_project_progress TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.learning_paths TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.learning_path_courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.content_reports TO authenticated;

-- Answer-key tables stay RLS-gated to admins; the grants above never expose rows to learners.
REVOKE ALL ON public.final_answer_options FROM PUBLIC, anon;

-- ---------------------------------------------------------------------------
-- 8) Admin studio reads for the new domains
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_studio_missing_domains()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  RETURN jsonb_build_object(
    'finals', (SELECT count(*)::int FROM public.course_finals),
    'practiceAttempts', (SELECT count(*)::int FROM public.practice_attempts),
    'projects', (SELECT count(*)::int FROM public.mini_projects),
    'paths', (SELECT count(*)::int FROM public.learning_paths),
    'reportsOpen', (SELECT count(*)::int FROM public.content_reports WHERE status = 'open')
  );
END; $$;
REVOKE ALL ON FUNCTION public.api_studio_missing_domains() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_studio_missing_domains() TO authenticated;

-- ---------------------------------------------------------------------------
-- Verification (manual):
--   select public.api_course_completion('course-beun-python-101');
--   select public.api_final_intro('course-beun-python-101');
--   select public.api_studio_missing_domains();
-- ---------------------------------------------------------------------------


COMMIT;

-- ══════════════════════════════════════════════════════════════════════════
-- Uygulama sonrası doğrulama için aynı klasördeki VERIFY.sql dosyasını çalıştır.
-- Migration history: bu dosya SQL Editor'den uygulandığında
-- supabase_migrations.schema_migrations'a KAYDOLMAZ. README "Manuel uygulama ↔
-- CLI migration geçmişi farkı" bölümündeki repair'siz prosedürü izle.
-- ══════════════════════════════════════════════════════════════════════════
