-- Preserve unknown provider outcomes across timeouts and crashes.
-- Release is only safe after definitive evidence that the provider did not send.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_begin_instructor_invitation_delivery(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_invite public.instructor_invitations%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('instructor.delivery', 0));
  SELECT * INTO v_invite FROM public.instructor_invitations WHERE id = p_invitation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'invitation_not_found'); END IF;
  IF v_invite.status <> 'pending' THEN RETURN jsonb_build_object('error', 'invitation_not_pending'); END IF;
  IF v_invite.expires_at <= now() THEN RETURN jsonb_build_object('error', 'invitation_expired'); END IF;
  -- A claim survives timeouts and crashes until the provider outcome is reconciled.
  IF v_invite.delivery_id IS NOT NULL THEN RETURN jsonb_build_object('error', 'invite_delivery_unconfirmed'); END IF;
  IF v_invite.auth_user_id IS NOT NULL THEN RETURN jsonb_build_object('error', 'invitation_already_delivered'); END IF;
  IF v_invite.delivery_requested_at > now() - interval '90 seconds' OR (
    SELECT count(*) FROM public.audit_events
    WHERE action = 'instructor.invitation_delivery_requested' AND created_at > now() - interval '1 hour'
  ) >= 5 THEN
    RETURN jsonb_build_object('error', 'invite_rate_limited');
  END IF;
  IF EXISTS (
    SELECT 1 FROM auth.users AS u WHERE lower(u.email) = lower(v_invite.email)
      AND (u.email_confirmed_at IS NOT NULL OR u.invited_at IS NULL)
  ) THEN
    RETURN jsonb_build_object('error', 'existing_account_use_promotion');
  END IF;

  UPDATE public.instructor_invitations
  SET delivery_id = gen_random_uuid(), delivery_attempts = delivery_attempts + 1,
      delivery_requested_at = now(), updated_at = now()
  WHERE id = p_invitation_id RETURNING * INTO v_invite;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id)
  VALUES (auth.uid(),'instructor.invitation_delivery_requested','instructor_invitation',v_invite.id::text);
  RETURN jsonb_build_object('deliveryId',v_invite.delivery_id,'email',v_invite.email,
                            'firstName',v_invite.first_name,'lastName',v_invite.last_name);
END;
$$;

COMMIT;
