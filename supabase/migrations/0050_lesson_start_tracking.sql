-- 0050: Real lesson-start tracking.
--
-- The mobile client currently uses a local-only stub for markLessonStarted that
-- returns a synthetic progress row without persisting anything. This RPC
-- persists the start so text-only lessons (no video position save) record
-- in_progress on the server.
--
-- Idempotent: repeated calls keep the original started_at and never downgrade
-- a completed lesson. Enrollment and publication are enforced server-side.
-- Mirrors the auth/ownership checks of api_save_video_position (0017).

create or replace function public.api_start_lesson(
  p_lesson text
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
  if p_lesson is null or btrim(p_lesson) = '' then raise exception 'INVALID_LESSON'; end if;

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
    (v_uid, p_lesson, v_course, 'in_progress', 0, 0, 1, now(), now())
  on conflict (profile_id, lesson_id) do update set
    status = case when public.lesson_progress.status = 'completed' then 'completed' else 'in_progress' end,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    updated_at = now()
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.lesson_progress
    where profile_id = v_uid and lesson_id = p_lesson;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'profileId', v_row.profile_id,
    'lessonId', v_row.lesson_id,
    'courseId', v_row.course_id,
    'status', v_row.status,
    'progressPercent', v_row.progress_percent,
    'positionSeconds', v_row.position_seconds,
    'revision', v_row.revision,
    'startedAt', v_row.started_at,
    'completedAt', v_row.completed_at,
    'updatedAt', v_row.updated_at
  );
end;
$function$;

revoke all on function public.api_start_lesson(text) from public, anon;
grant execute on function public.api_start_lesson(text) to authenticated;
