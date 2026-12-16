-- 0067_guard_direct_deletion_requests.sql — Close A02-D1: privacy_requests deletion rows must
-- flow only through the canonical account-delete Edge Function path (DEFECT-V24-A02-D1).
-- 0021_v11_settings_legal_support.sql:140-142 (privacy_requests_own_insert) lets any authenticated
-- user POST a request_type='deletion' row straight through PostgREST, bypassing the Edge Function:
-- no siteverify, no server-side re-auth, no dedupe, no audit row. Hosted integrity check #26
-- (.argon/v24/A03-hosted-verification.md) confirms that direct insert still succeeds.
--
-- Fix (additive, idempotent):
--   1. Guard trigger rejects client-context INSERT of request_type='deletion'
--      (role = anon/authenticated/service_role). Only the table owner context passes, which
--      is reached solely through the SECURITY DEFINER RPC below.
--   2. public.file_deletion_request(p_user_id, p_details): single-transaction owner-rights
--      dedupe + insert. EXECUTE is revoked from PUBLIC/anon/authenticated (so PostgREST cannot
--      expose or route around the trigger) and granted to service_role ONLY — the Edge Function
--      calls it with its service-role admin client. The user argument is therefore always the
--      Edge-verified JWT subject, never client input.
--   3. Tightened replacement policy mirrors the trigger (defense in depth): exports/export-style
--      rows keep working for direct client inserts exactly as before; only 'deletion' is blocked.
-- 'export' and 'access' request types and all read/update paths are unchanged.
--
-- HELD FOR OWNER APPROVAL — DO NOT APPLY TO HOSTED WITHOUT EXPLICIT APPROVAL (staged batch key
-- 20261214090007, apply via the rollout batch step, never `supabase db push` under this name).
--
-- ROLLBACK (additive inverse):
--   DROP TRIGGER IF EXISTS privacy_requests_deletion_guard ON public.privacy_requests;
--   DROP FUNCTION IF EXISTS public.guard_deletion_request_insert();
--   DROP FUNCTION IF EXISTS public.file_deletion_request(uuid, text);
--   DROP POLICY IF EXISTS privacy_requests_own_insert ON public.privacy_requests;
--   CREATE POLICY privacy_requests_own_insert ON public.privacy_requests
--     FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

BEGIN;

CREATE OR REPLACE FUNCTION public.guard_deletion_request_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  -- Owner rights = SECURITY DEFINER function context only. Any API role writing directly
  -- (anon, authenticated, or service_role via PostgREST table writes) is rejected for
  -- request_type = 'deletion'.
  IF NEW.request_type = 'deletion'
     AND current_user IN ('anon', 'authenticated', 'service_role') THEN
    RAISE EXCEPTION 'deletion_requests_require_edge_function'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS privacy_requests_deletion_guard ON public.privacy_requests;
CREATE TRIGGER privacy_requests_deletion_guard
  BEFORE INSERT ON public.privacy_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_deletion_request_insert();

CREATE OR REPLACE FUNCTION public.file_deletion_request(p_user_id uuid, p_details text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_existing public.privacy_requests%ROWTYPE;
  v_id uuid;
BEGIN
  -- Single source of truth for the pending-state dedupe (mirrors the Edge Function
  -- check and closes its TOCTOU race: insert conflict is converted to the 409 signal).
  SELECT * INTO v_existing
    FROM public.privacy_requests
   WHERE user_id = p_user_id
     AND request_type = 'deletion'
     AND status IN ('pending', 'in_review')
   ORDER BY created_at DESC
   FOR UPDATE
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'deletion_request_pending'
      USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.privacy_requests (user_id, request_type, status, details)
  VALUES (p_user_id, 'deletion', 'pending', coalesce(p_details, 'Reauthenticated account deletion request.'))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Function EXECUTE defaults to PUBLIC (proacl '=X/<owner>'), which anon and
-- authenticated inherit implicitly; revoking only the role names would leave
-- the default grant intact (proven on the fresh-install replay: has_function_-
-- privilege('anon',...) stays true until PUBLIC is revoked).
REVOKE EXECUTE ON FUNCTION public.file_deletion_request(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.file_deletion_request(uuid, text) TO service_role;

DROP POLICY IF EXISTS privacy_requests_own_insert ON public.privacy_requests;
CREATE POLICY privacy_requests_own_insert ON public.privacy_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND request_type <> 'deletion'
  );

COMMIT;
