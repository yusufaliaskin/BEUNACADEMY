-- 0006_quiz_receipts_and_atomic_rpcs.sql
-- Beun Academy — D2: Atomic 7-Type Quiz Verification, Receipts, XP Ledger & Idempotent v2 RPCs

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Turkish Answer Normalization (tr-nfc-v1)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_tr_answer(
  p_text text,
  p_case_sensitive boolean DEFAULT false
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN coalesce(p_case_sensitive, false) THEN
      regexp_replace(btrim(normalize(coalesce(p_text, ''), NFC)), '\s+', ' ', 'g')
    ELSE
      regexp_replace(
        btrim(
          lower(
            translate(
              normalize(coalesce(p_text, ''), NFC),
              U&'\0130I',
              U&'i\0131'
            )
          )
        ),
        '\s+',
        ' ',
        'g'
      )
  END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Internal Server-Authoritative Gamification & Progress Helpers
--    (REVOKE ALL FROM PUBLIC, anon, authenticated)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.award_xp(
  p_profile uuid,
  p_event_key text,
  p_amount integer,
  p_reason text DEFAULT NULL,
  p_course_id text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_awarded integer := 0;
  v_total_xp integer := 0;
  v_level integer := 1;
  v_title text := 'Başlangıç';
BEGIN
  IF p_profile IS NULL OR nullif(btrim(coalesce(p_event_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_xp_award_args' USING ERRCODE = '22023';
  END IF;

  IF coalesce(p_amount, 0) <= 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.xp_transactions (profile_id, event_key, amount, reason, course_id)
  VALUES (p_profile, p_event_key, p_amount, p_reason, p_course_id)
  ON CONFLICT (profile_id, event_key) DO NOTHING
  RETURNING amount INTO v_awarded;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT coalesce(sum(xt.amount), 0)::integer
  INTO v_total_xp
  FROM public.xp_transactions xt
  WHERE xt.profile_id = p_profile;

  v_level := greatest(1, floor(v_total_xp / 100.0)::integer + 1);
  v_title := CASE
    WHEN v_level >= 10 THEN 'Usta'
    WHEN v_level >= 5 THEN 'Uzman'
    WHEN v_level >= 2 THEN 'Gelişen'
    ELSE 'Başlangıç'
  END;

  INSERT INTO public.user_levels (profile_id, level, total_xp, title, updated_at)
  VALUES (p_profile, v_level, v_total_xp, v_title, now())
  ON CONFLICT (profile_id)
  DO UPDATE SET
    level = EXCLUDED.level,
    total_xp = EXCLUDED.total_xp,
    title = EXCLUDED.title,
    updated_at = now();

  RETURN v_awarded;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_activity(
  p_profile uuid,
  p_day date,
  p_minutes integer,
  p_lessons integer,
  p_xp integer,
  p_course_id text DEFAULT NULL,
  p_lesson_id text DEFAULT NULL,
  p_type text DEFAULT 'study'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_tz text := 'Europe/Istanbul';
  v_goal integer := 15;
BEGIN
  IF p_profile IS NULL THEN
    RETURN;
  END IF;

  SELECT
    coalesce(nullif(up.tz, ''), 'Europe/Istanbul'),
    coalesce(up.daily_goal_minutes, 15)
  INTO v_tz, v_goal
  FROM public.user_preferences up
  WHERE up.profile_id = p_profile;

  INSERT INTO public.learning_activity (
    profile_id, course_id, lesson_id, type, minutes, xp, day, tz
  )
  VALUES (
    p_profile,
    p_course_id,
    p_lesson_id,
    coalesce(nullif(p_type, ''), 'study'),
    greatest(0, coalesce(p_minutes, 0)),
    greatest(0, coalesce(p_xp, 0)),
    p_day,
    coalesce(v_tz, 'Europe/Istanbul')
  );

  INSERT INTO public.streak_days (
    profile_id, day, minutes, lessons_completed, xp_earned, goal_met, tz
  )
  VALUES (
    p_profile,
    p_day,
    greatest(0, coalesce(p_minutes, 0)),
    greatest(0, coalesce(p_lessons, 0)),
    greatest(0, coalesce(p_xp, 0)),
    (greatest(0, coalesce(p_minutes, 0)) >= v_goal OR greatest(0, coalesce(p_lessons, 0)) >= 1),
    coalesce(v_tz, 'Europe/Istanbul')
  )
  ON CONFLICT (profile_id, day)
  DO UPDATE SET
    minutes = public.streak_days.minutes + EXCLUDED.minutes,
    lessons_completed = public.streak_days.lessons_completed + EXCLUDED.lessons_completed,
    xp_earned = public.streak_days.xp_earned + EXCLUDED.xp_earned,
    goal_met = (
      public.streak_days.goal_met
      OR (public.streak_days.minutes + EXCLUDED.minutes) >= v_goal
      OR (public.streak_days.lessons_completed + EXCLUDED.lessons_completed) >= 1
    ),
    tz = EXCLUDED.tz,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.recalc_course_progress(
  p_profile uuid,
  p_course_id text,
  p_last_lesson text DEFAULT NULL
)
RETURNS public.course_progress
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_total_modules integer := 0;
  v_completed_modules integer := 0;
  v_total_lessons integer := 0;
  v_completed_lessons integer := 0;
  v_percent integer := 0;
  v_completed_at timestamptz := NULL;
  v_row public.course_progress;
BEGIN
  WITH module_stats AS (
    SELECT
      cm.id AS module_id,
      count(l.id) AS lesson_cnt,
      count(l.id) FILTER (WHERE lp.status = 'completed') AS done_cnt
    FROM public.course_modules cm
    LEFT JOIN public.lessons l ON l.module_id = cm.id
    LEFT JOIN public.lesson_progress lp
      ON lp.lesson_id = l.id AND lp.profile_id = p_profile
    WHERE cm.course_id = p_course_id
    GROUP BY cm.id
  )
  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE lesson_cnt > 0 AND done_cnt = lesson_cnt)::integer,
    coalesce(sum(lesson_cnt), 0)::integer,
    coalesce(sum(done_cnt), 0)::integer
  INTO v_total_modules, v_completed_modules, v_total_lessons, v_completed_lessons
  FROM module_stats;

  IF v_total_lessons > 0 THEN
    v_percent := least(100, round((v_completed_lessons::numeric / v_total_lessons::numeric) * 100)::integer);
  END IF;

  IF v_total_lessons > 0 AND v_completed_lessons >= v_total_lessons THEN
    v_completed_at := now();
  END IF;

  INSERT INTO public.course_progress (
    profile_id,
    course_id,
    percent,
    completed_lessons,
    total_lessons,
    completed_modules,
    total_modules,
    last_lesson_id,
    last_activity_at,
    completed_at
  )
  VALUES (
    p_profile,
    p_course_id,
    v_percent,
    v_completed_lessons,
    v_total_lessons,
    v_completed_modules,
    v_total_modules,
    p_last_lesson,
    now(),
    v_completed_at
  )
  ON CONFLICT (profile_id, course_id)
  DO UPDATE SET
    percent = EXCLUDED.percent,
    completed_lessons = EXCLUDED.completed_lessons,
    total_lessons = EXCLUDED.total_lessons,
    completed_modules = EXCLUDED.completed_modules,
    total_modules = EXCLUDED.total_modules,
    last_lesson_id = coalesce(EXCLUDED.last_lesson_id, public.course_progress.last_lesson_id),
    last_activity_at = now(),
    completed_at = coalesce(public.course_progress.completed_at, EXCLUDED.completed_at),
    updated_at = now()
  RETURNING * INTO v_row;

  IF v_completed_at IS NOT NULL THEN
    UPDATE public.enrollments
    SET completed_at = coalesce(completed_at, v_completed_at)
    WHERE profile_id = p_profile AND course_id = p_course_id;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_missions(p_profile uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_tz text := 'Europe/Istanbul';
  v_today date;
  v_week_start date;
  v_mission record;
  v_progress integer;
  v_completed boolean;
  v_period_key text;
BEGIN
  SELECT coalesce(nullif(up.tz, ''), 'Europe/Istanbul')
  INTO v_tz
  FROM public.user_preferences up
  WHERE up.profile_id = p_profile;

  v_today := (now() AT TIME ZONE coalesce(v_tz, 'Europe/Istanbul'))::date;
  -- ISO 8601 Monday start of week
  v_week_start := date_trunc('week', v_today::timestamp)::date;

  FOR v_mission IN
    SELECT * FROM public.missions WHERE active = true
  LOOP
    IF v_mission.period = 'daily' THEN
      v_period_key := to_char(v_today, 'YYYY-MM-DD');
      IF v_mission.type = 'lessons_completed' THEN
        SELECT coalesce(sum(la.minutes * 0 + CASE WHEN la.type = 'lesson_complete' THEN 1 ELSE 0 END), 0)::integer
        INTO v_progress
        FROM public.learning_activity la
        WHERE la.profile_id = p_profile AND la.day = v_today;
      ELSIF v_mission.type = 'study_minutes' THEN
        SELECT coalesce(sum(la.minutes), 0)::integer
        INTO v_progress
        FROM public.learning_activity la
        WHERE la.profile_id = p_profile AND la.day = v_today;
      ELSE
        SELECT count(*)::integer
        INTO v_progress
        FROM public.quiz_receipts qr
        WHERE qr.profile_id = p_profile
          AND (qr.verified_at AT TIME ZONE coalesce(v_tz, 'Europe/Istanbul'))::date = v_today
          AND qr.passed = true;
      END IF;
    ELSE
      v_period_key := to_char(v_week_start, 'IYYY-"W"IW');
      IF v_mission.type = 'lessons_completed' THEN
        SELECT count(*)::integer
        INTO v_progress
        FROM public.learning_activity la
        WHERE la.profile_id = p_profile AND la.day >= v_week_start AND la.type = 'lesson_complete';
      ELSIF v_mission.type = 'study_minutes' THEN
        SELECT coalesce(sum(la.minutes), 0)::integer
        INTO v_progress
        FROM public.learning_activity la
        WHERE la.profile_id = p_profile AND la.day >= v_week_start;
      ELSE
        SELECT count(*)::integer
        INTO v_progress
        FROM public.quiz_receipts qr
        WHERE qr.profile_id = p_profile
          AND (qr.verified_at AT TIME ZONE coalesce(v_tz, 'Europe/Istanbul'))::date >= v_week_start
          AND qr.passed = true;
      END IF;
    END IF;

    v_progress := least(v_mission.target, coalesce(v_progress, 0));
    v_completed := (v_progress >= v_mission.target);

    INSERT INTO public.mission_progress (profile_id, mission_id, progress, completed, completed_at)
    VALUES (
      p_profile,
      v_mission.id,
      v_progress,
      v_completed,
      CASE WHEN v_completed THEN now() ELSE NULL END
    )
    ON CONFLICT (profile_id, mission_id)
    DO UPDATE SET
      progress = EXCLUDED.progress,
      completed = EXCLUDED.completed,
      completed_at = CASE
        WHEN EXCLUDED.completed THEN coalesce(public.mission_progress.completed_at, now())
        ELSE NULL
      END,
      updated_at = now();

    IF v_completed AND v_mission.xp_reward > 0 THEN
      PERFORM public.award_xp(
        p_profile,
        'mission:' || v_mission.id || ':' || v_period_key,
        v_mission.xp_reward,
        'Görev tamamlandı: ' || v_mission.title,
        NULL
      );
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_achievements(p_profile uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_lessons_done integer := 0;
  v_quizzes_passed integer := 0;
  v_total_xp integer := 0;
  v_notify boolean := true;
  v_ach record;
  v_metric integer := 0;
  v_unlocked_id uuid;
BEGIN
  -- Derived strictly from immutable/verified tables (never resettable mission_progress)
  SELECT count(*)::integer INTO v_lessons_done
  FROM public.lesson_progress lp
  WHERE lp.profile_id = p_profile AND lp.status = 'completed';

  SELECT count(DISTINCT qr.quiz_id)::integer INTO v_quizzes_passed
  FROM public.quiz_receipts qr
  WHERE qr.profile_id = p_profile AND qr.passed = true;

  SELECT coalesce(sum(xt.amount), 0)::integer INTO v_total_xp
  FROM public.xp_transactions xt
  WHERE xt.profile_id = p_profile;

  SELECT coalesce(up.notify_achievements, true) INTO v_notify
  FROM public.user_preferences up
  WHERE up.profile_id = p_profile;

  FOR v_ach IN SELECT * FROM public.achievements LOOP
    v_metric := CASE v_ach.condition_type
      WHEN 'lessons_completed' THEN v_lessons_done
      WHEN 'quizzes_passed' THEN v_quizzes_passed
      WHEN 'total_xp' THEN v_total_xp
      ELSE 0
    END;

    IF v_metric >= v_ach.condition_target THEN
      INSERT INTO public.user_achievements (profile_id, achievement_id)
      VALUES (p_profile, v_ach.id)
      ON CONFLICT (profile_id, achievement_id) DO NOTHING
      RETURNING id INTO v_unlocked_id;

      IF v_unlocked_id IS NOT NULL THEN
        IF v_ach.xp_reward > 0 THEN
          PERFORM public.award_xp(
            p_profile,
            'achievement:' || v_ach.id,
            v_ach.xp_reward,
            'Başarım açıldı: ' || v_ach.title,
            NULL
          );
        END IF;

        IF v_notify THEN
          INSERT INTO public.notifications (profile_id, title, body, kind, screen_route)
          VALUES (
            p_profile,
            'Yeni Başarım: ' || v_ach.title,
            coalesce(v_ach.description, 'Yeni bir başarı kazandınız.'),
            'achievement',
            '/progress'
          );
        END IF;
      END IF;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.internal_complete_lesson(
  p_profile uuid,
  p_lesson_id text,
  p_allow_quiz_pass_bypass boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_lesson record;
  v_already_completed boolean := false;
  v_was_course_completed boolean := false;
  v_xp_awarded integer := 0;
  v_course_xp_awarded integer := 0;
  v_tz text := 'Europe/Istanbul';
  v_today date;
  v_cp public.course_progress;
  v_streak integer := 0;
BEGIN
  SELECT
    l.id,
    l.title,
    l.completion_rule,
    l.xp_reward,
    coalesce(l.estimated_minutes, 0) AS estimated_minutes,
    cm.course_id,
    c.published
  INTO v_lesson
  FROM public.lessons l
  JOIN public.course_modules cm ON cm.id = l.module_id
  JOIN public.courses c ON c.id = cm.course_id
  WHERE l.id = p_lesson_id;

  IF NOT FOUND OR (NOT v_lesson.published AND NOT public.is_content_manager(p_profile)) THEN
    RAISE EXCEPTION 'lesson_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = p_profile AND e.course_id = v_lesson.course_id
  ) THEN
    RAISE EXCEPTION 'not_enrolled' USING ERRCODE = '42501';
  END IF;

  IF v_lesson.completion_rule = 'quiz_pass' AND NOT coalesce(p_allow_quiz_pass_bypass, false) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.quiz_receipts qr
      JOIN public.quizzes qz ON qz.id = qr.quiz_id
      WHERE qr.profile_id = p_profile
        AND qz.lesson_id = p_lesson_id
        AND qr.passed = true
    ) THEN
      RAISE EXCEPTION 'quiz_required' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT (lp.status = 'completed')
  INTO v_already_completed
  FROM public.lesson_progress lp
  WHERE lp.profile_id = p_profile AND lp.lesson_id = p_lesson_id;

  v_already_completed := coalesce(v_already_completed, false);

  SELECT (cp.completed_at IS NOT NULL)
  INTO v_was_course_completed
  FROM public.course_progress cp
  WHERE cp.profile_id = p_profile AND cp.course_id = v_lesson.course_id;

  v_was_course_completed := coalesce(v_was_course_completed, false);

  INSERT INTO public.lesson_progress (
    profile_id,
    lesson_id,
    course_id,
    status,
    progress_percent,
    started_at,
    completed_at
  )
  VALUES (
    p_profile,
    p_lesson_id,
    v_lesson.course_id,
    'completed',
    100,
    now(),
    now()
  )
  ON CONFLICT (profile_id, lesson_id)
  DO UPDATE SET
    status = 'completed',
    progress_percent = 100,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    completed_at = coalesce(public.lesson_progress.completed_at, now()),
    revision = public.lesson_progress.revision + 1,
    updated_at = now();

  IF NOT v_already_completed AND v_lesson.xp_reward > 0 THEN
    v_xp_awarded := public.award_xp(
      p_profile,
      'lesson:' || p_lesson_id || ':done',
      v_lesson.xp_reward,
      'Ders tamamlandı: ' || v_lesson.title,
      v_lesson.course_id
    );
  END IF;

  v_cp := public.recalc_course_progress(p_profile, v_lesson.course_id, p_lesson_id);

  IF NOT v_was_course_completed AND v_cp.completed_at IS NOT NULL THEN
    v_course_xp_awarded := public.award_xp(
      p_profile,
      'course:' || v_lesson.course_id || ':done',
      50,
      'Kurs tamamlandı',
      v_lesson.course_id
    );
  END IF;

  IF NOT v_already_completed THEN
    SELECT coalesce(nullif(up.tz, ''), 'Europe/Istanbul')
    INTO v_tz
    FROM public.user_preferences up
    WHERE up.profile_id = p_profile;

    v_today := (now() AT TIME ZONE coalesce(v_tz, 'Europe/Istanbul'))::date;

    PERFORM public.record_activity(
      p_profile,
      v_today,
      greatest(1, v_lesson.estimated_minutes),
      1,
      v_xp_awarded + v_course_xp_awarded,
      v_lesson.course_id,
      p_lesson_id,
      'lesson_complete'
    );
  END IF;

  PERFORM public.sync_missions(p_profile);
  PERFORM public.sync_achievements(p_profile);

  SELECT public.current_streak(p_profile) INTO v_streak;

  RETURN jsonb_build_object(
    'courseProgress', jsonb_build_object(
      'id', v_cp.id,
      'profileId', v_cp.profile_id,
      'courseId', v_cp.course_id,
      'percent', v_cp.percent,
      'completedLessons', v_cp.completed_lessons,
      'totalLessons', v_cp.total_lessons,
      'completedModules', v_cp.completed_modules,
      'totalModules', v_cp.total_modules,
      'lastLessonId', v_cp.last_lesson_id,
      'lastActivityAt', v_cp.last_activity_at,
      'completedAt', v_cp.completed_at
    ),
    'xpAwarded', v_xp_awarded,
    'courseXpAwarded', v_course_xp_awarded,
    'alreadyCompleted', v_already_completed,
    'currentStreak', v_streak
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Atomic 7-Type Quiz Verification & Receipt RPCs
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

  -- Record quiz activity + complete linked quiz_pass lesson atomically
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

CREATE OR REPLACE FUNCTION public.read_verified_receipt(p_client_attempt_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_r public.quiz_receipts;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF nullif(btrim(coalesce(p_client_attempt_id, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_r
  FROM public.quiz_receipts qr
  WHERE qr.profile_id = v_uid
    AND qr.client_attempt_id = p_client_attempt_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'attemptId', v_r.attempt_id,
    'clientAttemptId', v_r.client_attempt_id,
    'accountId', v_r.profile_id,
    'quizId', v_r.quiz_id,
    'quizVersion', v_r.quiz_version,
    'requestHash', v_r.request_hash,
    'score', v_r.score,
    'maxScore', v_r.max_score,
    'percent', v_r.percent,
    'passPercent', v_r.pass_percent,
    'passed', v_r.passed,
    'xpAwarded', v_r.xp_awarded,
    'lessonCompleted', v_r.lesson_completed,
    'verifiedAt', v_r.verified_at,
    'outcomes', v_r.outcomes_json
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Idempotent v2 Learning & Bookmark RPCs + Legacy Web Compatibility
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enroll_in_course_v2(
  p_course_id text,
  p_operation_id text
)
RETURNS public.enrollments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_published boolean;
  v_total_modules integer;
  v_total_lessons integer;
  v_existing_op public.operation_idempotency;
  v_req_hash text;
  v_enrollment public.enrollments;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_operation_id' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(sha256(convert_to('enroll:' || p_course_id, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':op:' || p_operation_id, 0));

  SELECT * INTO v_existing_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_existing_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v_enrollment
    FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = p_course_id;
    IF FOUND THEN
      RETURN v_enrollment;
    END IF;
  END IF;

  SELECT c.published INTO v_published
  FROM public.courses c
  WHERE c.id = p_course_id;

  IF NOT FOUND OR (NOT v_published AND NOT public.is_content_manager(v_uid)) THEN
    RAISE EXCEPTION 'course_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.enrollments (profile_id, course_id, operation_id)
  VALUES (v_uid, p_course_id, p_operation_id)
  ON CONFLICT (profile_id, course_id)
  DO UPDATE SET
    operation_id = EXCLUDED.operation_id,
    revision = public.enrollments.revision
  RETURNING * INTO v_enrollment;

  SELECT
    count(DISTINCT cm.id)::integer,
    count(DISTINCT l.id)::integer
  INTO v_total_modules, v_total_lessons
  FROM public.course_modules cm
  LEFT JOIN public.lessons l ON l.module_id = cm.id
  WHERE cm.course_id = p_course_id;

  INSERT INTO public.course_progress (
    profile_id, course_id, total_modules, total_lessons, last_activity_at
  )
  VALUES (v_uid, p_course_id, v_total_modules, v_total_lessons, now())
  ON CONFLICT (profile_id, course_id)
  DO UPDATE SET
    total_modules = EXCLUDED.total_modules,
    total_lessons = EXCLUDED.total_lessons,
    last_activity_at = now();

  INSERT INTO public.operation_idempotency (
    profile_id, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, p_operation_id, 'enroll', v_req_hash, 'completed', to_jsonb(v_enrollment)
  )
  ON CONFLICT (profile_id, operation_id)
  DO UPDATE SET status = 'completed', response_json = EXCLUDED.response_json, updated_at = now();

  RETURN v_enrollment;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_lesson_v2(
  p_lesson_id text,
  p_operation_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req_hash text;
  v_existing_op public.operation_idempotency;
  v_outcome jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_operation_id' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(sha256(convert_to('lesson_complete:' || p_lesson_id, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':op:' || p_operation_id, 0));

  SELECT * INTO v_existing_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_existing_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    IF v_existing_op.status = 'completed' AND v_existing_op.response_json IS NOT NULL THEN
      RETURN v_existing_op.response_json;
    END IF;
  END IF;

  v_outcome := public.internal_complete_lesson(v_uid, p_lesson_id, false);

  INSERT INTO public.operation_idempotency (
    profile_id, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, p_operation_id, 'lesson_complete', v_req_hash, 'completed', v_outcome
  )
  ON CONFLICT (profile_id, operation_id)
  DO UPDATE SET status = 'completed', response_json = EXCLUDED.response_json, updated_at = now();

  RETURN v_outcome;
END;
$$;

-- Legacy Web signature preserved cleanly
CREATE OR REPLACE FUNCTION public.complete_lesson(p_lesson_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  RETURN public.internal_complete_lesson(v_uid, p_lesson_id, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_video_position_v2(
  p_lesson_id text,
  p_position_seconds integer,
  p_revision integer,
  p_last_position_json jsonb DEFAULT NULL
)
RETURNS public.lesson_progress
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course_id text;
  v_published boolean;
  v_existing public.lesson_progress;
  v_row public.lesson_progress;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF p_position_seconds IS NULL OR p_position_seconds < 0 THEN
    RAISE EXCEPTION 'invalid_video_position' USING ERRCODE = '22023';
  END IF;

  IF p_revision IS NULL OR p_revision < 1 THEN
    RAISE EXCEPTION 'invalid_revision' USING ERRCODE = '22023';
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

  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':vid:' || p_lesson_id, 0));

  SELECT * INTO v_existing
  FROM public.lesson_progress lp
  WHERE lp.profile_id = v_uid AND lp.lesson_id = p_lesson_id;

  -- Latest revision wins; stale response never overwrites newer position or completed status
  IF FOUND AND v_existing.revision >= p_revision THEN
    RETURN v_existing;
  END IF;

  INSERT INTO public.lesson_progress (
    profile_id,
    lesson_id,
    course_id,
    status,
    position_seconds,
    revision,
    started_at,
    last_position_json
  )
  VALUES (
    v_uid,
    p_lesson_id,
    v_course_id,
    'in_progress',
    p_position_seconds,
    p_revision,
    now(),
    p_last_position_json
  )
  ON CONFLICT (profile_id, lesson_id)
  DO UPDATE SET
    status = CASE
      WHEN public.lesson_progress.status = 'completed' THEN 'completed'
      ELSE 'in_progress'
    END,
    position_seconds = EXCLUDED.position_seconds,
    revision = EXCLUDED.revision,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    last_position_json = coalesce(EXCLUDED.last_position_json, public.lesson_progress.last_position_json),
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_bookmark_v2(
  p_item_type text,
  p_item_id text,
  p_desired_state boolean,
  p_expected_revision integer,
  p_operation_id text
)
RETURNS public.saved_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req_hash text;
  v_existing_op public.operation_idempotency;
  v_existing_bm public.saved_items;
  v_row public.saved_items;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF p_item_type NOT IN ('course', 'lesson') OR nullif(btrim(coalesce(p_item_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_bookmark_target' USING ERRCODE = '22023';
  END IF;

  IF p_expected_revision IS NULL OR p_expected_revision < 0 THEN
    RAISE EXCEPTION 'invalid_revision' USING ERRCODE = '22023';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_operation_id' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    sha256(convert_to('bookmark:' || p_item_type || ':' || p_item_id || ':' || p_desired_state::text || ':' || p_expected_revision::text, 'UTF8')),
    'hex'
  );

  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':op:' || p_operation_id, 0));

  SELECT * INTO v_existing_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_existing_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v_row
    FROM public.saved_items si
    WHERE si.profile_id = v_uid AND si.item_type = p_item_type AND si.item_id = p_item_id;
    IF FOUND THEN
      RETURN v_row;
    END IF;
  END IF;

  SELECT * INTO v_existing_bm
  FROM public.saved_items si
  WHERE si.profile_id = v_uid AND si.item_type = p_item_type AND si.item_id = p_item_id;

  IF FOUND THEN
    IF v_existing_bm.revision IS DISTINCT FROM p_expected_revision THEN
      RAISE EXCEPTION 'revision_conflict' USING ERRCODE = '40001';
    END IF;

    UPDATE public.saved_items
    SET
      bookmarked = p_desired_state,
      revision = v_existing_bm.revision + 1,
      operation_id = p_operation_id,
      deleted_at = NULL,
      updated_at = now()
    WHERE id = v_existing_bm.id
    RETURNING * INTO v_row;
  ELSE
    IF p_expected_revision <> 0 THEN
      RAISE EXCEPTION 'revision_conflict' USING ERRCODE = '40001';
    END IF;

    INSERT INTO public.saved_items (
      profile_id, item_type, item_id, bookmarked, revision, operation_id
    )
    VALUES (
      v_uid, p_item_type, p_item_id, p_desired_state, 1, p_operation_id
    )
    RETURNING * INTO v_row;
  END IF;

  INSERT INTO public.operation_idempotency (
    profile_id, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, p_operation_id, 'bookmark_set', v_req_hash, 'completed', to_jsonb(v_row)
  )
  ON CONFLICT (profile_id, operation_id)
  DO UPDATE SET status = 'completed', response_json = EXCLUDED.response_json, updated_at = now();

  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Strict EXECUTE Grants
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.normalize_tr_answer(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.award_xp(uuid, text, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_activity(uuid, date, integer, integer, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recalc_course_progress(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_missions(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_achievements(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.internal_complete_lesson(uuid, text, boolean) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_quiz_verified(text, integer, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.read_verified_receipt(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enroll_in_course_v2(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_lesson_v2(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_lesson(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_video_position_v2(text, integer, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_bookmark_v2(text, text, boolean, integer, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.normalize_tr_answer(text, boolean) TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.award_xp(uuid, text, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_activity(uuid, date, integer, integer, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.recalc_course_progress(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_missions(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_achievements(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.internal_complete_lesson(uuid, text, boolean) TO service_role;

GRANT EXECUTE ON FUNCTION public.submit_quiz_verified(text, integer, text, text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_verified_receipt(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enroll_in_course_v2(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_lesson_v2(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_lesson(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_video_position_v2(text, integer, integer, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_bookmark_v2(text, text, boolean, integer, text) TO authenticated, service_role;

COMMIT;
