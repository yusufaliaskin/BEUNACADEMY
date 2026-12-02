-- 0012_lesson_video_versions.sql
-- Canonical first-party lesson-video identity and immutable measured versions.
-- The trusted media pipeline must hash/measure bytes before calling the RPC;
-- this SQL validates the trusted caller, Storage row identity, metadata, and bounds.

BEGIN;

CREATE TABLE public.lesson_video_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  registration_id uuid NOT NULL,
  registration_hash text NOT NULL CHECK (registration_hash ~ '^[0-9a-f]{64}$'),
  storage_object_id uuid NOT NULL,
  bucket_id text NOT NULL DEFAULT 'lesson-media' CHECK (bucket_id = 'lesson-media'),
  object_path text NOT NULL,
  storage_updated_at timestamptz NOT NULL,
  mime_type text NOT NULL DEFAULT 'video/mp4' CHECK (mime_type = 'video/mp4'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 104857600),
  duration_ms integer NOT NULL CHECK (duration_ms > 0),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  is_current boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (lesson_id, version),
  UNIQUE (lesson_id, registration_id),
  UNIQUE (storage_object_id),
  UNIQUE (bucket_id, object_path)
);

CREATE UNIQUE INDEX lesson_video_versions_one_current_per_lesson
  ON public.lesson_video_versions (lesson_id)
  WHERE is_current;

CREATE INDEX lesson_video_versions_lesson_history
  ON public.lesson_video_versions (lesson_id, version DESC);

ALTER TABLE public.lesson_video_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lesson_video_versions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.lesson_video_versions TO authenticated;

DROP POLICY IF EXISTS lesson_video_versions_scoped_read ON public.lesson_video_versions;
CREATE POLICY lesson_video_versions_scoped_read
  ON public.lesson_video_versions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.lessons l
      JOIN public.course_modules cm ON cm.id = l.module_id
      JOIN public.courses c ON c.id = cm.course_id
      WHERE l.id = lesson_video_versions.lesson_id
        AND (
          public.is_content_manager(auth.uid())
          OR (
            lesson_video_versions.is_current
            AND c.published = true
            AND EXISTS (
              SELECT 1
              FROM public.enrollments e
              WHERE e.profile_id = auth.uid()
                AND e.course_id = cm.course_id
            )
          )
        )
    )
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.id = lesson_video_versions.storage_object_id
        AND o.bucket_id = lesson_video_versions.bucket_id
        AND o.name = lesson_video_versions.object_path
        AND o.updated_at = lesson_video_versions.storage_updated_at
        AND o.metadata ->> 'size' = lesson_video_versions.byte_size::text
        AND o.metadata ->> 'mimetype' = lesson_video_versions.mime_type
    )
  );

CREATE OR REPLACE FUNCTION public.guard_lesson_video_version_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'lesson_video_version_immutable' USING ERRCODE = '55000';
  END IF;

  IF ROW(
    NEW.id, NEW.lesson_id, NEW.version, NEW.registration_id, NEW.registration_hash,
    NEW.storage_object_id, NEW.bucket_id, NEW.object_path, NEW.storage_updated_at,
    NEW.mime_type, NEW.sha256, NEW.byte_size, NEW.duration_ms, NEW.verified_at, NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.id, OLD.lesson_id, OLD.version, OLD.registration_id, OLD.registration_hash,
    OLD.storage_object_id, OLD.bucket_id, OLD.object_path, OLD.storage_updated_at,
    OLD.mime_type, OLD.sha256, OLD.byte_size, OLD.duration_ms, OLD.verified_at, OLD.created_at
  ) THEN
    RAISE EXCEPTION 'lesson_video_version_immutable' USING ERRCODE = '55000';
  END IF;

  IF NEW.is_current IS DISTINCT FROM OLD.is_current
    AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'lesson_video_version_pin_forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER lesson_video_versions_immutable
  BEFORE UPDATE OR DELETE ON public.lesson_video_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_lesson_video_version_immutable();

CREATE OR REPLACE FUNCTION public.register_verified_lesson_video_version(
  p_lesson_id text,
  p_registration_id uuid,
  p_storage_object_id uuid,
  p_object_path text,
  p_sha256 text,
  p_byte_size bigint,
  p_duration_ms integer
)
RETURNS SETOF public.lesson_video_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, storage
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course_id text;
  v_lesson_type text;
  v_object record;
  v_folders text[];
  v_filename text;
  v_registration_hash text;
  v_existing public.lesson_video_versions;
  v_version integer;
  v_row public.lesson_video_versions;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'trusted_media_pipeline_required' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_lesson_id, '')), '') IS NULL
    OR p_registration_id IS NULL
    OR p_storage_object_id IS NULL
    OR p_byte_size IS NULL OR p_byte_size NOT BETWEEN 1 AND 104857600
    OR p_duration_ms IS NULL OR p_duration_ms <= 0
    OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_video_measurements' USING ERRCODE = '22023';
  END IF;

  SELECT cm.course_id, l.type
  INTO v_course_id, v_lesson_type
  FROM public.lessons l
  JOIN public.course_modules cm ON cm.id = l.module_id
  WHERE l.id = p_lesson_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'lesson_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_lesson_type <> 'video' THEN
    RAISE EXCEPTION 'lesson_is_not_video' USING ERRCODE = '22023';
  END IF;

  SELECT o.id, o.bucket_id, o.name, o.metadata, o.updated_at
  INTO v_object
  FROM storage.objects o
  WHERE o.id = p_storage_object_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'storage_object_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_object.bucket_id <> 'lesson-media' THEN
    RAISE EXCEPTION 'invalid_video_storage_object' USING ERRCODE = '22023';
  END IF;

  v_folders := storage.foldername(p_object_path);
  v_filename := split_part(coalesce(p_object_path, ''), '/', 3);
  IF p_object_path IS NULL
    OR v_object.name IS DISTINCT FROM p_object_path
    OR array_length(v_folders, 1) IS DISTINCT FROM 2
    OR v_folders[1] IS DISTINCT FROM v_course_id
    OR v_folders[2] IS DISTINCT FROM p_lesson_id
    OR v_filename IS NULL OR v_filename = '' OR v_filename IN ('.', '..')
    OR split_part(p_object_path, '/', 4) <> ''
    OR strpos(p_object_path, '//') > 0
    OR strpos(p_object_path, chr(92)) > 0
    OR p_object_path ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'storage_path_lesson_mismatch' USING ERRCODE = '22023';
  END IF;

  IF v_object.metadata ->> 'mimetype' IS DISTINCT FROM 'video/mp4'
    OR v_object.metadata ->> 'size' IS DISTINCT FROM p_byte_size::text THEN
    RAISE EXCEPTION 'storage_object_metadata_mismatch' USING ERRCODE = '22023';
  END IF;

  v_registration_hash := encode(
    sha256(convert_to(jsonb_build_array(
      p_lesson_id, p_storage_object_id, p_object_path, p_sha256, p_byte_size, p_duration_ms
    )::text, 'UTF8')),
    'hex'
  );

  PERFORM pg_advisory_xact_lock(hashtextextended('lesson-video:' || p_lesson_id, 0));

  SELECT * INTO v_existing
  FROM public.lesson_video_versions v
  WHERE v.lesson_id = p_lesson_id AND v.registration_id = p_registration_id;

  IF FOUND THEN
    IF v_existing.registration_hash IS DISTINCT FROM v_registration_hash THEN
      RAISE EXCEPTION 'registration_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN NEXT v_existing;
    RETURN;
  END IF;

  SELECT coalesce(max(v.version), 0) + 1
  INTO v_version
  FROM public.lesson_video_versions v
  WHERE v.lesson_id = p_lesson_id;

  UPDATE public.lesson_video_versions v
  SET is_current = false
  WHERE v.lesson_id = p_lesson_id AND v.is_current;

  INSERT INTO public.lesson_video_versions (
    lesson_id, version, registration_id, registration_hash, storage_object_id,
    object_path, storage_updated_at, sha256, byte_size, duration_ms, is_current
  )
  VALUES (
    p_lesson_id, v_version, p_registration_id, v_registration_hash, p_storage_object_id,
    p_object_path, v_object.updated_at, p_sha256, p_byte_size, p_duration_ms, true
  )
  RETURNING * INTO v_row;

  RETURN NEXT v_row;
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.register_verified_lesson_video_version(text, uuid, uuid, text, text, bigint, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_verified_lesson_video_version(text, uuid, uuid, text, text, bigint, integer)
  TO service_role;

COMMIT;
