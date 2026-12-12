-- 0056_storage_bucket_parity.sql
-- Reconcile storage bucket definitions with the hosted project (verified read-only 2026-12-12):
--   course-covers  public  2 MB  png/jpeg/webp
--   lesson-images  public  2 MB  png/jpeg/webp
--   avatars        public  2 MB  png/jpeg/webp
--   brand-assets   public  1 MB  png
--   course-media   private 50 MB video/mp4,webm,quicktime + images + pdf
--
-- Local 0005 uses legacy names `user-avatars` (private, 2 MB) and `lesson-media`
-- (private, 100 MB). Those buckets do not exist hosted and the current client uses
-- `avatars` and `course-media`. This migration does NOT create aliases and does NOT
-- delete any bucket or object: if a database replayed 0001-0011 and has legacy
-- buckets, they stay untouched; migrate their objects manually if ever needed.
--
-- The upsert is explicit (no silent IF NOT EXISTS): target values are the recorded
-- hosted configuration, so an aligned database sees a no-op and a drifted one is
-- corrected. No object row is modified.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('course-covers', 'course-covers', true, 2097152, array['image/png','image/jpeg','image/webp']),
  ('lesson-images', 'lesson-images', true, 2097152, array['image/png','image/jpeg','image/webp']),
  ('avatars',       'avatars',       true, 2097152, array['image/png','image/jpeg','image/webp']),
  ('brand-assets',  'brand-assets',  true, 1048576, array['image/png']),
  ('course-media',  'course-media',  false, 52428800,
    array['video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Public read for the three public content buckets (matches the recorded hosted policy).
drop policy if exists beun_public_read_covers on storage.objects;
create policy beun_public_read_covers on storage.objects
  for select
  using (bucket_id in ('course-covers','lesson-images','avatars'));

-- Avatar objects are public-read through the bucket flag; writes stay owner-scoped
-- by the first path segment (avatars/<auth.uid()>/...). Matches hosted policies.
drop policy if exists beun_avatars_owner_insert on storage.objects;
create policy beun_avatars_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (auth.uid())::text);

drop policy if exists beun_avatars_owner_update on storage.objects;
create policy beun_avatars_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (auth.uid())::text);

drop policy if exists beun_avatars_owner_delete on storage.objects;
create policy beun_avatars_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (auth.uid())::text);

commit;
