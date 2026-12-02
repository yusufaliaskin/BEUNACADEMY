-- 0008_v5_quiz_achievement_sync_and_lesson_start_v2.sql
-- Beun Academy — V5 Additive Transaction Ordering & Idempotent Lesson Start v2
-- Preserves 0001..0007 untouched; 100% additive and idempotent.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Fix #5: Insert quiz_receipts BEFORE internal_complete_lesson / sync_missions /
--    sync_achievements in submit_quiz_verified and legacy submit_quiz so
--    quizzes_passed achievements (e.g. ach-quiz-master) and quiz missions
--    unlock atomically inside the same transaction.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_quiz_verified(
  p_quiz_id text,
  p_quiz_version integer,
  p_client_attempt_id text,
  p_request_hash text,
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
  v_published boolean := false;
  v_question_count integer := 0;
  v_attempt_id uuid;
  v_existing_attempt record;
  v_stored_receipt public.quiz_receipts;
  v_q record;
  v_ans jsonb;
  v_ans_type text;
  v_q_type text;
  v_is_correct boolean;
  v_points_awarded integer;
  v_score integer := 0;
  v_max_score integer := 0;
  v_percent integer := 0;
  v_passed boolean := false;
  v_xp_awarded integer := 0;
  v_lesson_completed boolean := false;
  v_outcomes jsonb := '[]'::jsonb;
  v_now timestamptz := now();
  v_tz text := 'Europe/Istanbul';
  v_today date;
  v_selected_id text;
  v_selected_ids text[];
  v_expected_ids text[];
  v_min_sel integer;
  v_max_sel integer;
  v_text text;
  v_case_sensitive boolean;
  v_norm text;
  v_ordered_ids text[];
  v_pairs jsonb;
  v_pair_key text;
  v_pair_val text;
  v_match_opts text[];
  v_sel jsonb;
  v_sel_kind text;
  v_region_id text;
  v_x double precision;
  v_y double precision;
  v_target_json jsonb;
  v_tx double precision;
  v_ty double precision;
  v_radius double precision;
  v_expected_q_count integer := 0;
  v_provided_q_count integer := 0;
  v_ao record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF nullif(btrim(coalesce(p_client_attempt_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_client_attempt_id' USING ERRCODE = '22023';
  END IF;

  IF nullif(btrim(coalesce(p_request_hash, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_request_hash' USING ERRCODE = '22023';
  END IF;

  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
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

  IF p_quiz_version IS DISTINCT FROM v_quiz.quiz_version THEN
    RAISE EXCEPTION 'quiz_version_mismatch' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer INTO v_question_count
  FROM public.questions q
  WHERE q.quiz_id = p_quiz_id;

  IF v_question_count = 0 THEN
    RAISE EXCEPTION 'quiz_empty' USING ERRCODE = 'P0001';
  END IF;

  -- Advisory transaction lock + UNIQUE(profile_id, client_attempt_id) atomic claim
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_client_attempt_id, 0));

  INSERT INTO public.quiz_attempts (
    profile_id,
    quiz_id,
    lesson_id,
    quiz_version,
    client_attempt_id,
    request_hash,
    status
  )
  VALUES (
    v_uid,
    p_quiz_id,
    v_quiz.lesson_id,
    p_quiz_version,
    p_client_attempt_id,
    p_request_hash,
    'in_progress'
  )
  ON CONFLICT (profile_id, client_attempt_id) DO NOTHING
  RETURNING id INTO v_attempt_id;

  IF v_attempt_id IS NULL THEN
    SELECT * INTO v_existing_attempt
    FROM public.quiz_attempts qa
    WHERE qa.profile_id = v_uid AND qa.client_attempt_id = p_client_attempt_id;

    IF v_existing_attempt.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'attempt_payload_conflict' USING ERRCODE = '23505';
    END IF;

    IF v_existing_attempt.status = 'in_progress' THEN
      RETURN jsonb_build_object(
        'status', 'PENDING_REMOTE',
        'clientAttemptId', p_client_attempt_id,
        'reason', 'attempt_in_progress'
      );
    END IF;

    IF v_existing_attempt.status = 'completed' THEN
      SELECT * INTO v_stored_receipt
      FROM public.quiz_receipts qr
      WHERE qr.profile_id = v_uid AND qr.client_attempt_id = p_client_attempt_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'receipt_not_found' USING ERRCODE = 'P0002';
      END IF;

      RETURN jsonb_build_object(
        'status', 'VERIFIED',
        'receipt', jsonb_build_object(
          'attemptId', v_stored_receipt.attempt_id,
          'clientAttemptId', v_stored_receipt.client_attempt_id,
          'accountId', v_stored_receipt.profile_id,
          'quizId', v_stored_receipt.quiz_id,
          'quizVersion', v_stored_receipt.quiz_version,
          'requestHash', v_stored_receipt.request_hash,
          'score', v_stored_receipt.score,
          'maxScore', v_stored_receipt.max_score,
          'percent', v_stored_receipt.percent,
          'passPercent', v_stored_receipt.pass_percent,
          'passed', v_stored_receipt.passed,
          'xpAwarded', v_stored_receipt.xp_awarded,
          'lessonCompleted', v_stored_receipt.lesson_completed,
          'verifiedAt', v_stored_receipt.verified_at,
          'outcomes', v_stored_receipt.outcomes_json
        )
      );
    END IF;
  END IF;

  -- Reject unknown question keys
  SELECT count(*)::integer INTO v_provided_q_count
  FROM jsonb_object_keys(p_answers) AS k;

  SELECT count(*)::integer INTO v_expected_q_count
  FROM jsonb_object_keys(p_answers) AS k
  JOIN public.questions q ON q.id = k AND q.quiz_id = p_quiz_id;

  IF v_provided_q_count <> v_expected_q_count THEN
    RAISE EXCEPTION 'unknown_question_id' USING ERRCODE = '22023';
  END IF;

  -- Grade all 7 canonical types server-side
  FOR v_q IN
    SELECT * FROM public.questions q
    WHERE q.quiz_id = p_quiz_id
    ORDER BY q.position ASC
  LOOP
    IF NOT (p_answers ? v_q.id) THEN
      RAISE EXCEPTION 'missing_question_answer' USING ERRCODE = '22023';
    END IF;

    v_ans := p_answers -> v_q.id;
    IF jsonb_typeof(v_ans) <> 'object' THEN
      RAISE EXCEPTION 'invalid_answer_shape' USING ERRCODE = '22023';
    END IF;

    v_q_type := CASE v_q.type
      WHEN 'multi' THEN 'multiple'
      WHEN 'truefalse' THEN 'boolean'
      ELSE v_q.type
    END;

    v_ans_type := CASE coalesce(v_ans ->> 'type', '')
      WHEN 'multi' THEN 'multiple'
      WHEN 'truefalse' THEN 'boolean'
      ELSE coalesce(v_ans ->> 'type', '')
    END;

    IF v_ans_type <> v_q_type THEN
      RAISE EXCEPTION 'answer_type_mismatch' USING ERRCODE = '22023';
    END IF;

    v_is_correct := false;

    IF v_q_type IN ('single', 'boolean') THEN
      v_selected_id := v_ans ->> 'selectedOptionId';
      IF nullif(v_selected_id, '') IS NULL THEN
        RAISE EXCEPTION 'invalid_option_id' USING ERRCODE = '22023';
      END IF;

      SELECT ao.is_correct INTO v_is_correct
      FROM public.answer_options ao
      WHERE ao.id = v_selected_id AND ao.question_id = v_q.id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'invalid_option_id' USING ERRCODE = '22023';
      END IF;

    ELSIF v_q_type = 'multiple' THEN
      IF jsonb_typeof(v_ans -> 'selectedOptionIds') <> 'array' THEN
        RAISE EXCEPTION 'invalid_multiple_selection' USING ERRCODE = '22023';
      END IF;

      SELECT array_agg(DISTINCT elem)
      INTO v_selected_ids
      FROM jsonb_array_elements_text(v_ans -> 'selectedOptionIds') AS elem;

      IF v_selected_ids IS NULL
        OR array_length(v_selected_ids, 1) IS NULL
        OR array_length(v_selected_ids, 1) <> jsonb_array_length(v_ans -> 'selectedOptionIds') THEN
        RAISE EXCEPTION 'invalid_multiple_selection' USING ERRCODE = '22023';
      END IF;

      v_min_sel := coalesce((v_q.payload_json ->> 'minSelections')::integer, 1);
      v_max_sel := coalesce((v_q.payload_json ->> 'maxSelections')::integer, 100);
      IF array_length(v_selected_ids, 1) < v_min_sel OR array_length(v_selected_ids, 1) > v_max_sel THEN
        RAISE EXCEPTION 'invalid_multiple_selection_bounds' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM unnest(v_selected_ids) AS sid
        WHERE NOT EXISTS (
          SELECT 1 FROM public.answer_options ao WHERE ao.id = sid AND ao.question_id = v_q.id
        )
      ) THEN
        RAISE EXCEPTION 'invalid_option_id' USING ERRCODE = '22023';
      END IF;

      SELECT array_agg(ao.id ORDER BY ao.id)
      INTO v_expected_ids
      FROM public.answer_options ao
      WHERE ao.question_id = v_q.id AND ao.is_correct = true;

      SELECT array_agg(sid ORDER BY sid)
      INTO v_selected_ids
      FROM unnest(v_selected_ids) AS sid;

      v_is_correct := (v_selected_ids IS NOT DISTINCT FROM v_expected_ids);

    ELSIF v_q_type = 'fill' THEN
      IF jsonb_typeof(v_ans -> 'text') <> 'string' THEN
        RAISE EXCEPTION 'invalid_fill_text' USING ERRCODE = '22023';
      END IF;

      v_text := v_ans ->> 'text';
      IF char_length(v_text) > coalesce((v_q.payload_json ->> 'maxLength')::integer, 500) THEN
        RAISE EXCEPTION 'fill_text_too_long' USING ERRCODE = '22023';
      END IF;

      v_case_sensitive := coalesce((v_q.payload_json ->> 'caseSensitive')::boolean, false);
      v_norm := public.normalize_tr_answer(v_text, v_case_sensitive);

      v_is_correct := (
        v_norm <> ''
        AND EXISTS (
          SELECT 1 FROM public.answer_options ao
          WHERE ao.question_id = v_q.id
            AND ao.is_correct = true
            AND public.normalize_tr_answer(ao.label, v_case_sensitive) = v_norm
        )
      );

    ELSIF v_q_type = 'ordering' THEN
      IF jsonb_typeof(v_ans -> 'orderedOptionIds') <> 'array' THEN
        RAISE EXCEPTION 'invalid_ordering_permutation' USING ERRCODE = '22023';
      END IF;

      SELECT array_agg(elem)
      INTO v_ordered_ids
      FROM jsonb_array_elements_text(v_ans -> 'orderedOptionIds') AS elem;

      SELECT array_agg(ao.id ORDER BY coalesce(nullif(ao.match_key, '')::integer, ao.position), ao.position)
      INTO v_expected_ids
      FROM public.answer_options ao
      WHERE ao.question_id = v_q.id;

      IF v_ordered_ids IS NULL
        OR v_expected_ids IS NULL
        OR array_length(v_ordered_ids, 1) <> array_length(v_expected_ids, 1)
        OR (SELECT count(DISTINCT x) FROM unnest(v_ordered_ids) AS x) <> array_length(v_expected_ids, 1)
        OR EXISTS (
          SELECT 1 FROM unnest(v_ordered_ids) AS oid
          WHERE NOT EXISTS (
            SELECT 1 FROM public.answer_options ao WHERE ao.id = oid AND ao.question_id = v_q.id
          )
        ) THEN
        RAISE EXCEPTION 'invalid_ordering_permutation' USING ERRCODE = '22023';
      END IF;

      v_is_correct := (v_ordered_ids = v_expected_ids);

    ELSIF v_q_type = 'matching' THEN
      v_pairs := v_ans -> 'pairs';
      IF jsonb_typeof(v_pairs) <> 'object' THEN
        RAISE EXCEPTION 'invalid_matching_pairs' USING ERRCODE = '22023';
      END IF;

      SELECT array_agg(elem)
      INTO v_match_opts
      FROM jsonb_array_elements_text(coalesce(v_q.payload_json -> 'matchOptions', '[]'::jsonb)) AS elem;

      v_is_correct := true;
      FOR v_ao IN
        SELECT * FROM public.answer_options ao WHERE ao.question_id = v_q.id
      LOOP
        IF NOT (v_pairs ? v_ao.id) THEN
          RAISE EXCEPTION 'invalid_matching_pairs' USING ERRCODE = '22023';
        END IF;

        v_pair_val := v_pairs ->> v_ao.id;
        IF v_match_opts IS NOT NULL AND NOT (v_pair_val = ANY (v_match_opts)) THEN
          RAISE EXCEPTION 'invalid_matching_target' USING ERRCODE = '22023';
        END IF;

        IF v_pair_val IS DISTINCT FROM v_ao.match_key THEN
          v_is_correct := false;
        END IF;
      END LOOP;

    ELSIF v_q_type = 'image' THEN
      v_sel := v_ans -> 'selection';
      IF jsonb_typeof(v_sel) <> 'object' THEN
        RAISE EXCEPTION 'invalid_image_selection' USING ERRCODE = '22023';
      END IF;

      v_sel_kind := coalesce(v_sel ->> 'kind', '');
      IF coalesce(v_q.payload_json ->> 'selectionMode', 'region') = 'region' THEN
        v_region_id := v_sel ->> 'regionId';
        IF v_sel_kind <> 'region' OR nullif(v_region_id, '') IS NULL THEN
          RAISE EXCEPTION 'invalid_image_region' USING ERRCODE = '22023';
        END IF;

        IF NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements(coalesce(v_q.payload_json -> 'regions', '[]'::jsonb)) AS reg
          WHERE reg ->> 'regionId' = v_region_id
        ) THEN
          RAISE EXCEPTION 'invalid_image_region' USING ERRCODE = '22023';
        END IF;

        v_is_correct := EXISTS (
          SELECT 1 FROM public.answer_options ao
          WHERE ao.question_id = v_q.id
            AND ao.is_correct = true
            AND ao.match_key = v_region_id
        );
      ELSE
        IF v_sel_kind <> 'point'
          OR jsonb_typeof(v_sel -> 'xNorm') <> 'number'
          OR jsonb_typeof(v_sel -> 'yNorm') <> 'number' THEN
          RAISE EXCEPTION 'invalid_image_point' USING ERRCODE = '22023';
        END IF;

        v_x := (v_sel ->> 'xNorm')::double precision;
        v_y := (v_sel ->> 'yNorm')::double precision;
        IF v_x < 0 OR v_x > 1 OR v_y < 0 OR v_y > 1 THEN
          RAISE EXCEPTION 'invalid_image_point_bounds' USING ERRCODE = '22023';
        END IF;

        v_is_correct := false;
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

    v_points_awarded := CASE WHEN v_is_correct THEN v_q.points ELSE 0 END;
    v_max_score := v_max_score + v_q.points;
    v_score := v_score + v_points_awarded;

    INSERT INTO public.quiz_answers (
      attempt_id, question_id, response_json, is_correct, points_awarded
    )
    VALUES (
      v_attempt_id, v_q.id, v_ans, v_is_correct, v_points_awarded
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

  v_lesson_completed := (v_passed AND v_quiz.lesson_id IS NOT NULL);

  -- Write receipt BEFORE internal_complete_lesson / sync_missions / sync_achievements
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
    p_quiz_version,
    p_client_attempt_id,
    p_request_hash,
    v_score,
    v_max_score,
    v_percent,
    v_quiz.pass_percent,
    v_passed,
    v_xp_awarded,
    v_lesson_completed,
    v_outcomes,
    v_now
  )
  RETURNING * INTO v_stored_receipt;

  IF v_lesson_completed THEN
    PERFORM public.internal_complete_lesson(v_uid, v_quiz.lesson_id, true);
  ELSE
    PERFORM public.sync_missions(v_uid);
    PERFORM public.sync_achievements(v_uid);
  END IF;

  RETURN jsonb_build_object(
    'status', 'VERIFIED',
    'receipt', jsonb_build_object(
      'attemptId', v_stored_receipt.attempt_id,
      'clientAttemptId', v_stored_receipt.client_attempt_id,
      'accountId', v_stored_receipt.profile_id,
      'quizId', v_stored_receipt.quiz_id,
      'quizVersion', v_stored_receipt.quiz_version,
      'requestHash', v_stored_receipt.request_hash,
      'score', v_stored_receipt.score,
      'maxScore', v_stored_receipt.max_score,
      'percent', v_stored_receipt.percent,
      'passPercent', v_stored_receipt.pass_percent,
      'passed', v_stored_receipt.passed,
      'xpAwarded', v_stored_receipt.xp_awarded,
      'lessonCompleted', v_stored_receipt.lesson_completed,
      'verifiedAt', v_stored_receipt.verified_at,
      'outcomes', v_stored_receipt.outcomes_json
    )
  );
END;
$$;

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

  v_lesson_completed := (v_passed AND v_quiz.lesson_id IS NOT NULL);

  -- Write receipt BEFORE internal_complete_lesson / sync_missions / sync_achievements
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

  IF v_lesson_completed THEN
    PERFORM public.internal_complete_lesson(v_uid, v_quiz.lesson_id, true);
  ELSE
    PERFORM public.sync_missions(v_uid);
    PERFORM public.sync_achievements(v_uid);
  END IF;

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

-- ---------------------------------------------------------------------------
-- 2. Fix #2: Idempotent mark_lesson_started_v2 returning public.lesson_progress
--    (preserves legacy mark_lesson_started(text) untouched for AXON Academy Web)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mark_lesson_started_v2(
  p_lesson_id text,
  p_operation_id text
)
RETURNS public.lesson_progress
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course_id text;
  v_published boolean;
  v_req_hash text;
  v_existing_op public.operation_idempotency;
  v_progress public.lesson_progress;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF nullif(btrim(coalesce(p_lesson_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_lesson_id' USING ERRCODE = '22023';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_operation_id' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(sha256(convert_to('lesson_start:' || p_lesson_id, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':op:' || p_operation_id, 0));

  SELECT * INTO v_existing_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_existing_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v_progress
    FROM public.lesson_progress lp
    WHERE lp.profile_id = v_uid AND lp.lesson_id = p_lesson_id;
    IF FOUND THEN
      RETURN v_progress;
    END IF;
  END IF;

  SELECT cm.course_id, c.published
  INTO v_course_id, v_published
  FROM public.lessons l
  JOIN public.course_modules cm ON cm.id = l.module_id
  JOIN public.courses c ON c.id = cm.course_id
  WHERE l.id = p_lesson_id;

  IF NOT FOUND OR (NOT v_published AND NOT public.is_content_manager(v_uid)) THEN
    RAISE EXCEPTION 'lesson_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_course_id
  ) THEN
    RAISE EXCEPTION 'not_enrolled' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.lesson_progress (
    profile_id,
    lesson_id,
    course_id,
    status,
    operation_id,
    started_at
  )
  VALUES (
    v_uid,
    p_lesson_id,
    v_course_id,
    'in_progress',
    p_operation_id,
    now()
  )
  ON CONFLICT (profile_id, lesson_id)
  DO UPDATE SET
    status = CASE
      WHEN public.lesson_progress.status = 'completed' THEN 'completed'
      ELSE 'in_progress'
    END,
    operation_id = EXCLUDED.operation_id,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    revision = public.lesson_progress.revision + 1,
    updated_at = now()
  RETURNING * INTO v_progress;

  INSERT INTO public.operation_idempotency (
    profile_id, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, p_operation_id, 'lesson_start', v_req_hash, 'completed', to_jsonb(v_progress)
  )
  ON CONFLICT (profile_id, operation_id)
  DO UPDATE SET status = 'completed', response_json = EXCLUDED.response_json, updated_at = now();

  RETURN v_progress;
END;
$$;

-- Strict EXECUTE grants
REVOKE ALL ON FUNCTION public.submit_quiz_verified(text, integer, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_quiz(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_lesson_started_v2(text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.submit_quiz_verified(text, integer, text, text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_quiz(text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_lesson_started_v2(text, text) TO authenticated, service_role;

COMMIT;
