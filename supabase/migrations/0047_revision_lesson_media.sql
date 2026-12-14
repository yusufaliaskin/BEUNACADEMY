BEGIN;

-- Both names occur in existing blocks. A private object must have one identity.
CREATE OR REPLACE FUNCTION app_private.course_media_uri(p_payload jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v_url text := nullif(p_payload->>'url',''); v_uri text := nullif(p_payload->>'uri','');
BEGIN
  IF (v_url LIKE 'storage://course-media/%' OR v_uri LIKE 'storage://course-media/%')
     AND v_url IS NOT NULL AND v_uri IS NOT NULL AND v_url IS DISTINCT FROM v_uri THEN
    RAISE EXCEPTION 'course_media_conflicting_uri' USING ERRCODE='22023';
  END IF;
  IF v_uri LIKE 'storage://course-media/%' THEN RETURN v_uri; END IF;
  IF v_url LIKE 'storage://course-media/%' THEN RETURN v_url; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.can_access_course_media(p_path text, p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT public.has_active_account()
    AND p_path ~ '^courses/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*$'
    AND EXISTS (
      SELECT 1 FROM public.courses c WHERE c.id=split_part(p_path,'/',2)
      AND (
        EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
          WHERE m.course_id=c.id AND l.id=split_part(p_path,'/',3)
            AND (public.can_edit_course(c.id,auth.uid()) OR
              (NOT p_write AND c.published AND public.is_enrolled(c.id)
                AND EXISTS (SELECT 1 FROM public.lesson_blocks b WHERE b.lesson_id=l.id
                  AND (b.payload_json->>'uri'='storage://course-media/' || p_path
                    OR b.payload_json->>'url'='storage://course-media/' || p_path)
                  AND (nullif(b.payload_json->>'uri','') IS NULL
                    OR nullif(b.payload_json->>'url','') IS NULL
                    OR b.payload_json->>'uri'=b.payload_json->>'url')))))
        OR (c.published AND public.can_edit_course(c.id,auth.uid())
          AND NOT EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
            WHERE l.id=split_part(p_path,'/',3) AND m.course_id<>c.id)
          AND EXISTS (SELECT 1 FROM public.course_revisions r
            WHERE r.course_id=c.id AND r.created_by=auth.uid() AND r.status='draft'
              AND r.draft_state IN ('draft','changes_requested')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.snapshot_json->'lessons') l
                JOIN jsonb_array_elements(r.snapshot_json->'modules') m ON m->>'id'=l->>'module_id'
                WHERE l->>'id'=split_part(p_path,'/',3))))
      )
    );
$$;

CREATE OR REPLACE FUNCTION app_private.course_media_is_linked(p_path text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.lesson_blocks b
    WHERE ((b.payload_json->>'url') LIKE 'storage://course-media/%'
       AND b.payload_json->>'url'='storage://course-media/' || p_path)
       OR ((b.payload_json->>'uri') LIKE 'storage://course-media/%'
       AND b.payload_json->>'uri'='storage://course-media/' || p_path))
  OR EXISTS (SELECT 1 FROM public.course_revisions r,
    LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.snapshot_json->'blocks')='array'
      THEN r.snapshot_json->'blocks' ELSE '[]'::jsonb END) b
    WHERE r.status='draft' AND (b->'payload_json'->>'url'='storage://course-media/' || p_path
      OR b->'payload_json'->>'uri'='storage://course-media/' || p_path));
$$;

CREATE INDEX IF NOT EXISTS idx_lesson_blocks_course_media_uri ON public.lesson_blocks ((payload_json->>'uri'))
  WHERE (payload_json->>'uri') LIKE 'storage://course-media/%';

CREATE OR REPLACE FUNCTION public.guard_course_media_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_url text := app_private.course_media_uri(NEW.payload_json); v_path text; v_course_id text;
BEGIN
  IF v_url IS NULL THEN RETURN NEW; END IF;
  v_path := substr(v_url,length('storage://course-media/')+1);
  SELECT m.course_id INTO v_course_id FROM public.lessons l
    JOIN public.course_modules m ON m.id=l.module_id WHERE l.id=NEW.lesson_id;
  IF v_path !~ '^courses/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*$'
    OR split_part(v_path,'/',2) IS DISTINCT FROM v_course_id
    OR split_part(v_path,'/',3) IS DISTINCT FROM NEW.lesson_id THEN
    RAISE EXCEPTION 'course_media_path_mismatch' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM storage.objects WHERE bucket_id='course-media' AND name=v_path FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'course_media_not_found' USING ERRCODE='22023'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.course_media_uri(jsonb) FROM PUBLIC, anon, authenticated;

-- Foreign keys serialize snapshot attachment against concurrent object deletion.
CREATE TABLE IF NOT EXISTS app_private.revision_media_refs (
  revision_id uuid NOT NULL REFERENCES public.course_revisions(id) ON DELETE CASCADE,
  object_id uuid NOT NULL REFERENCES storage.objects(id) ON DELETE RESTRICT,
  PRIMARY KEY (revision_id,object_id)
);
CREATE INDEX IF NOT EXISTS idx_revision_media_refs_object ON app_private.revision_media_refs(object_id);
REVOKE ALL ON app_private.revision_media_refs FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION app_private.sync_revision_media_refs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b jsonb; v_url text; v_path text; v_object uuid;
BEGIN
  DELETE FROM app_private.revision_media_refs WHERE revision_id=NEW.id;
  IF NEW.status <> 'draft' THEN RETURN NEW; END IF;
  FOR b IN SELECT value FROM jsonb_array_elements(
    CASE WHEN jsonb_typeof(NEW.snapshot_json->'blocks')='array'
      THEN NEW.snapshot_json->'blocks' ELSE '[]'::jsonb END)
  LOOP
    v_url := app_private.course_media_uri(b->'payload_json');
    IF v_url IS NULL THEN CONTINUE; END IF;
    v_path := substr(v_url,length('storage://course-media/')+1);
    IF v_path !~ '^courses/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*$'
      OR split_part(v_path,'/',2) IS DISTINCT FROM NEW.course_id
      OR split_part(v_path,'/',3) IS DISTINCT FROM b->>'lesson_id'
      OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.snapshot_json->'lessons') l
        JOIN jsonb_array_elements(NEW.snapshot_json->'modules') m ON m->>'id'=l->>'module_id'
        WHERE l->>'id'=b->>'lesson_id') THEN
      RAISE EXCEPTION 'course_media_path_mismatch' USING ERRCODE='22023';
    END IF;
    SELECT id INTO v_object FROM storage.objects WHERE bucket_id='course-media' AND name=v_path FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'course_media_not_found' USING ERRCODE='22023'; END IF;
    INSERT INTO app_private.revision_media_refs(revision_id,object_id) VALUES(NEW.id,v_object) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.sync_revision_media_refs() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_sync_revision_media_refs ON public.course_revisions;
CREATE TRIGGER trg_sync_revision_media_refs AFTER UPDATE OF snapshot_json,status ON public.course_revisions
  FOR EACH ROW EXECUTE FUNCTION app_private.sync_revision_media_refs();

-- Captured legacy snapshots can already contain inconsistent aliases. Preserve
-- any extant objects on insert without making draft creation rewrite history;
-- subsequent edits pass the strict validator above.
CREATE OR REPLACE FUNCTION app_private.capture_revision_media_refs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.status='draft' THEN
    INSERT INTO app_private.revision_media_refs(revision_id,object_id)
    SELECT NEW.id,o.id FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(NEW.snapshot_json->'blocks')='array'
        THEN NEW.snapshot_json->'blocks' ELSE '[]'::jsonb END) b
      JOIN storage.objects o ON o.bucket_id='course-media'
        AND (b->'payload_json'->>'uri'='storage://course-media/' || o.name
          OR b->'payload_json'->>'url'='storage://course-media/' || o.name)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.capture_revision_media_refs() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_capture_revision_media_refs ON public.course_revisions;
CREATE TRIGGER trg_capture_revision_media_refs AFTER INSERT ON public.course_revisions
  FOR EACH ROW EXECUTE FUNCTION app_private.capture_revision_media_refs();
COMMIT;
