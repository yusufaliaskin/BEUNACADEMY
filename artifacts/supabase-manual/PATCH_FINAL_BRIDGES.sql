-- PATCH_FINAL_BRIDGES.sql
-- Final ekranlari icin iki kopru RPC'si (0015 additive). Tek transaction, idempotent.
BEGIN;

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

COMMIT;
