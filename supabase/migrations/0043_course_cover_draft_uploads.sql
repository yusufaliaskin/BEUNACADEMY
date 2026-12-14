-- Course covers are public assets, but only editable draft courses may receive new covers.
-- New immutable keys avoid replacing an asset already referenced by a published catalog entry.
BEGIN;

DROP POLICY IF EXISTS storage_course_covers_manager_insert ON storage.objects;
DROP POLICY IF EXISTS storage_course_covers_manager_update ON storage.objects;
DROP POLICY IF EXISTS storage_course_covers_manager_delete ON storage.objects;

CREATE OR REPLACE FUNCTION public.can_upload_course_cover(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT p_name ~ '^courses/[A-Za-z0-9_-]+/covers/[0-9a-fA-F-]+\.(jpg|png|webp)$'
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = split_part(p_name, '/', 2)
        AND NOT c.published
        AND c.review_status IN ('draft', 'changes_requested')
        AND public.can_edit_course(c.id, auth.uid())
    )
$$;
REVOKE ALL ON FUNCTION public.can_upload_course_cover(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_upload_course_cover(text) TO authenticated;

DROP POLICY IF EXISTS storage_course_covers_draft_insert ON storage.objects;
CREATE POLICY storage_course_covers_draft_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'course-covers' AND public.can_upload_course_cover(name));

-- A permissive policy from an older shared migration cannot widen this gate.
DROP POLICY IF EXISTS storage_course_covers_scope_insert ON storage.objects;
CREATE POLICY storage_course_covers_scope_insert ON storage.objects AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'course-covers' OR public.can_upload_course_cover(name));

-- Keep objects append-only from clients; published and historical URLs remain stable.
DROP POLICY IF EXISTS storage_course_covers_no_client_update ON storage.objects;
CREATE POLICY storage_course_covers_no_client_update ON storage.objects AS RESTRICTIVE
  FOR UPDATE TO authenticated
  USING (bucket_id <> 'course-covers')
  WITH CHECK (bucket_id <> 'course-covers');

DROP POLICY IF EXISTS storage_course_covers_no_client_delete ON storage.objects;
CREATE POLICY storage_course_covers_no_client_delete ON storage.objects AS RESTRICTIVE
  FOR DELETE TO authenticated
  USING (bucket_id <> 'course-covers');

COMMIT;
