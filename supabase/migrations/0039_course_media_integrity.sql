-- Scope private course media to its lesson, enrollment, and published reference.
BEGIN;

CREATE INDEX IF NOT EXISTS idx_lesson_blocks_course_media_url
  ON public.lesson_blocks ((payload_json ->> 'url'))
  WHERE (payload_json ->> 'url') LIKE 'storage://course-media/%';

CREATE OR REPLACE FUNCTION app_private.course_media_is_linked(p_path text)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lesson_blocks AS b
    WHERE (b.payload_json ->> 'url') LIKE 'storage://course-media/%'
      AND b.payload_json ->> 'url' = 'storage://course-media/' || p_path
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_course_media(p_path text, p_write boolean)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.has_active_account()
    AND p_path ~ '^courses/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*$'
    AND EXISTS (
      SELECT 1 FROM public.courses AS c
      JOIN public.course_modules AS m ON m.course_id = c.id
      JOIN public.lessons AS l ON l.module_id = m.id
      WHERE c.id = split_part(p_path, '/', 2) AND l.id = split_part(p_path, '/', 3)
        AND (
          public.can_edit_course(c.id, auth.uid())
          OR (NOT p_write AND c.published AND public.is_enrolled(c.id) AND EXISTS (
            SELECT 1 FROM public.lesson_blocks AS b
            WHERE b.lesson_id = l.id AND (b.payload_json ->> 'url') LIKE 'storage://course-media/%'
              AND b.payload_json ->> 'url' = 'storage://course-media/' || p_path
          ))
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_remove_course_media(p_path text)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.can_access_course_media(p_path, true) AND NOT app_private.course_media_is_linked(p_path);
$$;

DROP POLICY IF EXISTS course_media_read ON storage.objects;
DROP POLICY IF EXISTS course_media_write ON storage.objects;
DROP POLICY IF EXISTS course_media_update ON storage.objects;
DROP POLICY IF EXISTS course_media_delete ON storage.objects;

CREATE POLICY course_media_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'course-media' AND public.can_access_course_media(name, false));
CREATE POLICY course_media_write ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'course-media' AND public.can_access_course_media(name, true));

-- Objects have generated unique paths. A successful replacement creates a new path.
-- Detached objects may be removed through Storage by their authorized editor.
CREATE POLICY course_media_delete ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'course-media'
    AND public.can_remove_course_media(name)
  );

CREATE OR REPLACE FUNCTION public.guard_linked_course_media()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.bucket_id = 'course-media' AND app_private.course_media_is_linked(OLD.name) THEN
    RAISE EXCEPTION 'course_media_in_use' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_linked_course_media ON storage.objects;
CREATE TRIGGER trg_linked_course_media BEFORE UPDATE OR DELETE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.guard_linked_course_media();

CREATE OR REPLACE FUNCTION public.guard_course_media_reference()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_url text := NEW.payload_json ->> 'url';
  v_path text;
  v_course_id text;
BEGIN
  IF v_url IS NULL OR v_url NOT LIKE 'storage://course-media/%' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND v_url IS NOT DISTINCT FROM (OLD.payload_json ->> 'url') THEN RETURN NEW; END IF;

  v_path := substr(v_url, length('storage://course-media/') + 1);
  SELECT m.course_id INTO v_course_id FROM public.lessons AS l
  JOIN public.course_modules AS m ON m.id = l.module_id WHERE l.id = NEW.lesson_id;
  IF v_path !~ '^courses/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*$'
    OR split_part(v_path, '/', 2) IS DISTINCT FROM v_course_id
    OR split_part(v_path, '/', 3) IS DISTINCT FROM NEW.lesson_id
  THEN
    RAISE EXCEPTION 'course_media_path_mismatch' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM storage.objects WHERE bucket_id = 'course-media' AND name = v_path FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'course_media_not_found' USING ERRCODE = '22023'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_course_media_reference ON public.lesson_blocks;
CREATE TRIGGER trg_course_media_reference BEFORE INSERT OR UPDATE OF payload_json ON public.lesson_blocks
  FOR EACH ROW EXECUTE FUNCTION public.guard_course_media_reference();

-- Restrictive coverage applies even if a hosted instance has older permissive Storage policies.
DROP POLICY IF EXISTS course_media_no_client_overwrite ON storage.objects;
CREATE POLICY course_media_no_client_overwrite ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'course-media') WITH CHECK (bucket_id <> 'course-media');
DROP POLICY IF EXISTS private_storage_active_account ON storage.objects;
CREATE POLICY private_storage_active_account ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id NOT IN ('course-media','lesson-media','user-avatars','project-submissions')
         OR (SELECT public.has_active_account()))
  WITH CHECK (bucket_id NOT IN ('course-media','lesson-media','user-avatars','project-submissions')
              OR (SELECT public.has_active_account()));

DO $$
BEGIN
  IF to_regclass('public.lesson_video_versions') IS NOT NULL THEN
    DROP POLICY IF EXISTS lesson_video_versions_scoped_read ON public.lesson_video_versions;
    CREATE POLICY lesson_video_versions_scoped_read ON public.lesson_video_versions
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.lessons l
          JOIN public.course_modules m ON m.id = l.module_id
          JOIN public.courses c ON c.id = m.course_id
          WHERE l.id = lesson_video_versions.lesson_id
            AND (
              public.can_edit_course(c.id, auth.uid())
              OR (lesson_video_versions.is_current AND c.published AND public.is_enrolled(c.id))
            )
        )
        AND EXISTS (
          SELECT 1 FROM storage.objects o
          WHERE o.id = lesson_video_versions.storage_object_id
            AND o.bucket_id = lesson_video_versions.bucket_id
            AND o.name = lesson_video_versions.object_path
            AND o.updated_at = lesson_video_versions.storage_updated_at
            AND o.metadata ->> 'size' = lesson_video_versions.byte_size::text
            AND o.metadata ->> 'mimetype' = lesson_video_versions.mime_type
        )
      );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_private.course_media_is_linked(text), public.can_access_course_media(text,boolean),
  public.can_remove_course_media(text),
  public.guard_linked_course_media(), public.guard_course_media_reference() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_remove_course_media(text), public.can_access_course_media(text,boolean)
  TO authenticated;

COMMIT;
