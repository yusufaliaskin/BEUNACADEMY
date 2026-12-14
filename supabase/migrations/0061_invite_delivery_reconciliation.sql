-- Resolve a delivery claim whose provider outcome was lost.
-- 0058 keeps a claim locked after an uncertain send (408, 5xx, dropped response, function crash) so
-- that no second invitation can be issued on unproven evidence. That lock needs an authoritative
-- way out: GoTrue creates the invited user and sends its mail inside one transaction, therefore the
-- presence or absence of an invite-created auth.users row proves what the lost response actually did.
-- Accepted cost: the lower(email) match below is a sequential scan of auth.users (Supabase-managed; we
-- add no index), an inherited trade-off already taken by the 0058/0037 email lookups, gated by a 90s horizon.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_reconcile_instructor_invitation_delivery(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_invite public.instructor_invitations%ROWTYPE;
  v_user auth.users%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'invalid_invitation_id' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('instructor.delivery', 0));
  SELECT * INTO v_invite FROM public.instructor_invitations WHERE id = p_invitation_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  -- F2: mirror release_instructor_invitation_delivery (0057) — a terminal invitation is never
  -- reconciled. Refuse before touching the claim or writing an audit row.
  IF v_invite.status <> 'pending' THEN
    RETURN jsonb_build_object('outcome', 'not_pending', 'invitationId', v_invite.id);
  END IF;
  IF v_invite.delivery_id IS NULL THEN
    RETURN jsonb_build_object('outcome', 'nothing_to_reconcile', 'invitationId', v_invite.id);
  END IF;
  -- While the provider call can still be in flight, absence proves nothing.
  -- F1: a NULL lease marker on a live claim is treated as still in flight, never as "absent".
  IF v_invite.delivery_requested_at IS NULL OR v_invite.delivery_requested_at > now() - interval '90 seconds' THEN
    RETURN jsonb_build_object('outcome', 'reconcile_too_soon', 'deliveryId', v_invite.delivery_id);
  END IF;

  -- F4: only a non-SSO row can be the account GoTrue created for this invite (SSO sign-ups reuse the
  -- address without being invite-created). Deterministically take the newest such row (hosted enforces
  -- email uniqueness only WHERE is_sso_user = false); F3 below still bounds it to the claim window.
  SELECT * INTO v_user FROM auth.users
  WHERE lower(email) = lower(v_invite.email) AND is_sso_user = false
  ORDER BY created_at DESC, id LIMIT 1;
  IF NOT FOUND THEN
    UPDATE public.instructor_invitations
    SET delivery_id = NULL, delivery_requested_at = NULL, updated_at = now()
    WHERE id = p_invitation_id;
    INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id,detail)
    VALUES (auth.uid(),'instructor.invitation_delivery_reconciled','instructor_invitation',
            v_invite.id::text, jsonb_build_object('outcome','not_delivered','deliveryId',v_invite.delivery_id));
    RETURN jsonb_build_object('outcome', 'not_delivered', 'previousDeliveryId', v_invite.delivery_id);
  END IF;

  -- F3: the account is only evidence of THIS send if it was created at/after the claim was issued.
  -- A pre-existing invited_at predates delivery_requested_at and must fall through to the promotion path.
  IF v_user.invited_at IS NOT NULL AND v_invite.auth_user_id IS NULL
     AND v_invite.delivery_requested_at <= v_user.invited_at THEN
    UPDATE public.instructor_invitations
    SET auth_user_id = v_user.id, last_sent_at = now(), delivery_id = NULL, updated_at = now()
    WHERE id = p_invitation_id;
    INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id,detail)
    VALUES (auth.uid(),'instructor.invitation_delivery_reconciled','instructor_invitation',
            v_invite.id::text, jsonb_build_object('outcome','delivered','deliveryId',v_invite.delivery_id));
    RETURN jsonb_build_object('outcome', 'delivered', 'authUserId', v_user.id);
  END IF;

  -- The row predates this invitation (or was already linked), so the address needs the promotion
  -- path instead of another send. Clearing the claim cannot reopen a send: begin re-checks this.
  UPDATE public.instructor_invitations SET delivery_id = NULL, updated_at = now() WHERE id = p_invitation_id;
  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id,detail)
  VALUES (auth.uid(),'instructor.invitation_delivery_reconciled','instructor_invitation',
          v_invite.id::text, jsonb_build_object('outcome','existing_account','deliveryId',v_invite.delivery_id));
  RETURN jsonb_build_object('outcome', 'existing_account', 'authUserId', v_user.id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reconcile_instructor_invitation_delivery(uuid)
  FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_reconcile_instructor_invitation_delivery(uuid) TO authenticated;

COMMENT ON FUNCTION public.admin_reconcile_instructor_invitation_delivery(uuid) IS
  'Admin-only resolution of an uncertain instructor invitation delivery claim using auth.users evidence.';

COMMIT;
