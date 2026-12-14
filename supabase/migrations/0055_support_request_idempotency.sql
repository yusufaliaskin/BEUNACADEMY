-- 0055_support_request_idempotency.sql
-- Server-side idempotency for support submissions. The current client inserts
-- directly into support_requests, so a request that commits server-side but
-- reports a network failure can be duplicated on retry.
--
-- Additive and backward compatible:
--   * request_key is nullable, so legacy rows and the current direct-insert
--     client path keep working; the partial unique index ignores NULL keys.
--   * RLS, grants and policies on support_requests are unchanged.
--   * api_submit_support_request is the stable-key write path; same key + same
--     payload returns the existing row, same key + different payload raises a
--     typed error. The AFTER INSERT rate-limit trigger only fires on a real
--     insert, so retries do not consume quota.
--
-- Error contract (message -> SQLSTATE):
--   AUTH_REQUIRED                  28000
--   ACCOUNT_INACTIVE               42501
--   INVALID_REQUEST_KEY            22023
--   INVALID_CATEGORY               22023
--   INVALID_SUBJECT                22023
--   INVALID_DESCRIPTION            22023
--   SUPPORT_REQUEST_KEY_CONFLICT   22023  (same key, different payload)

begin;

alter table public.support_requests add column if not exists request_key text;

-- V19-84: ADD CONSTRAINT has no IF NOT EXISTS form; catalog-guarded so a retry
-- of this step re-runs clean (first apply behaves identically).
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.support_requests'::regclass
      and conname = 'support_requests_request_key_check'
  ) then
    alter table public.support_requests
      add constraint support_requests_request_key_check
      check (request_key is null or char_length(request_key) between 8 and 128);
  end if;
end $$;

create unique index if not exists ux_support_requests_user_request_key
  on public.support_requests (user_id, request_key)
  where request_key is not null;

create or replace function public.api_submit_support_request(
  p_request_key text,
  p_category text,
  p_subject text,
  p_description text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_key text := nullif(btrim(p_request_key), '');
  v_category text := nullif(btrim(p_category), '');
  v_subject text := nullif(btrim(p_subject), '');
  v_description text := nullif(btrim(p_description), '');
  v_row public.support_requests%rowtype;
  v_created boolean := false;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not public.has_active_account() then
    raise exception 'ACCOUNT_INACTIVE' using errcode = '42501';
  end if;
  if v_key is null or char_length(v_key) < 8 or char_length(v_key) > 128 then
    raise exception 'INVALID_REQUEST_KEY' using errcode = '22023';
  end if;
  if v_category is null or v_category not in ('technical','feature','account','content','other') then
    raise exception 'INVALID_CATEGORY' using errcode = '22023';
  end if;
  if v_subject is null or char_length(v_subject) not between 3 and 160 then
    raise exception 'INVALID_SUBJECT' using errcode = '22023';
  end if;
  if v_description is null or char_length(v_description) not between 10 and 4000 then
    raise exception 'INVALID_DESCRIPTION' using errcode = '22023';
  end if;

  insert into public.support_requests (user_id, category, subject, description, request_key)
  values (v_uid, v_category, v_subject, v_description, v_key)
  on conflict (user_id, request_key) where request_key is not null do nothing
  returning * into v_row;

  if found then
    v_created := true;
  else
    select * into v_row
    from public.support_requests
    where user_id = v_uid and request_key = v_key;

    if not found then
      -- Defensive: the conflicting row disappeared (only possible if it was
      -- deleted between the insert and this select) or a non-key unique
      -- constraint rejected the row.
      raise exception 'SUPPORT_REQUEST_KEY_CONFLICT' using errcode = '22023';
    end if;

    if v_row.category is distinct from v_category
      or v_row.subject is distinct from v_subject
      or v_row.description is distinct from v_description then
      raise exception 'SUPPORT_REQUEST_KEY_CONFLICT' using errcode = '22023';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'requestKey', v_row.request_key,
    'createdAt', v_row.created_at,
    'duplicate', not v_created
  );
end;
$$;

revoke all on function public.api_submit_support_request(text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.api_submit_support_request(text,text,text,text)
  to authenticated;

commit;
