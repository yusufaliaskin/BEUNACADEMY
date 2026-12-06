-- V13F: expose the public like aggregate on the catalog view so "most liked"
-- sorting is deterministic across every published course, not just one page.
CREATE OR REPLACE VIEW public.v_course_catalog AS
 SELECT c.id,
    c.slug,
    c.category_id,
    cat.slug AS category_slug,
    cat.name AS category_name,
    cat.accent AS category_accent,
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
    ( SELECT count(*)::integer AS count
           FROM course_modules m
          WHERE m.course_id = c.id) AS module_count,
    ( SELECT count(*)::integer AS count
           FROM lessons l
             JOIN course_modules m ON m.id = l.module_id
          WHERE m.course_id = c.id) AS lesson_count,
    ( SELECT COALESCE(sum(l.estimated_minutes), 0::bigint)::integer AS "coalesce"
           FROM lessons l
             JOIN course_modules m ON m.id = l.module_id
          WHERE m.course_id = c.id) AS total_minutes,
    c.search_vector,
    course_enrollment_count(c.id) AS enrollments_count,
    c.prerequisites_json,
    c.target_audience,
    c.instructor_title,
    COALESCE(( SELECT count(*)::integer AS count
           FROM course_likes l
          WHERE l.course_id = c.id), 0) AS like_count
   FROM courses c
     LEFT JOIN categories cat ON cat.id = c.category_id;

GRANT SELECT ON public.v_course_catalog TO anon, authenticated;
