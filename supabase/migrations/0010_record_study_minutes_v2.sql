-- Idempotent mobile study-session recording; legacy Web RPC remains unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION public.record_study_minutes_v2(p_minutes integer, p_operation_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_hash text;
  v_existing public.operation_idempotency;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF p_minutes IS NULL OR p_minutes < 1 OR p_minutes > 60 THEN
    RAISE EXCEPTION 'invalid_study_minutes' USING ERRCODE = '22023';
  END IF;
  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_operation_id' USING ERRCODE = '22023';
  END IF;
  v_hash := encode(sha256(convert_to('study_minutes:' || p_minutes::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':op:' || p_operation_id, 0));
  SELECT * INTO v_existing FROM public.operation_idempotency
    WHERE profile_id = v_uid AND operation_id = p_operation_id;
  IF FOUND THEN
    IF v_existing.operation_kind <> 'study_minutes' OR v_existing.request_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    IF v_existing.status = 'completed' AND v_existing.response_json IS NOT NULL THEN
      RETURN v_existing.response_json;
    END IF;
    RAISE EXCEPTION 'operation_pending' USING ERRCODE = 'P0001';
  END IF;
  v_result := public.record_study_minutes(p_minutes);
  INSERT INTO public.operation_idempotency (profile_id, operation_id, operation_kind, request_hash, status, response_json)
    VALUES (v_uid, p_operation_id, 'study_minutes', v_hash, 'completed', v_result);
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.record_study_minutes_v2(integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_study_minutes_v2(integer, text) TO authenticated, service_role;
COMMIT;
