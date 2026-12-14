BEGIN;

-- Reordering is a draft-only, all-or-nothing operation. The parent course row
-- serializes every curriculum write and the temporary range avoids collisions
-- with UNIQUE(parent_id, position) while arbitrary permutations are applied.
CREATE OR REPLACE FUNCTION public.api_reorder_course_modules(p_course_id text, p_module_ids jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_count integer;
  v_max integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_active_account()
    OR NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'course_edit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_module_ids) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_module_order' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_module_ids) e(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string')
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_module_ids) e(id) GROUP BY id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'invalid_module_order' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id FOR UPDATE NOWAIT;
  IF NOT FOUND OR NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'course_edit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_course.published OR v_course.review_status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;

  SELECT count(*)::integer, coalesce(max(position), 0) INTO v_count, v_max
  FROM public.course_modules WHERE course_id = p_course_id;
  IF jsonb_array_length(p_module_ids) <> v_count OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_module_ids) supplied(id)
    WHERE NOT EXISTS (SELECT 1 FROM public.course_modules m WHERE m.id = supplied.id AND m.course_id = p_course_id)
  ) THEN
    RAISE EXCEPTION 'invalid_module_order' USING ERRCODE = '22023';
  END IF;
  IF v_max > 2147483647 - v_count THEN
    RAISE EXCEPTION 'invalid_module_order' USING ERRCODE = '22023';
  END IF;
  UPDATE public.course_modules m SET position = v_max + supplied.ordinality::integer
  FROM jsonb_array_elements_text(p_module_ids) WITH ORDINALITY supplied(id, ordinality)
  WHERE m.id = supplied.id AND m.course_id = p_course_id;
  UPDATE public.course_modules m SET position = supplied.ordinality::integer
  FROM jsonb_array_elements_text(p_module_ids) WITH ORDINALITY supplied(id, ordinality)
  WHERE m.id = supplied.id AND m.course_id = p_course_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.api_reorder_module_lessons(p_module_id text, p_lesson_ids jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_course_id text;
  v_count integer;
  v_max integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_active_account() THEN
    RAISE EXCEPTION 'lesson_edit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_lesson_ids) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_lesson_order' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lesson_ids) e(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string')
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_lesson_ids) e(id) GROUP BY id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'invalid_lesson_order' USING ERRCODE = '22023';
  END IF;

  SELECT m.course_id INTO v_course_id FROM public.course_modules m WHERE m.id = p_module_id;
  SELECT * INTO v_course FROM public.courses WHERE id = v_course_id FOR UPDATE NOWAIT;
  IF NOT FOUND OR NOT public.can_edit_course(v_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'lesson_edit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_course.published OR v_course.review_status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;
  SELECT count(*)::integer, coalesce(max(position), 0) INTO v_count, v_max
  FROM public.lessons WHERE module_id = p_module_id;
  IF jsonb_array_length(p_lesson_ids) <> v_count OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_lesson_ids) supplied(id)
    WHERE NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.id = supplied.id AND l.module_id = p_module_id)
  ) THEN
    RAISE EXCEPTION 'invalid_lesson_order' USING ERRCODE = '22023';
  END IF;
  IF v_max > 2147483647 - v_count THEN
    RAISE EXCEPTION 'invalid_lesson_order' USING ERRCODE = '22023';
  END IF;
  UPDATE public.lessons l SET position = v_max + supplied.ordinality::integer
  FROM jsonb_array_elements_text(p_lesson_ids) WITH ORDINALITY supplied(id, ordinality)
  WHERE l.id = supplied.id AND l.module_id = p_module_id;
  UPDATE public.lessons l SET position = supplied.ordinality::integer
  FROM jsonb_array_elements_text(p_lesson_ids) WITH ORDINALITY supplied(id, ordinality)
  WHERE l.id = supplied.id AND l.module_id = p_module_id;
END;
$$;

REVOKE ALL ON FUNCTION public.api_reorder_course_modules(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_reorder_module_lessons(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_reorder_course_modules(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_reorder_module_lessons(text, jsonb) TO authenticated;

COMMIT;
