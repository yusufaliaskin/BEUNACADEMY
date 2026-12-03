-- Mobile additive migration 0017: safe video playback position persistence.
-- lesson_progress has no client write policy; this SECURITY DEFINER RPC owns
-- authentication, enrollment and ownership checks, and never exposes other users.

create or replace function public.api_save_video_position(
  p_lesson text,
  p_position_seconds integer,
  p_revision integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_course text;
  v_published boolean;
  v_row public.lesson_progress;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_position_seconds is null or p_position_seconds < 0 or p_position_seconds > 86400 then
    raise exception 'INVALID_POSITION';
  end if;
  if p_revision is null or p_revision < 0 then raise exception 'INVALID_REVISION'; end if;

  select m.course_id, c.published into v_course, v_published
  from public.lessons l
  join public.course_modules m on m.id = l.module_id
  join public.courses c on c.id = m.course_id
  where l.id = p_lesson;

  if v_course is null then raise exception 'LESSON_NOT_FOUND'; end if;
  if v_published is not true then raise exception 'ACCESS_DENIED'; end if;
  if not exists (
    select 1 from public.enrollments e
    where e.profile_id = v_uid and e.course_id = v_course
  ) then
    raise exception 'ENROLLMENT_REQUIRED';
  end if;

  insert into public.lesson_progress
    (profile_id, lesson_id, course_id, status, progress_percent, position_seconds, revision, started_at, updated_at)
  values
    (v_uid, p_lesson, v_course, 'in_progress', 0, p_position_seconds, 1, now(), now())
  on conflict (profile_id, lesson_id) do update set
    position_seconds = excluded.position_seconds,
    status = case when public.lesson_progress.status = 'completed' then 'completed' else 'in_progress' end,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    updated_at = now(),
    revision = public.lesson_progress.revision + 1
  where p_revision >= public.lesson_progress.revision - 1;

  select * into v_row from public.lesson_progress
  where profile_id = v_uid and lesson_id = p_lesson;

  return jsonb_build_object(
    'lessonId', v_row.lesson_id,
    'positionSeconds', v_row.position_seconds,
    'revision', v_row.revision,
    'updatedAt', v_row.updated_at
  );
end;
$function$;

revoke all on function public.api_save_video_position(text, integer, integer) from public, anon;
grant execute on function public.api_save_video_position(text, integer, integer) to authenticated;
