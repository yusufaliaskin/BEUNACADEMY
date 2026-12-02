-- 0007_d4_security_patch.sql
-- Beun Academy — D4 Additive Shared-Web Compatibility, Legacy Upgrade & Security Hardening Patch
-- Preserves 0001..0006 untouched; 100% additive and idempotent.

BEGIN;

-- ---------------------------------------------------------------------------
-- PART 1: ADDITIVE_LEGACY_EXPANSION_START
-- Safe additive columns for pre-existing AXON Academy Web databases so
-- 0001..0006 indexes, triggers, and v2 RPCs operate without dropping data.
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS tz text NOT NULL DEFAULT 'Europe/Istanbul',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.courses
  ALTER COLUMN estimated_minutes SET DEFAULT 0;

ALTER TABLE public.learning_paths
  ADD COLUMN IF NOT EXISTS cover_key text,
  ADD COLUMN IF NOT EXISTS estimated_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE public.course_modules
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.lesson_blocks
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.lesson_assets
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS quiz_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.answer_options
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS quiz_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS client_attempt_id text,
  ADD COLUMN IF NOT EXISTS request_hash text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.quiz_attempts'::regclass
      AND conname = 'quiz_attempts_profile_id_client_attempt_id_key'
  ) THEN
    ALTER TABLE public.quiz_attempts
      ADD CONSTRAINT quiz_attempts_profile_id_client_attempt_id_key
      UNIQUE (profile_id, client_attempt_id);
  END IF;
END $$;

ALTER TABLE public.quiz_answers
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.enrollments
  ADD COLUMN IF NOT EXISTS operation_id text,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

ALTER TABLE public.lesson_progress
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS operation_id text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.course_progress
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.saved_items
  ADD COLUMN IF NOT EXISTS bookmarked boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS operation_id text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.learning_notes
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS operation_id text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.learning_events
  ADD COLUMN IF NOT EXISTS tz text NOT NULL DEFAULT 'Europe/Istanbul',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS operation_id text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.mission_progress
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.achievements
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.streak_days
  ADD COLUMN IF NOT EXISTS tz text NOT NULL DEFAULT 'Europe/Istanbul',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.learning_activity
  ADD COLUMN IF NOT EXISTS tz text NOT NULL DEFAULT 'Europe/Istanbul';

-- AXON Academy Web allows optional contact subject (NULL)
ALTER TABLE public.contact_messages
  ALTER COLUMN subject DROP NOT NULL;

-- PART 1: ADDITIVE_LEGACY_EXPANSION_END

-- ---------------------------------------------------------------------------
-- PART 2: Security Policy Hardening
-- ---------------------------------------------------------------------------

-- Ensure content_downloads requires course to remain published at insert/update time
DROP POLICY IF EXISTS content_downloads_own_entitled ON public.content_downloads;
CREATE POLICY content_downloads_own_entitled ON public.content_downloads
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (
    profile_id = auth.uid()
    AND public.is_course_published(course_id)
    AND EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.profile_id = auth.uid() AND e.course_id = content_downloads.course_id
    )
  );

-- ---------------------------------------------------------------------------
-- PART 3: Shared Web Legacy RPC Compatibility
-- ---------------------------------------------------------------------------

-- 3.1 complete_lesson(text): returns flat snake_case JSONB expected by AXON Web
CREATE OR REPLACE FUNCTION public.complete_lesson(p_lesson_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_res jsonb;
  v_cp jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  v_res := public.internal_complete_lesson(v_uid, p_lesson_id, false);
  v_cp := coalesce(v_res -> 'courseProgress', '{}'::jsonb);

  RETURN jsonb_build_object(
    'percent', coalesce((v_cp ->> 'percent')::integer, 0),
    'completed_lessons', coalesce((v_cp ->> 'completedLessons')::integer, 0),
    'total_lessons', coalesce((v_cp ->> 'totalLessons')::integer, 0),
    'completed_modules', coalesce((v_cp ->> 'completedModules')::integer, 0),
    'total_modules', coalesce((v_cp ->> 'totalModules')::integer, 0),
    'course_completed', (v_cp ->> 'completedAt') IS NOT NULL,
    'xp_awarded', coalesce((v_res ->> 'xpAwarded')::integer, 0),
    'course_xp_awarded', coalesce((v_res ->> 'courseXpAwarded')::integer, 0),
    'already_completed', coalesce((v_res ->> 'alreadyCompleted')::boolean, false),
    'streak', coalesce((v_res ->> 'currentStreak')::integer, 0)
  );
END;
$$;

-- 3.2 record_study_minutes(integer): timezone-aware study session logging for Web
CREATE OR REPLACE FUNCTION public.record_study_minutes(p_minutes integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_minutes integer;
  v_tz text := 'Europe/Istanbul';
  v_goal integer := 15;
  v_today date;
  v_today_minutes integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  v_minutes := least(greatest(coalesce(p_minutes, 0), 1), 60);

  SELECT
    coalesce(nullif(up.tz, ''), 'Europe/Istanbul'),
    coalesce(up.daily_goal_minutes, 15)
  INTO v_tz, v_goal
  FROM public.user_preferences up
  WHERE up.profile_id = v_uid;

  v_tz := coalesce(v_tz, 'Europe/Istanbul');
  v_goal := coalesce(v_goal, 15);
  v_today := (now() AT TIME ZONE v_tz)::date;

  PERFORM public.record_activity(v_uid, v_today, v_minutes, 0, 0, NULL, NULL, 'study_session');
  PERFORM public.sync_missions(v_uid);
  PERFORM public.sync_achievements(v_uid);

  SELECT coalesce(sd.minutes, 0)
  INTO v_today_minutes
  FROM public.streak_days sd
  WHERE sd.profile_id = v_uid AND sd.day = v_today;

  v_today_minutes := coalesce(v_today_minutes, 0);

  RETURN jsonb_build_object(
    'today_minutes', v_today_minutes,
    'goal_minutes', v_goal,
    'goal_met', v_today_minutes >= v_goal,
    'streak', public.current_streak(v_uid)
  );
END;
$$;

-- 3.3 submit_quiz(text, jsonb): legacy Web RPC backed by Beun Academy grading,
-- Turkish tr-nfc-v1 normalization, quiz_receipts audit trail, and anti-farming XP key
CREATE OR REPLACE FUNCTION public.submit_quiz(
  p_quiz_id text,
  p_answers jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_question_count integer := 0;
  v_attempt_id uuid;
  v_client_attempt_id text;
  v_request_hash text;
  v_q record;
  v_q_type text;
  v_raw jsonb;
  v_is_correct boolean;
  v_points_awarded integer;
  v_score integer := 0;
  v_max_score integer := 0;
  v_percent integer := 0;
  v_passed boolean := false;
  v_xp_awarded integer := 0;
  v_lesson_completed boolean := false;
  v_now timestamptz := now();
  v_tz text := 'Europe/Istanbul';
  v_today date;
  v_results jsonb := '[]'::jsonb;
  v_outcomes jsonb := '[]'::jsonb;
  v_selected_id text;
  v_selected_ids text[];
  v_expected_ids text[];
  v_text text;
  v_case_sensitive boolean;
  v_norm text;
  v_ordered_ids text[];
  v_pairs jsonb;
  v_pair_val text;
  v_ao record;
  v_sel jsonb;
  v_region_id text;
  v_x double precision;
  v_y double precision;
  v_target_json jsonb;
  v_tx double precision;
  v_ty double precision;
  v_radius double precision;
  v_answers jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  v_answers := coalesce(p_answers, '{}'::jsonb);
  IF jsonb_typeof(v_answers) <> 'object' THEN
    RAISE EXCEPTION 'invalid_answers_payload' USING ERRCODE = '22023';
  END IF;

  SELECT qz.*, c.published
  INTO v_quiz
  FROM public.quizzes qz
  JOIN public.courses c ON c.id = qz.course_id
  WHERE qz.id = p_quiz_id;

  IF NOT FOUND OR (NOT v_quiz.published AND NOT public.is_content_manager(v_uid)) THEN
    RAISE EXCEPTION 'quiz_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_quiz.course_id
  ) THEN
    RAISE EXCEPTION 'not_enrolled' USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer INTO v_question_count
  FROM public.questions q
  WHERE q.quiz_id = p_quiz_id;

  IF v_question_count = 0 THEN
    RAISE EXCEPTION 'quiz_empty' USING ERRCODE = 'P0001';
  END IF;

  v_attempt_id := gen_random_uuid();
  v_client_attempt_id := 'web-legacy-' || v_attempt_id::text;
  v_request_hash := encode(sha256(convert_to(p_quiz_id || ':' || v_answers::text, 'UTF8')), 'hex');

  INSERT INTO public.quiz_attempts (
    id,
    profile_id,
    quiz_id,
    lesson_id,
    quiz_version,
    client_attempt_id,
    request_hash,
    status,
    started_at
  )
  VALUES (
    v_attempt_id,
    v_uid,
    p_quiz_id,
    v_quiz.lesson_id,
    v_quiz.quiz_version,
    v_client_attempt_id,
    v_request_hash,
    'in_progress',
    v_now
  );

  FOR v_q IN
    SELECT * FROM public.questions q
    WHERE q.quiz_id = p_quiz_id
    ORDER BY q.position ASC
  LOOP
    v_raw := coalesce(v_answers -> v_q.id, 'null'::jsonb);
    v_is_correct := false;

    v_q_type := CASE v_q.type
      WHEN 'multi' THEN 'multiple'
      WHEN 'truefalse' THEN 'boolean'
      ELSE v_q.type
    END;

    IF v_q_type IN ('single', 'boolean') THEN
      IF jsonb_typeof(v_raw) = 'object' THEN
        v_selected_id := v_raw ->> 'selectedOptionId';
      ELSIF jsonb_typeof(v_raw) = 'string' THEN
        v_selected_id := v_raw #>> '{}';
      ELSE
        v_selected_id := NULL;
      END IF;

      IF nullif(v_selected_id, '') IS NOT NULL THEN
        SELECT coalesce(ao.is_correct, false) INTO v_is_correct
        FROM public.answer_options ao
        WHERE ao.id = v_selected_id AND ao.question_id = v_q.id;
        v_is_correct := coalesce(v_is_correct, false);
      END IF;

    ELSIF v_q_type = 'multiple' THEN
      v_sel := CASE
        WHEN jsonb_typeof(v_raw) = 'object' AND jsonb_typeof(v_raw -> 'selectedOptionIds') = 'array'
          THEN v_raw -> 'selectedOptionIds'
        WHEN jsonb_typeof(v_raw) = 'array'
          THEN v_raw
        ELSE '[]'::jsonb
      END;

      SELECT array_agg(DISTINCT elem)
      INTO v_selected_ids
      FROM jsonb_array_elements_text(v_sel) AS elem;

      SELECT array_agg(ao.id ORDER BY ao.id)
      INTO v_expected_ids
      FROM public.answer_options ao
      WHERE ao.question_id = v_q.id AND ao.is_correct = true;

      IF v_selected_ids IS NOT NULL AND v_expected_ids IS NOT NULL THEN
        SELECT array_agg(sid ORDER BY sid)
        INTO v_selected_ids
        FROM unnest(v_selected_ids) AS sid;
        v_is_correct := (v_selected_ids IS NOT DISTINCT FROM v_expected_ids);
      END IF;

    ELSIF v_q_type = 'fill' THEN
      IF jsonb_typeof(v_raw) = 'object' AND jsonb_typeof(v_raw -> 'text') = 'string' THEN
        v_text := v_raw ->> 'text';
      ELSIF jsonb_typeof(v_raw) = 'string' THEN
        v_text := v_raw #>> '{}';
      ELSE
        v_text := '';
      END IF;

      v_case_sensitive := coalesce((v_q.payload_json ->> 'caseSensitive')::boolean, false);
      v_norm := public.normalize_tr_answer(v_text, v_case_sensitive);
      v_is_correct := (
        v_norm <> ''
        AND char_length(v_text) <= coalesce((v_q.payload_json ->> 'maxLength')::integer, 500)
        AND EXISTS (
          SELECT 1 FROM public.answer_options ao
          WHERE ao.question_id = v_q.id
            AND ao.is_correct = true
            AND public.normalize_tr_answer(ao.label, v_case_sensitive) = v_norm
        )
      );

    ELSIF v_q_type = 'ordering' THEN
      v_sel := CASE
        WHEN jsonb_typeof(v_raw) = 'object' AND jsonb_typeof(v_raw -> 'orderedOptionIds') = 'array'
          THEN v_raw -> 'orderedOptionIds'
        WHEN jsonb_typeof(v_raw) = 'array'
          THEN v_raw
        ELSE '[]'::jsonb
      END;

      SELECT array_agg(elem)
      INTO v_ordered_ids
      FROM jsonb_array_elements_text(v_sel) AS elem;

      SELECT array_agg(ao.id ORDER BY coalesce(nullif(ao.match_key, '')::integer, ao.position), ao.position)
      INTO v_expected_ids
      FROM public.answer_options ao
      WHERE ao.question_id = v_q.id;

      v_is_correct := (
        v_ordered_ids IS NOT NULL
        AND v_expected_ids IS NOT NULL
        AND v_ordered_ids = v_expected_ids
      );

    ELSIF v_q_type = 'matching' THEN
      v_pairs := CASE
        WHEN jsonb_typeof(v_raw) = 'object' AND jsonb_typeof(v_raw -> 'pairs') = 'object'
          THEN v_raw -> 'pairs'
        WHEN jsonb_typeof(v_raw) = 'object'
          THEN v_raw
        ELSE '{}'::jsonb
      END;

      v_is_correct := true;
      FOR v_ao IN
        SELECT * FROM public.answer_options ao WHERE ao.question_id = v_q.id
      LOOP
        IF NOT (v_pairs ? v_ao.id) THEN
          v_is_correct := false;
        ELSE
          v_pair_val := v_pairs ->> v_ao.id;
          IF v_pair_val IS DISTINCT FROM v_ao.match_key THEN
            v_is_correct := false;
          END IF;
        END IF;
      END LOOP;

    ELSIF v_q_type = 'image' THEN
      IF coalesce(v_q.payload_json ->> 'selectionMode', 'region') = 'region' THEN
        v_region_id := CASE
          WHEN jsonb_typeof(v_raw) = 'object' AND jsonb_typeof(v_raw -> 'selection') = 'object'
            THEN v_raw -> 'selection' ->> 'regionId'
          WHEN jsonb_typeof(v_raw) = 'string'
            THEN v_raw #>> '{}'
          ELSE NULL
        END;

        IF nullif(v_region_id, '') IS NOT NULL THEN
          v_is_correct := EXISTS (
            SELECT 1 FROM public.answer_options ao
            WHERE ao.question_id = v_q.id
              AND ao.is_correct = true
              AND ao.match_key = v_region_id
          );
        END IF;
      ELSIF jsonb_typeof(v_raw) = 'object' AND jsonb_typeof(v_raw -> 'selection') = 'object' THEN
        v_sel := v_raw -> 'selection';
        IF jsonb_typeof(v_sel -> 'xNorm') = 'number' AND jsonb_typeof(v_sel -> 'yNorm') = 'number' THEN
          v_x := (v_sel ->> 'xNorm')::double precision;
          v_y := (v_sel ->> 'yNorm')::double precision;
          FOR v_ao IN
            SELECT * FROM public.answer_options ao
            WHERE ao.question_id = v_q.id AND ao.is_correct = true
          LOOP
            v_target_json := v_ao.match_key::jsonb;
            v_tx := (v_target_json ->> 'xNorm')::double precision;
            v_ty := (v_target_json ->> 'yNorm')::double precision;
            v_radius := coalesce((v_target_json ->> 'radiusNorm')::double precision, 0.08);
            IF sqrt(power(v_x - v_tx, 2) + power(v_y - v_ty, 2)) <= v_radius THEN
              v_is_correct := true;
            END IF;
          END LOOP;
        END IF;
      END IF;
    END IF;

    v_is_correct := coalesce(v_is_correct, false);
    v_points_awarded := CASE WHEN v_is_correct THEN v_q.points ELSE 0 END;
    v_max_score := v_max_score + v_q.points;
    v_score := v_score + v_points_awarded;

    INSERT INTO public.quiz_answers (
      attempt_id, question_id, response_json, is_correct, points_awarded
    )
    VALUES (
      v_attempt_id, v_q.id, v_raw, v_is_correct, v_points_awarded
    );

    v_results := v_results || jsonb_build_array(
      jsonb_build_object(
        'question_id', v_q.id,
        'correct', v_is_correct,
        'points', v_points_awarded,
        'explanation', v_q.explanation
      )
    );

    v_outcomes := v_outcomes || jsonb_build_array(
      jsonb_build_object(
        'questionId', v_q.id,
        'correct', v_is_correct,
        'pointsAwarded', v_points_awarded,
        'maxPoints', v_q.points,
        'explanation', v_q.explanation
      )
    );
  END LOOP;

  IF v_max_score > 0 THEN
    v_percent := least(100, round((v_score::numeric / v_max_score::numeric) * 100)::integer);
  END IF;
  v_passed := (v_percent >= v_quiz.pass_percent);

  UPDATE public.quiz_attempts
  SET
    status = 'completed',
    score = v_score,
    max_score = v_max_score,
    percent = v_percent,
    passed = v_passed,
    completed_at = v_now
  WHERE id = v_attempt_id;

  IF v_passed AND v_quiz.xp_reward > 0 THEN
    v_xp_awarded := public.award_xp(
      v_uid,
      'quiz:' || p_quiz_id || ':passed:v1',
      v_quiz.xp_reward,
      'Sınav geçildi: ' || v_quiz.title,
      v_quiz.course_id
    );
  END IF;

  SELECT coalesce(nullif(up.tz, ''), 'Europe/Istanbul')
  INTO v_tz
  FROM public.user_preferences up
  WHERE up.profile_id = v_uid;

  v_today := (v_now AT TIME ZONE coalesce(v_tz, 'Europe/Istanbul'))::date;

  PERFORM public.record_activity(
    v_uid,
    v_today,
    1,
    0,
    v_xp_awarded,
    v_quiz.course_id,
    v_quiz.lesson_id,
    'quiz_attempt'
  );

  IF v_passed AND v_quiz.lesson_id IS NOT NULL THEN
    PERFORM public.internal_complete_lesson(v_uid, v_quiz.lesson_id, true);
    v_lesson_completed := true;
  ELSE
    PERFORM public.sync_missions(v_uid);
    PERFORM public.sync_achievements(v_uid);
  END IF;

  INSERT INTO public.quiz_receipts (
    attempt_id,
    profile_id,
    quiz_id,
    quiz_version,
    client_attempt_id,
    request_hash,
    score,
    max_score,
    percent,
    pass_percent,
    passed,
    xp_awarded,
    lesson_completed,
    outcomes_json,
    verified_at
  )
  VALUES (
    v_attempt_id,
    v_uid,
    p_quiz_id,
    v_quiz.quiz_version,
    v_client_attempt_id,
    v_request_hash,
    v_score,
    v_max_score,
    v_percent,
    v_quiz.pass_percent,
    v_passed,
    v_xp_awarded,
    v_lesson_completed,
    v_outcomes,
    v_now
  );

  RETURN jsonb_build_object(
    'attempt_id', v_attempt_id,
    'quiz_id', p_quiz_id,
    'score', v_score,
    'max_score', v_max_score,
    'percent', v_percent,
    'passed', v_passed,
    'pass_percent', v_quiz.pass_percent,
    'xp_awarded', v_xp_awarded,
    'results', v_results
  );
END;
$$;

-- Strict EXECUTE grants
REVOKE ALL ON FUNCTION public.complete_lesson(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_study_minutes(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_quiz(text, jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.complete_lesson(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_study_minutes(integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_quiz(text, jsonb) TO authenticated, service_role;

COMMIT;
