-- V14F: atomic, per-user+bucket quota claim.
--
-- The previous helper did COUNT then INSERT without serialization. Two concurrent
-- transactions could both observe (limit-1) events and both insert, exceeding quota.
-- This version takes a transaction-scoped advisory lock for the same user+bucket,
-- retries briefly with bounded latency, then performs prune/COUNT/INSERT under the lock.
-- Different users or buckets use different lock keys and do not serialize globally.

create or replace function app_private.enforce_write_rate_limit(
  p_profile uuid,
  p_bucket text,
  p_limit integer,
  p_window interval
) returns void
language plpgsql
security definer
set search_path to 'app_private', 'public', 'pg_temp'
as $$
declare
  v_count integer;
  v_locked boolean := false;
  v_try integer;
  v_lock_key text;
begin
  if p_profile is null or public.is_admin() then
    return;
  end if;

  v_lock_key := p_bucket || ':' || p_profile::text;
  for v_try in 1..20 loop
    if pg_try_advisory_xact_lock(hashtext('beun_write_rate'), hashtext(v_lock_key)) then
      v_locked := true;
      exit;
    end if;
    perform pg_sleep(0.05);
  end loop;
  if not v_locked then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  delete from app_private.write_rate_events
  where profile_id = p_profile
    and bucket = p_bucket
    and created_at <= now() - p_window;

  select count(*)::int into v_count
  from app_private.write_rate_events
  where profile_id = p_profile
    and bucket = p_bucket
    and created_at > now() - p_window;

  if v_count >= p_limit then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  insert into app_private.write_rate_events (profile_id, bucket, created_at)
  values (p_profile, p_bucket, now());

  -- Bounded global retention: only ~1/101 calls per key, max 500 rows, index-backed.
  if mod(abs(hashtext(v_lock_key)::bigint), 101) = 0 then
    delete from app_private.write_rate_events
    where id in (
      select id from app_private.write_rate_events
      where created_at <= now() - interval '7 days'
      limit 500
    );
  end if;
end;
$$;

create or replace function public.api_limit_quiz_attempts() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(new.profile_id, 'quiz_attempts', 10, interval '1 minute');
  return new;
end;
$$;

create or replace function public.api_limit_course_likes() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(new.user_id, 'course_likes', 60, interval '1 minute');
  return new;
end;
$$;

create or replace function public.api_limit_course_unlikes() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(old.user_id, 'course_unlikes', 60, interval '1 minute');
  return old;
end;
$$;

create or replace function public.api_limit_support_requests() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(new.user_id, 'support_requests', 5, interval '1 hour');
  return new;
end;
$$;

create or replace function public.api_limit_content_reports() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(new.profile_id, 'content_reports', 10, interval '1 hour');
  return new;
end;
$$;

create or replace function public.api_limit_enrollments() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(new.profile_id, 'enrollments', 30, interval '1 minute');
  return new;
end;
$$;

create or replace function public.api_limit_final_attempts() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  perform app_private.enforce_write_rate_limit(new.profile_id, 'final_attempts', 10, interval '1 minute');
  return new;
end;
$$;

create or replace function public.api_limit_assessment_submit() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    perform app_private.enforce_write_rate_limit(new.profile_id, 'assessment_submit', 20, interval '1 minute');
  end if;
  return new;
end;
$$;

create or replace function public.api_limit_avatar_uploads() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  -- Service-role/system storage operations have no auth.uid; user uploads do.
  if new.bucket_id = 'avatars' and new.owner is not null and auth.uid() is not null then
    perform app_private.enforce_write_rate_limit(new.owner, 'avatar_uploads', 10, interval '1 hour');
  end if;
  return new;
end;
$$;

-- AFTER triggers: ON CONFLICT DO NOTHING must not consume quota for a no-op retry.
drop trigger if exists trg_rate_course_likes on public.course_likes;
create trigger trg_rate_course_likes after insert on public.course_likes
for each row execute function public.api_limit_course_likes();

drop trigger if exists trg_rate_course_unlikes on public.course_likes;
create trigger trg_rate_course_unlikes after delete on public.course_likes
for each row execute function public.api_limit_course_unlikes();

drop trigger if exists trg_rate_support_requests on public.support_requests;
create trigger trg_rate_support_requests after insert on public.support_requests
for each row execute function public.api_limit_support_requests();

drop trigger if exists trg_rate_content_reports on public.content_reports;
create trigger trg_rate_content_reports after insert on public.content_reports
for each row execute function public.api_limit_content_reports();

drop trigger if exists trg_rate_enrollments on public.enrollments;
create trigger trg_rate_enrollments after insert on public.enrollments
for each row execute function public.api_limit_enrollments();

drop trigger if exists trg_rate_final_attempts on public.final_attempts;
create trigger trg_rate_final_attempts after insert on public.final_attempts
for each row execute function public.api_limit_final_attempts();

drop trigger if exists trg_rate_quiz_attempts on public.quiz_attempts;
create trigger trg_rate_quiz_attempts after insert on public.quiz_attempts
for each row execute function public.api_limit_quiz_attempts();

-- Submission transitions stay BEFORE UPDATE so the transition check sees OLD.
drop trigger if exists trg_rate_quiz_submit on public.quiz_attempts;
create trigger trg_rate_quiz_submit before update on public.quiz_attempts
for each row execute function public.api_limit_assessment_submit();

drop trigger if exists trg_rate_final_submit on public.final_attempts;
create trigger trg_rate_final_submit before update on public.final_attempts
for each row execute function public.api_limit_assessment_submit();

drop trigger if exists trg_rate_avatar_uploads on storage.objects;
create trigger trg_rate_avatar_uploads before insert or update on storage.objects
for each row execute function public.api_limit_avatar_uploads();

-- Trigger functions are not part of the client API surface.
revoke all on function public.api_limit_quiz_attempts() from public;
revoke all on function public.api_limit_course_likes() from public;
revoke all on function public.api_limit_course_unlikes() from public;
revoke all on function public.api_limit_support_requests() from public;
revoke all on function public.api_limit_content_reports() from public;
revoke all on function public.api_limit_enrollments() from public;
revoke all on function public.api_limit_final_attempts() from public;
revoke all on function public.api_limit_assessment_submit() from public;
revoke all on function public.api_limit_avatar_uploads() from public;
revoke all on function app_private.enforce_write_rate_limit(uuid, text, integer, interval) from public;
