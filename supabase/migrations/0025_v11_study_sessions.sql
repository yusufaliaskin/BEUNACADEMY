-- V11.7 additive: real active study sessions for personal goals.
-- Safe to re-run. Client writes only through the idempotent SECURITY DEFINER RPC.
begin;

create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  lesson_id text references public.lessons(id) on delete set null,
  minutes integer not null check (minutes >= 1 and minutes <= 60),
  occurred_at timestamptz not null default now(),
  operation_id text not null,
  unique (profile_id, operation_id)
);

create index if not exists idx_study_sessions_profile_time
  on public.study_sessions (profile_id, occurred_at desc);

alter table public.study_sessions enable row level security;

drop policy if exists study_sessions_select_own on public.study_sessions;
create policy study_sessions_select_own on public.study_sessions
  for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());

revoke all on public.study_sessions from anon, authenticated;
grant select on public.study_sessions to authenticated;

create or replace function public.record_study_session(
  p_minutes integer,
  p_operation_id text,
  p_lesson_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_daily_goal integer;
  v_weekly_goal integer;
  v_today date;
  v_week_start date;
  v_today_minutes integer;
  v_week_minutes integer;
  v_hash text;
  v_existing public.operation_idempotency;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'auth_required' using errcode = '28000';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 60 then
    raise exception 'invalid_study_minutes' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_operation_id, '')), '') is null then
    raise exception 'invalid_operation_id' using errcode = '22023';
  end if;

  v_hash := md5('study_session:' || p_minutes::text);
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':op:' || p_operation_id, 0));

  select * into v_existing
  from public.operation_idempotency
  where profile_id = v_uid and operation_id = p_operation_id
  limit 1;

  if found then
    if v_existing.request_hash is distinct from v_hash then
      raise exception 'operation_payload_conflict' using errcode = '23505';
    end if;
    return v_existing.result_json;
  end if;

  select
    coalesce(nullif(us.timezone, ''), 'Europe/Istanbul'),
    coalesce(nullif(us.daily_goal_minutes, 0), 15),
    coalesce(us.weekly_goal_minutes, 0)
  into v_tz, v_daily_goal, v_weekly_goal
  from public.user_settings us
  where us.profile_id = v_uid
  limit 1;

  v_tz := coalesce(v_tz, 'Europe/Istanbul');
  v_daily_goal := coalesce(v_daily_goal, 15);
  v_weekly_goal := coalesce(v_weekly_goal, 0);
  v_today := (now() at time zone v_tz)::date;
  v_week_start := v_today - (extract(isodow from v_today)::int - 1);

  insert into public.study_sessions (profile_id, lesson_id, minutes, operation_id)
  values (
    v_uid,
    case
      when p_lesson_id is null or btrim(p_lesson_id) = '' then null
      else p_lesson_id
    end,
    p_minutes,
    p_operation_id
  );

  select coalesce(sum(ss.minutes), 0)::int into v_today_minutes
  from public.study_sessions ss
  where ss.profile_id = v_uid
    and (ss.occurred_at at time zone v_tz)::date = v_today;

  select coalesce(sum(ss.minutes), 0)::int into v_week_minutes
  from public.study_sessions ss
  where ss.profile_id = v_uid
    and (ss.occurred_at at time zone v_tz)::date >= v_week_start;

  v_result := jsonb_build_object(
    'today_minutes', v_today_minutes,
    'week_minutes', v_week_minutes,
    'daily_goal_minutes', v_daily_goal,
    'weekly_goal_minutes', v_weekly_goal,
    'daily_goal_met', v_today_minutes >= v_daily_goal,
    'weekly_goal_met', v_weekly_goal > 0 and v_week_minutes >= v_weekly_goal
  );

  insert into public.operation_idempotency (profile_id, operation_id, request_hash, result_json)
  values (v_uid, p_operation_id, v_hash, v_result);

  return v_result;
end;
$$;

revoke all on function public.record_study_session(integer, text, text) from public, anon, authenticated;
grant execute on function public.record_study_session(integer, text, text) to authenticated;

commit;
