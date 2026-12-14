BEGIN;

-- Older direct material mutations share the lesson block revision with the editor.
-- The definer RPC increments the revision once for its entire transaction.
CREATE OR REPLACE FUNCTION public.bump_direct_lesson_blocks_version()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE public.lessons SET blocks_version = blocks_version + 1
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.lesson_id ELSE NEW.lesson_id END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_direct_lesson_blocks_version ON public.lesson_blocks;
CREATE TRIGGER trg_direct_lesson_blocks_version
  AFTER INSERT OR UPDATE OR DELETE ON public.lesson_blocks
  FOR EACH ROW WHEN (current_user = 'authenticated')
  EXECUTE FUNCTION public.bump_direct_lesson_blocks_version();

REVOKE ALL ON FUNCTION public.bump_direct_lesson_blocks_version() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.api_save_lesson_blocks(
  p_lesson_id text,
  p_blocks jsonb,
  p_expected_version integer DEFAULT NULL,
  p_title text DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_version integer;
  v_count integer;
  v_max_position integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_active_account()
    OR NOT public.can_edit_lesson(p_lesson_id, auth.uid()) THEN
    RAISE EXCEPTION 'lesson_edit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_blocks) IS DISTINCT FROM 'array'
    OR coalesce(p_expected_version, 1) < 1
    OR (p_title IS NOT NULL AND btrim(p_title) = '') THEN
    RAISE EXCEPTION 'invalid_lesson_blocks' USING ERRCODE = '22023';
  END IF;
  v_count := jsonb_array_length(p_blocks);
  IF v_count > 500 OR pg_column_size(p_blocks) > 4194304 THEN
    RAISE EXCEPTION 'invalid_lesson_blocks' USING ERRCODE = '22023';
  END IF;

  SELECT c.* INTO v_course
  FROM public.lessons AS l
  JOIN public.course_modules AS m ON m.id = l.module_id
  JOIN public.courses AS c ON c.id = m.course_id
  WHERE l.id = p_lesson_id
  FOR UPDATE OF c NOWAIT;
  IF NOT FOUND OR NOT public.can_edit_lesson(p_lesson_id, auth.uid()) THEN
    RAISE EXCEPTION 'lesson_edit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_course.published OR v_course.review_status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;
  SELECT l.blocks_version INTO v_version FROM public.lessons AS l WHERE l.id = p_lesson_id FOR UPDATE NOWAIT;
  IF p_expected_version IS NOT NULL AND v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'stale_lesson_blocks' USING ERRCODE = '40001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_blocks) AS input(block)
    WHERE jsonb_typeof(block) IS DISTINCT FROM 'object'
      OR coalesce(block->>'type', '') !~ '^[a-z][a-z0-9_-]{0,63}$'
      OR jsonb_typeof(block->'payload') IS DISTINCT FROM 'object'
      OR (block->>'id' IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.lesson_blocks AS current
        WHERE current.id = block->>'id' AND current.lesson_id = p_lesson_id
      ))
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_blocks) AS input(block)
    WHERE block->>'id' IS NOT NULL
    GROUP BY block->>'id' HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'invalid_lesson_blocks' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.lesson_blocks AS current
  WHERE current.lesson_id = p_lesson_id AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_blocks) AS input(block) WHERE block->>'id' = current.id
  );

  -- Temporarily move existing rows outside both the old and new positions. This
  -- preserves block IDs and handles arbitrary reorderings under the unique key.
  SELECT greatest(coalesce(max(position), 0), v_count) INTO v_max_position
  FROM public.lesson_blocks WHERE lesson_id = p_lesson_id;
  IF v_max_position > 2147483647 - v_count THEN
    RAISE EXCEPTION 'invalid_lesson_blocks' USING ERRCODE = '22023';
  END IF;
  UPDATE public.lesson_blocks AS current SET position = v_max_position + input.position::integer
  FROM jsonb_array_elements(p_blocks) WITH ORDINALITY AS input(block, position)
  WHERE current.lesson_id = p_lesson_id AND current.id = input.block->>'id';

  UPDATE public.lesson_blocks AS current
  SET position = input.position::integer, type = input.block->>'type', payload_json = input.block->'payload'
  FROM jsonb_array_elements(p_blocks) WITH ORDINALITY AS input(block, position)
  WHERE current.lesson_id = p_lesson_id AND current.id = input.block->>'id';

  INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)
  SELECT 'blk-' || gen_random_uuid()::text, p_lesson_id, block->>'type', position::integer, block->'payload'
  FROM jsonb_array_elements(p_blocks) WITH ORDINALITY AS input(block, position)
  WHERE block->>'id' IS NULL;

  UPDATE public.lessons SET title = coalesce(p_title, title), blocks_version = blocks_version + 1
  WHERE id = p_lesson_id;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.api_save_lesson_blocks(text, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_lesson_blocks(text, jsonb, integer, text) TO authenticated;

-- Legacy material operations still write a single block via RLS. Invalidate any
-- older full-editor baseline when those changes commit, within the same transaction.
CREATE OR REPLACE FUNCTION public.bump_lesson_blocks_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'authenticated' THEN
    UPDATE public.lessons SET blocks_version = blocks_version + 1
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.lesson_id ELSE NEW.lesson_id END;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_lesson_blocks_version ON public.lesson_blocks;
CREATE TRIGGER trg_lesson_blocks_version
AFTER INSERT OR UPDATE OR DELETE ON public.lesson_blocks
FOR EACH ROW EXECUTE FUNCTION public.bump_lesson_blocks_version();
REVOKE ALL ON FUNCTION public.bump_lesson_blocks_version() FROM PUBLIC, anon, authenticated;

COMMIT;
