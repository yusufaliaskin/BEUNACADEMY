-- V14 abuse protection: user-scoped, server-side write rate limits.
--
-- Reuses the existing app_private.write_rate_events ledger and
-- enforce_write_rate_limit() helper. Client cooldowns are not security controls;
-- these triggers run inside the database transaction, so direct PostgREST/RPC
-- calls are subject to the same limits.
--
-- Limits are intentionally generous for normal learners and bypassed for admins.

create index if not exists idx_write_rate_events_created
  on app_private.write_rate_events (created_at);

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
begin
  if p_profile is null or public.is_admin() then
    return;
  end if;

  -- Bound ledger growth: expired events belong to every user, not only the caller.
  delete from app_private.write_rate_events
  where created_at <= now() - interval '7 days';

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
  if new.bucket_id = 'avatars' and new.owner is not null then
    perform app_private.enforce_write_rate_limit(new.owner, 'avatar_uploads', 10, interval '1 hour');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_course_likes on public.course_likes;
create trigger trg_rate_course_likes before insert on public.course_likes
for each row execute function public.api_limit_course_likes();

drop trigger if exists trg_rate_support_requests on public.support_requests;
create trigger trg_rate_support_requests before insert on public.support_requests
for each row execute function public.api_limit_support_requests();

drop trigger if exists trg_rate_content_reports on public.content_reports;
create trigger trg_rate_content_reports before insert on public.content_reports
for each row execute function public.api_limit_content_reports();

drop trigger if exists trg_rate_enrollments on public.enrollments;
create trigger trg_rate_enrollments before insert on public.enrollments
for each row execute function public.api_limit_enrollments();

drop trigger if exists trg_rate_final_attempts on public.final_attempts;
create trigger trg_rate_final_attempts before insert on public.final_attempts
for each row execute function public.api_limit_final_attempts();

drop trigger if exists trg_rate_quiz_submit on public.quiz_attempts;
create trigger trg_rate_quiz_submit before update on public.quiz_attempts
for each row execute function public.api_limit_assessment_submit();

drop trigger if exists trg_rate_final_submit on public.final_attempts;
create trigger trg_rate_final_submit before update on public.final_attempts
for each row execute function public.api_limit_assessment_submit();

drop trigger if exists trg_rate_avatar_uploads on storage.objects;
create trigger trg_rate_avatar_uploads before insert or update on storage.objects
for each row execute function public.api_limit_avatar_uploads();
