-- PATCH_PRACTICE_SUBMIT.sql
-- Hosted'da uygulanmis 0015 icin zorunlu duzeltme: api_practice_submit icinde
-- q alias/degisken cakismasi (42702 ambiguous). Tek transaction, idempotent.
BEGIN;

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

REVOKE ALL ON FUNCTION public.api_practice_submit(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_practice_submit(uuid, jsonb) TO authenticated;

COMMIT;

-- Dogrulama (student token ile):
--   select public.api_practice_submit('<attempt>', '{}'::jsonb); -> hata degil, sonuc veya ATTEMPT_NOT_FOUND
