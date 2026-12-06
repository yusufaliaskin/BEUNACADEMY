-- V14F Advisor 0028: anonymous catalog must not execute is_admin().
-- Public-facing SELECT policies are split by role; authenticated keeps admin draft access.
-- Enrollment count moves to app_private and is called by the invoker catalog view.

create or replace function app_private.course_enrollment_count(p_course_id text)
returns integer
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select count(*)::int
  from public.enrollments e
  join public.courses c on c.id = e.course_id
  where e.course_id = p_course_id and (c.published or public.is_admin());
$$;
revoke all on function app_private.course_enrollment_count(text) from public;
grant execute on function app_private.course_enrollment_count(text) to anon, authenticated;

create or replace view public.v_course_catalog
with (security_invoker = true)
as
select
  c.id, c.slug, c.category_id, cat.slug as category_slug, cat.name as category_name, cat.accent as category_accent,
  c.title, c.subtitle, c.description, c.cover_key, c.difficulty, c.language, c.estimated_minutes,
  c.skills_json, c.outcomes_json, c.instructor_name, c.published, c.content_version, c.published_at,
  c.created_at, c.updated_at,
  (select count(*)::integer from public.course_modules m where m.course_id = c.id) as module_count,
  (select count(*)::integer from public.lessons l join public.course_modules m on m.id = l.module_id where m.course_id = c.id) as lesson_count,
  (select coalesce(sum(l.estimated_minutes),0)::integer from public.lessons l join public.course_modules m on m.id = l.module_id where m.course_id = c.id) as total_minutes,
  c.search_vector,
  app_private.course_enrollment_count(c.id) as enrollments_count,
  c.prerequisites_json, c.target_audience, c.instructor_title,
  coalesce((select lc.like_count::integer from public.course_like_counts lc where lc.course_id = c.id), 0) as like_count
from public.courses c
left join public.categories cat on cat.id = c.category_id;
revoke all on public.v_course_catalog from anon, authenticated;
grant select on public.v_course_catalog to anon, authenticated;

revoke execute on function public.course_enrollment_count(text) from anon;
revoke execute on function public.is_admin() from anon;

-- Courses: anon published only; authenticated keeps admin drafts.
drop policy if exists p_courses_read on public.courses;
create policy p_courses_read_anon on public.courses for select to anon using (published);
create policy p_courses_read_auth on public.courses for select to authenticated using (published or is_admin());
drop policy if exists p_courses_write on public.courses;
create policy p_courses_insert on public.courses for insert to authenticated with check (is_admin());
create policy p_courses_update on public.courses for update to authenticated using (is_admin()) with check (is_admin());
create policy p_courses_delete on public.courses for delete to authenticated using (is_admin());

drop policy if exists p_modules_read on public.course_modules;
create policy p_modules_read_anon on public.course_modules for select to anon
  using (exists (select 1 from public.courses c where c.id = course_modules.course_id and c.published));
create policy p_modules_read_auth on public.course_modules for select to authenticated
  using (exists (select 1 from public.courses c where c.id = course_modules.course_id and (c.published or is_admin())));

drop policy if exists p_lessons_read on public.lessons;
create policy p_lessons_read_anon on public.lessons for select to anon
  using (exists (select 1 from public.course_modules m join public.courses c on c.id = m.course_id where m.id = lessons.module_id and c.published));
create policy p_lessons_read_auth on public.lessons for select to authenticated
  using (exists (select 1 from public.course_modules m join public.courses c on c.id = m.course_id where m.id = lessons.module_id and (c.published or is_admin())));

drop policy if exists p_blocks_read on public.lesson_blocks;
create policy p_blocks_read_anon on public.lesson_blocks for select to anon
  using (exists (select 1 from public.lessons l join public.course_modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
    where l.id = lesson_blocks.lesson_id and c.published and l.preview));
create policy p_blocks_read_auth on public.lesson_blocks for select to authenticated
  using (is_admin() or exists (select 1 from public.lessons l join public.course_modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
    where l.id = lesson_blocks.lesson_id and c.published and (l.preview or exists (select 1 from public.enrollments e where e.profile_id = auth.uid() and e.course_id = c.id))));

drop policy if exists p_lesson_assets_read on public.lesson_assets;
create policy p_lesson_assets_read_anon on public.lesson_assets for select to anon
  using (exists (select 1 from public.lessons l join public.course_modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
    where l.id = lesson_assets.lesson_id and c.published and l.preview));
create policy p_lesson_assets_read_auth on public.lesson_assets for select to authenticated
  using (is_admin() or exists (select 1 from public.lessons l join public.course_modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
    where l.id = lesson_assets.lesson_id and c.published and (l.preview or exists (select 1 from public.enrollments e where e.profile_id = auth.uid() and e.course_id = c.id))));

drop policy if exists p_paths_read on public.learning_paths;
create policy p_paths_read_anon on public.learning_paths for select to anon using (published);
create policy p_paths_read_auth on public.learning_paths for select to authenticated using (published or is_admin());

drop policy if exists p_path_courses_read on public.learning_path_courses;
create policy p_path_courses_read_anon on public.learning_path_courses for select to anon
  using (exists (select 1 from public.learning_paths lp where lp.id = learning_path_courses.path_id and lp.published));
create policy p_path_courses_read_auth on public.learning_path_courses for select to authenticated
  using (is_admin() or exists (select 1 from public.learning_paths lp where lp.id = learning_path_courses.path_id and lp.published));

drop policy if exists p_finals_read on public.course_finals;
create policy p_finals_read on public.course_finals for select to authenticated
  using (is_admin() or (published and exists (select 1 from public.courses c where c.id = course_finals.course_id and c.published and is_enrolled(c.id))));

drop policy if exists p_projects_read on public.mini_projects;
create policy p_projects_read on public.mini_projects for select to authenticated
  using (is_admin() or (published and is_enrolled(course_id)));

drop policy if exists p_notifications_read on public.notifications;
create policy p_notifications_read_anon on public.notifications for select to anon using (audience = 'all');
create policy p_notifications_read_auth on public.notifications for select to authenticated
  using (audience = 'all' or user_id = auth.uid() or is_admin());

drop policy if exists p_questions_read on public.questions;
create policy p_questions_read_anon on public.questions for select to anon
  using (exists (select 1 from public.quizzes q join public.courses c on c.id = q.course_id where q.id = questions.quiz_id and c.published));
create policy p_questions_read_auth on public.questions for select to authenticated
  using (exists (select 1 from public.quizzes q join public.courses c on c.id = q.course_id where q.id = questions.quiz_id and (c.published or is_admin())));

drop policy if exists p_quizzes_read on public.quizzes;
create policy p_quizzes_read_anon on public.quizzes for select to anon
  using (exists (select 1 from public.courses c where c.id = quizzes.course_id and c.published));
create policy p_quizzes_read_auth on public.quizzes for select to authenticated
  using (exists (select 1 from public.courses c where c.id = quizzes.course_id and (c.published or is_admin())));

-- Profile/legal admin-only writes and profile reads.
drop policy if exists p_categories_write on public.categories;
create policy p_categories_insert on public.categories for insert to authenticated with check (is_admin());
create policy p_categories_update on public.categories for update to authenticated using (is_admin()) with check (is_admin());
create policy p_categories_delete on public.categories for delete to authenticated using (is_admin());

drop policy if exists p_revisions_admin on public.course_revisions;
create policy p_revisions_insert on public.course_revisions for insert to authenticated with check (is_admin());
create policy p_revisions_update on public.course_revisions for update to authenticated using (is_admin()) with check (is_admin());
create policy p_revisions_delete on public.course_revisions for delete to authenticated using (is_admin());

drop policy if exists p_profiles_self on public.profiles;
create policy p_profiles_self on public.profiles for select to authenticated using (id = auth.uid() or is_admin());
drop policy if exists p_profiles_update on public.profiles;
create policy p_profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
