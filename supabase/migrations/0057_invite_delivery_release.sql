-- 0057_invite_delivery_release.sql
-- Retry-safe release path for the instructor invitation delivery claim.
--
-- admin_begin_instructor_invitation_delivery claims a 90-second delivery lease and
-- stores delivery_id/delivery_requested_at. finish_... clears the claim only on
-- success. If GoTrue invite or finish fails, the claim (and cooldown) remains, so an
-- immediate retry is blocked. The Edge Function calls this RPC in every failure
-- branch before returning, then may retry begin.
--
-- Contract:
--   public.release_instructor_invitation_delivery(
--     p_invitation_id uuid, p_delivery_id uuid, p_actor_id uuid
--   ) returns jsonb
--   success: {released: boolean, invitationId, deliveryId,
--             reason: 'released'|'claim_mismatch'|'not_pending'|'not_found'}
--   errors:  NOT_AUTHORIZED 42501 (not service_role and not admin)
--            INVALID_DELIVERY_RELEASE 22023 (null invitation or delivery id)
-- Release clears delivery_id and delivery_requested_at (retry window) but keeps
-- delivery_attempts and status, so history is preserved. It never deletes a row.
-- Only service_role may execute it (the Edge Function uses the service client).

begin;

create or replace function public.release_instructor_invitation_delivery(
  p_invitation_id uuid,
  p_delivery_id uuid,
  p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_role text := coalesce(auth.role(), '');
  v_invite public.instructor_invitations%rowtype;
begin
  if v_role <> 'service_role' and not public.is_admin() then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if p_invitation_id is null or p_delivery_id is null then
    raise exception 'INVALID_DELIVERY_RELEASE' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('instructor.delivery', 0));
  select * into v_invite
  from public.instructor_invitations
  where id = p_invitation_id
  for update;

  if not found then
    return jsonb_build_object(
      'released', false,
      'invitationId', p_invitation_id,
      'deliveryId', p_delivery_id,
      'reason', 'not_found'
    );
  end if;

  if v_invite.status <> 'pending' then
    return jsonb_build_object(
      'released', false,
      'invitationId', p_invitation_id,
      'deliveryId', p_delivery_id,
      'reason', 'not_pending'
    );
  end if;

  if v_invite.delivery_id is distinct from p_delivery_id then
    return jsonb_build_object(
      'released', false,
      'invitationId', p_invitation_id,
      'deliveryId', p_delivery_id,
      'reason', 'claim_mismatch'
    );
  end if;

  update public.instructor_invitations
  set delivery_id = null,
      delivery_requested_at = null,
      updated_at = now()
  where id = p_invitation_id;

  insert into public.audit_events (actor_id, action, entity_type, entity_id, detail)
  values (p_actor_id, 'instructor.invitation_delivery_released', 'instructor_invitation',
          p_invitation_id::text, jsonb_build_object('delivery_id', p_delivery_id));

  return jsonb_build_object(
    'released', true,
    'invitationId', p_invitation_id,
    'deliveryId', p_delivery_id,
    'reason', 'released'
  );
end;
$$;

revoke all on function public.release_instructor_invitation_delivery(uuid,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.release_instructor_invitation_delivery(uuid,uuid,uuid)
  to service_role;

commit;
