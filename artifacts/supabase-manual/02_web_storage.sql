-- BEÜN Academy Web — Supabase Storage buckets and policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('course-covers', 'course-covers', true, 2097152, ARRAY['image/png','image/jpeg','image/webp']),
  ('lesson-images', 'lesson-images', true, 2097152, ARRAY['image/png','image/jpeg','image/webp']),
  ('avatars', 'avatars', true, 2097152, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS beun_public_read_covers ON storage.objects;
CREATE POLICY beun_public_read_covers ON storage.objects FOR SELECT
  USING (bucket_id IN ('course-covers','lesson-images','avatars'));

DROP POLICY IF EXISTS beun_admin_write_covers ON storage.objects;
CREATE POLICY beun_admin_write_covers ON storage.objects FOR ALL
  USING (bucket_id IN ('course-covers','lesson-images','avatars') AND public.is_admin())
  WITH CHECK (bucket_id IN ('course-covers','lesson-images','avatars') AND public.is_admin());
