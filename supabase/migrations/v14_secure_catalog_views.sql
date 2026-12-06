-- V14 security hardening: public catalog view must honor caller RLS.
--
-- Before: v_course_catalog was created by the owner without security_invoker,
-- so it executed with owner rights and bypassed courses RLS. Anonymous callers
-- could read unpublished/draft course rows (title, description, instructor,
-- counts) through PostgREST even though the table policy hides them.
--
-- After: the view executes with the caller's rights, so anon/students only see
-- published rows while Studio admins keep seeing drafts via the existing
-- `published OR is_admin()` table policy.
--
-- Like totals intentionally come from the aggregate course_like_counts view:
-- course_likes RLS only exposes a user's own likes, so an invoker subquery
-- would report private per-user counts instead of the public total.

create or replace view public.v_course_catalog
with (security_invoker = true)
as
select
  c.id,
  c.slug,
  c.category_id,
  cat.slug as category_slug,
  cat.name as category_name,
  cat.accent as category_accent,
  c.title,
  c.subtitle,
  c.description,
  c.cover_key,
  c.difficulty,
  c.language,
  c.estimated_minutes,
  c.skills_json,
  c.outcomes_json,
  c.instructor_name,
  c.published,
  c.content_version,
  c.published_at,
  c.created_at,
  c.updated_at,
  (select count(*)::integer from public.course_modules m where m.course_id = c.id) as module_count,
  (
    select count(*)::integer
    from public.lessons l
    join public.course_modules m on m.id = l.module_id
    where m.course_id = c.id
  ) as lesson_count,
  (
    select coalesce(sum(l.estimated_minutes), 0)::integer
    from public.lessons l
    join public.course_modules m on m.id = l.module_id
    where m.course_id = c.id
  ) as total_minutes,
  c.search_vector,
  public.course_enrollment_count(c.id) as enrollments_count,
  c.prerequisites_json,
  c.target_audience,
  c.instructor_title,
  coalesce((select lc.like_count::integer from public.course_like_counts lc where lc.course_id = c.id), 0) as like_count
from public.courses c
left join public.categories cat on cat.id = c.category_id;

comment on view public.v_course_catalog is
  'Caller-rights published catalog. RLS on base tables decides visibility (anon/students: published only; admins: drafts). Like totals are the public aggregate only.';

comment on view public.course_like_counts is
  'Owner-rights aggregate: published-course like totals only. Exposes no user identifiers or per-user like rows; intentionally bypasses course_likes RLS only for counting.';

-- Least privilege: read-only for client roles, no TRIGGER/TRUNCATE grants.
revoke all on public.v_course_catalog from anon, authenticated;
grant select on public.v_course_catalog to anon, authenticated;
revoke all on public.course_like_counts from anon, authenticated;
grant select on public.course_like_counts to anon, authenticated;
