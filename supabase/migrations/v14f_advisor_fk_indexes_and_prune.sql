-- V14F Advisor 0001: covering indexes for the six reported foreign keys.
create index if not exists idx_announcements_audience_user on public.announcements (audience_user_id);
create index if not exists idx_lesson_bookmarks_course on public.lesson_bookmarks (course_id);
create index if not exists idx_lesson_bookmarks_lesson on public.lesson_bookmarks (lesson_id);
create index if not exists idx_lesson_highlights_lesson on public.lesson_highlights (lesson_id);
create index if not exists idx_study_sessions_lesson on public.study_sessions (lesson_id);
create index if not exists idx_user_legal_acceptances_document on public.user_legal_acceptances (document_id);

-- V14F correction: housekeeping sampling must vary per transaction, not be tied
-- permanently to one bucket/user hash. Bounded 500-row batch, 7-day retention,
-- created_at index and 1/101 cadence stay unchanged.
create or replace function app_private.enforce_write_rate_limit(
  p_profile uuid, p_bucket text, p_limit integer, p_window interval
) returns void
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
declare
  v_count integer;
  v_locked boolean := false;
  v_try integer;
  v_lock_key text;
begin
  if p_profile is null or public.is_admin() then return; end if;
  v_lock_key := p_bucket || ':' || p_profile::text;
  for v_try in 1..20 loop
    if pg_try_advisory_xact_lock(hashtext('beun_write_rate'), hashtext(v_lock_key)) then
      v_locked := true;
      exit;
    end if;
    perform pg_sleep(0.05);
  end loop;
  if not v_locked then raise exception 'RATE_LIMITED' using errcode = 'P0001'; end if;

  delete from app_private.write_rate_events
  where profile_id = p_profile and bucket = p_bucket and created_at <= now() - p_window;

  select count(*)::int into v_count
  from app_private.write_rate_events
  where profile_id = p_profile and bucket = p_bucket and created_at > now() - p_window;

  if v_count >= p_limit then raise exception 'RATE_LIMITED' using errcode = 'P0001'; end if;

  insert into app_private.write_rate_events (profile_id, bucket, created_at)
  values (p_profile, p_bucket, now());

  if mod(abs(hashtext(v_lock_key || ':' || txid_current()::text)::bigint), 101) = 0 then
    delete from app_private.write_rate_events
    where id in (
      select id from app_private.write_rate_events
      where created_at <= now() - interval '7 days'
      limit 500
    );
  end if;
end;
$$;
revoke all on function app_private.enforce_write_rate_limit(uuid, text, integer, interval) from public;
