-- 0005_storage_buckets_and_policies.sql
-- Beun Academy — Storage Buckets & Deny-by-Default RLS Policies
-- Buckets:
--   - course-covers (public read, content-manager write, 5 MB, image MIME allowlist)
--   - user-avatars  (private, owner folder <auth.uid()>/<file>, 2 MB, image MIME allowlist)
--   - lesson-media  (private, enrolled/published or content-manager read, 100 MB, media MIME allowlist)

BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'course-covers',
    'course-covers',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'user-avatars',
    'user-avatars',
    false,
    2097152,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'lesson-media',
    'lesson-media',
    false,
    104857600,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4', 'audio/mpeg']
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- 1. course-covers: intentionally public read; manager write only
DROP POLICY IF EXISTS storage_course_covers_public_read ON storage.objects;
CREATE POLICY storage_course_covers_public_read
  ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'course-covers');

DROP POLICY IF EXISTS storage_course_covers_manager_insert ON storage.objects;
CREATE POLICY storage_course_covers_manager_insert
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'course-covers'
    AND public.is_content_manager(auth.uid())
  );

DROP POLICY IF EXISTS storage_course_covers_manager_update ON storage.objects;
CREATE POLICY storage_course_covers_manager_update
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'course-covers'
    AND public.is_content_manager(auth.uid())
  )
  WITH CHECK (
    bucket_id = 'course-covers'
    AND public.is_content_manager(auth.uid())
  );

DROP POLICY IF EXISTS storage_course_covers_manager_delete ON storage.objects;
CREATE POLICY storage_course_covers_manager_delete
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'course-covers'
    AND public.is_content_manager(auth.uid())
  );

-- 2. user-avatars: strictly private per-user folder (<profile_id>/<filename>)
DROP POLICY IF EXISTS storage_user_avatars_owner_select ON storage.objects;
CREATE POLICY storage_user_avatars_owner_select
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'user-avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS storage_user_avatars_owner_insert ON storage.objects;
CREATE POLICY storage_user_avatars_owner_insert
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'user-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS storage_user_avatars_owner_update ON storage.objects;
CREATE POLICY storage_user_avatars_owner_update
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'user-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'user-avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS storage_user_avatars_owner_delete ON storage.objects;
CREATE POLICY storage_user_avatars_owner_delete
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'user-avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin(auth.uid())
    )
  );

-- 3. lesson-media: private, requires enrollment in published course (<course_id>/<lesson_id>/<file>) or content manager
DROP POLICY IF EXISTS storage_lesson_media_entitled_select ON storage.objects;
CREATE POLICY storage_lesson_media_entitled_select
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'lesson-media'
    AND (
      public.is_content_manager(auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.enrollments e
        JOIN public.courses c ON c.id = e.course_id
        WHERE e.profile_id = auth.uid()
          AND c.published = true
          AND e.course_id = (storage.foldername(name))[1]
      )
    )
  );

DROP POLICY IF EXISTS storage_lesson_media_manager_insert ON storage.objects;
CREATE POLICY storage_lesson_media_manager_insert
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lesson-media'
    AND public.is_content_manager(auth.uid())
  );

DROP POLICY IF EXISTS storage_lesson_media_manager_update ON storage.objects;
CREATE POLICY storage_lesson_media_manager_update
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'lesson-media'
    AND public.is_content_manager(auth.uid())
  )
  WITH CHECK (
    bucket_id = 'lesson-media'
    AND public.is_content_manager(auth.uid())
  );

DROP POLICY IF EXISTS storage_lesson_media_manager_delete ON storage.objects;
CREATE POLICY storage_lesson_media_manager_delete
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'lesson-media'
    AND public.is_content_manager(auth.uid())
  );

COMMIT;
