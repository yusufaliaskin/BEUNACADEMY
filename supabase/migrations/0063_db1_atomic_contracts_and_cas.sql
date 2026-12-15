-- 0063_db1_atomic_contracts_and_cas.sql — DB1 atomic RPC contracts, CAS, idempotency & submit hardening (A03).
-- Additive migration only. Preserves 0001..0062 history.
-- Covers: V19-28, V19-39, V19-40, V19-41, V19-42, A02-NEW-01, A02-NEW-02, DB-SEM-01..04, DB-SEM-09..10, OFF3.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Harden public.operation_idempotency (scoped per profile + function + op)
-- ---------------------------------------------------------------------------
ALTER TABLE public.operation_idempotency
  ADD COLUMN IF NOT EXISTS function_name text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS operation_kind text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS response_json jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.operation_idempotency
  DROP CONSTRAINT IF EXISTS operation_idempotency_profile_id_operation_id_key;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'operation_idempotency'
      AND c.conname = 'operation_idempotency_pkey'
      AND pg_catalog.pg_get_constraintdef(c.oid) = 'PRIMARY KEY (profile_id, operation_id)'
  ) THEN
    ALTER TABLE public.operation_idempotency DROP CONSTRAINT operation_idempotency_pkey;
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'operation_idempotency'
      AND c.conname = 'operation_idempotency_profile_fn_op_key'
  ) THEN
    ALTER TABLE public.operation_idempotency
      ADD CONSTRAINT operation_idempotency_profile_fn_op_key
      UNIQUE (profile_id, function_name, operation_id);
  END IF;
END
$$;

ALTER TABLE public.operation_idempotency ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS operation_idempotency_select_own ON public.operation_idempotency;
DROP POLICY IF EXISTS p_operation_idempotency_self ON public.operation_idempotency;
REVOKE ALL ON public.operation_idempotency FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Schema parity & immutable review snapshot columns (additive)
-- ---------------------------------------------------------------------------
ALTER TABLE public.learning_notes
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS operation_id text;

ALTER TABLE public.final_attempts
  ADD COLUMN IF NOT EXISTS review_snapshot_json jsonb;

ALTER TABLE public.practice_attempts
  ADD COLUMN IF NOT EXISTS review_snapshot_json jsonb;

-- ---------------------------------------------------------------------------
-- 3. Notes v2 (V19-28 + A02-NEW-01 + OFF3)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_save_learning_note_v2(
  p_lesson_id text,
  p_body text,
  p_expected_revision integer DEFAULT NULL,
  p_operation_id text DEFAULT NULL,
  p_course_id text DEFAULT NULL
)
RETURNS public.learning_notes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_save_learning_note_v2';
  v_course_id text;
  v_body text;
  v_req_hash text;
  v_op public.operation_idempotency;
  v_note public.learning_notes;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() THEN
    RAISE EXCEPTION 'account_inactive' USING ERRCODE = '42501';
  END IF;

  SELECT cm.course_id INTO v_course_id
  FROM public.lessons l
  JOIN public.course_modules cm ON cm.id = l.module_id
  WHERE l.id = p_lesson_id;

  IF v_course_id IS NULL THEN
    RAISE EXCEPTION 'lesson_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_course_id
  ) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'enrollment_required' USING ERRCODE = '42501';
  END IF;

  v_body := btrim(coalesce(p_body, ''));
  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR char_length(v_body) < 1 OR char_length(v_body) > 5000
     OR (p_course_id IS NOT NULL AND p_course_id <> v_course_id)
     OR (p_expected_revision IS NOT NULL AND p_expected_revision < 0) THEN
    RAISE EXCEPTION 'invalid_note_input' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'lesson_id', p_lesson_id,
          'course_id', v_course_id,
          'body', v_body,
          'expected_revision', coalesce(p_expected_revision, 0)
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_populate_record(NULL::public.learning_notes, v_op.response_json);
  END IF;

  SELECT * INTO v_note
  FROM public.learning_notes ln
  WHERE ln.profile_id = v_uid AND ln.lesson_id = p_lesson_id
  FOR UPDATE;

  IF NOT FOUND THEN
    IF coalesce(p_expected_revision, 0) <> 0 THEN
      RAISE EXCEPTION 'stale_note_revision' USING ERRCODE = '40001';
    END IF;
    INSERT INTO public.learning_notes (
      profile_id, lesson_id, course_id, body, revision, operation_id, deleted_at, updated_at
    )
    VALUES (
      v_uid, p_lesson_id, v_course_id, v_body, 1, p_operation_id, NULL, now()
    )
    RETURNING * INTO v_note;
  ELSE
    IF v_note.deleted_at IS NOT NULL THEN
      IF p_expected_revision IS NOT NULL AND p_expected_revision <> 0 AND p_expected_revision <> v_note.revision THEN
        RAISE EXCEPTION 'stale_note_revision' USING ERRCODE = '40001';
      END IF;
    ELSE
      IF coalesce(p_expected_revision, 0) <> v_note.revision THEN
        RAISE EXCEPTION 'stale_note_revision' USING ERRCODE = '40001';
      END IF;
    END IF;

    UPDATE public.learning_notes
    SET body = v_body,
        course_id = v_course_id,
        revision = v_note.revision + 1,
        operation_id = p_operation_id,
        deleted_at = NULL,
        updated_at = now()
    WHERE id = v_note.id
    RETURNING * INTO v_note;
  END IF;

  INSERT INTO public.learning_activity (profile_id, course_id, lesson_id, kind)
  VALUES (v_uid, v_course_id, p_lesson_id, 'note_saved');

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', to_jsonb(v_note)
  );

  RETURN v_note;
END;
$$;

REVOKE ALL ON FUNCTION public.api_save_learning_note_v2(text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_learning_note_v2(text, text, integer, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.api_delete_learning_note_v2(
  p_lesson_id text,
  p_expected_revision integer,
  p_operation_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_delete_learning_note_v2';
  v_req_hash text;
  v_op public.operation_idempotency;
  v_note public.learning_notes;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() THEN
    RAISE EXCEPTION 'account_inactive' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_lesson_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR p_expected_revision IS NULL OR p_expected_revision < 1 THEN
    RAISE EXCEPTION 'invalid_note_delete_input' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'lesson_id', p_lesson_id,
          'expected_revision', p_expected_revision
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN v_op.response_json;
  END IF;

  SELECT * INTO v_note
  FROM public.learning_notes ln
  WHERE ln.profile_id = v_uid AND ln.lesson_id = p_lesson_id AND ln.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'note_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_note.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'stale_note_revision' USING ERRCODE = '40001';
  END IF;

  UPDATE public.learning_notes
  SET deleted_at = now(),
      revision = v_note.revision + 1,
      operation_id = p_operation_id,
      updated_at = now()
  WHERE id = v_note.id
  RETURNING * INTO v_note;

  v_res := jsonb_build_object('revision', v_note.revision, 'deleted', true);

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', v_res
  );

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.api_delete_learning_note_v2(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_delete_learning_note_v2(text, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Restore v2 (V19-39 + DB-SEM-04)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_restore_course_v2(
  p_course_id text,
  p_source_revision integer,
  p_expected_course_version integer,
  p_operation_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_restore_course_v2';
  v_req_hash text;
  v_op public.operation_idempotency;
  v_course public.courses;
  v_snapshot jsonb;
  v_course_snap jsonb;
  v_next_rev integer;
  v_new_version integer;
  v_module jsonb;
  v_lesson jsonb;
  v_block jsonb;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_course_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR p_source_revision IS NULL OR p_source_revision < 1
     OR p_expected_course_version IS NULL OR p_expected_course_version < 1 THEN
    RAISE EXCEPTION 'invalid_restore_input' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'course_id', p_course_id,
          'source_revision', p_source_revision,
          'expected_course_version', p_expected_course_version
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN v_op.response_json;
  END IF;

  SELECT * INTO v_course
  FROM public.courses c
  WHERE c.id = p_course_id
  FOR UPDATE NOWAIT;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'course_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_course.published OR v_course.review_status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;

  IF v_course.content_version IS DISTINCT FROM p_expected_course_version THEN
    RAISE EXCEPTION 'stale_course_version' USING ERRCODE = '40001';
  END IF;

  SELECT cr.snapshot_json INTO v_snapshot
  FROM public.course_revisions cr
  WHERE cr.course_id = p_course_id AND cr.revision = p_source_revision;

  IF v_snapshot IS NULL THEN
    RAISE EXCEPTION 'revision_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_course_snap := v_snapshot->'course';
  SELECT coalesce(max(cr.revision), 0) + 1 INTO v_next_rev
  FROM public.course_revisions cr
  WHERE cr.course_id = p_course_id;

  v_new_version := v_course.content_version + 1;

  UPDATE public.courses
  SET title = coalesce(nullif(btrim(v_course_snap->>'title'), ''), title),
      subtitle = v_course_snap->>'subtitle',
      description = v_course_snap->>'description',
      cover_key = coalesce(v_course_snap->>'cover_key', cover_key),
      difficulty = coalesce(v_course_snap->>'difficulty', difficulty),
      language = coalesce(v_course_snap->>'language', language),
      estimated_minutes = coalesce(NULLIF(v_course_snap->>'estimated_minutes', '')::integer, estimated_minutes),
      outcomes_json = coalesce(v_course_snap->'outcomes_json', '[]'::jsonb),
      prerequisites_json = coalesce(v_course_snap->'prerequisites_json', '[]'::jsonb),
      skills_json = coalesce(v_course_snap->'skills_json', '[]'::jsonb),
      target_audience = v_course_snap->>'target_audience',
      instructor_name = v_course_snap->>'instructor_name',
      instructor_title = v_course_snap->>'instructor_title',
      content_version = v_new_version,
      updated_at = now()
  WHERE id = p_course_id;

  FOR v_module IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'modules', '[]'::jsonb)) LOOP
    INSERT INTO public.course_modules (id, course_id, name, description, position)
    VALUES (v_module->>'id', p_course_id, v_module->>'name', v_module->>'description', (v_module->>'position')::integer)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      position = EXCLUDED.position;
  END LOOP;

  FOR v_lesson IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'lessons', '[]'::jsonb)) LOOP
    INSERT INTO public.lessons (id, module_id, title, type, estimated_minutes, objective, completion_rule, preview, position)
    VALUES (
      v_lesson->>'id', v_lesson->>'module_id', v_lesson->>'title', v_lesson->>'type',
      NULLIF(v_lesson->>'estimated_minutes', '')::integer, v_lesson->>'objective',
      v_lesson->>'completion_rule', coalesce((v_lesson->>'preview')::boolean, false),
      (v_lesson->>'position')::integer
    )
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      type = EXCLUDED.type,
      estimated_minutes = EXCLUDED.estimated_minutes,
      objective = EXCLUDED.objective,
      completion_rule = EXCLUDED.completion_rule,
      preview = EXCLUDED.preview,
      position = EXCLUDED.position;
  END LOOP;

  FOR v_block IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'blocks', '[]'::jsonb)) LOOP
    INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)
    VALUES (
      v_block->>'id', v_block->>'lesson_id', v_block->>'type',
      (v_block->>'position')::integer, coalesce(v_block->'payload_json', '{}'::jsonb)
    )
    ON CONFLICT (id) DO UPDATE SET
      type = EXCLUDED.type,
      position = EXCLUDED.position,
      payload_json = EXCLUDED.payload_json;
  END LOOP;

  INSERT INTO public.course_revisions (course_id, revision, status, snapshot_json, created_by)
  VALUES (p_course_id, v_next_rev, 'restored', v_snapshot, v_uid);

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (
    v_uid,
    'studio.course.restore',
    'course',
    p_course_id,
    jsonb_build_object('fromRevision', p_source_revision, 'newRevision', v_next_rev, 'contentVersion', v_new_version)
  );

  v_res := jsonb_build_object('revision', v_next_rev, 'content_version', v_new_version);

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', v_res
  );

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.api_restore_course_v2(text, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_restore_course_v2(text, integer, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Announcement v2 (V19-40 + V19-42)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_create_announcement_v2(
  p_title text,
  p_body text,
  p_audience text,
  p_published boolean,
  p_operation_id text
)
RETURNS public.announcements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_create_announcement_v2';
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_audience text := coalesce(p_audience, 'all');
  v_published boolean := coalesce(p_published, true);
  v_req_hash text;
  v_op public.operation_idempotency;
  v_row public.announcements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR char_length(v_title) < 1
     OR char_length(v_body) < 1
     OR v_audience NOT IN ('all', 'students', 'admins') THEN
    RAISE EXCEPTION 'invalid_announcement_input' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'title', v_title,
          'body', v_body,
          'audience', v_audience,
          'published', v_published
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_populate_record(NULL::public.announcements, v_op.response_json);
  END IF;

  INSERT INTO public.announcements (title, body, created_by, audience, published, publish_at)
  VALUES (v_title, v_body, v_uid, v_audience, v_published, now())
  RETURNING * INTO v_row;

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', to_jsonb(v_row)
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.api_create_announcement_v2(text, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_create_announcement_v2(text, text, text, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Learning path v2 (V19-41 + V19-42)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_save_learning_path_v2(
  p_path_id text,
  p_slug text,
  p_title text,
  p_subtitle text,
  p_description text,
  p_level text,
  p_published boolean,
  p_purpose text,
  p_audience text,
  p_prerequisites jsonb,
  p_skills jsonb,
  p_next_steps text,
  p_course_ids text[],
  p_expected_updated_at timestamptz,
  p_operation_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_save_learning_path_v2';
  v_path_id text;
  v_req_hash text;
  v_op public.operation_idempotency;
  v_existing public.learning_paths;
  v_saved public.learning_paths;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_slug, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_title, '')), '') IS NULL
     OR p_level NOT IN ('beginner', 'intermediate', 'advanced') THEN
    RAISE EXCEPTION 'invalid_learning_path_input' USING ERRCODE = '22023';
  END IF;

  IF p_course_ids IS NOT NULL AND EXISTS (
    SELECT 1 FROM unnest(p_course_ids) AS cid
    GROUP BY cid HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate_learning_path_courses' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'path_id', p_path_id,
          'slug', p_slug,
          'title', p_title,
          'subtitle', coalesce(p_subtitle, ''),
          'description', coalesce(p_description, ''),
          'level', p_level,
          'published', coalesce(p_published, false),
          'purpose', p_purpose,
          'audience', p_audience,
          'prerequisites', coalesce(p_prerequisites, '[]'::jsonb),
          'skills', coalesce(p_skills, '[]'::jsonb),
          'next_steps', p_next_steps,
          'course_ids', coalesce(to_jsonb(p_course_ids), '[]'::jsonb),
          'expected_updated_at', p_expected_updated_at
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN v_op.response_json;
  END IF;

  IF nullif(btrim(coalesce(p_path_id, '')), '') IS NULL THEN
    v_path_id := 'path-' || gen_random_uuid()::text;
    INSERT INTO public.learning_paths (
      id, slug, title, subtitle, description, level, published,
      purpose, audience, prerequisites_json, skills_json, next_steps, updated_at
    )
    VALUES (
      v_path_id, p_slug, p_title, coalesce(p_subtitle, ''), coalesce(p_description, ''),
      p_level, coalesce(p_published, false), p_purpose, p_audience,
      coalesce(p_prerequisites, '[]'::jsonb), coalesce(p_skills, '[]'::jsonb),
      p_next_steps, now()
    )
    RETURNING * INTO v_saved;
  ELSE
    v_path_id := p_path_id;
    SELECT * INTO v_existing
    FROM public.learning_paths lp
    WHERE lp.id = v_path_id
    FOR UPDATE NOWAIT;

    IF NOT FOUND THEN
      IF p_expected_updated_at IS NOT NULL THEN
        RAISE EXCEPTION 'learning_path_not_found' USING ERRCODE = 'P0002';
      END IF;
      INSERT INTO public.learning_paths (
        id, slug, title, subtitle, description, level, published,
        purpose, audience, prerequisites_json, skills_json, next_steps, updated_at
      )
      VALUES (
        v_path_id, p_slug, p_title, coalesce(p_subtitle, ''), coalesce(p_description, ''),
        p_level, coalesce(p_published, false), p_purpose, p_audience,
        coalesce(p_prerequisites, '[]'::jsonb), coalesce(p_skills, '[]'::jsonb),
        p_next_steps, now()
      )
      RETURNING * INTO v_saved;
    ELSE
      IF v_existing.updated_at IS DISTINCT FROM p_expected_updated_at THEN
        RAISE EXCEPTION 'stale_learning_path' USING ERRCODE = '40001';
      END IF;

      UPDATE public.learning_paths
      SET slug = p_slug,
          title = p_title,
          subtitle = coalesce(p_subtitle, ''),
          description = coalesce(p_description, ''),
          level = p_level,
          published = coalesce(p_published, false),
          purpose = p_purpose,
          audience = p_audience,
          prerequisites_json = coalesce(p_prerequisites, '[]'::jsonb),
          skills_json = coalesce(p_skills, '[]'::jsonb),
          next_steps = p_next_steps,
          updated_at = now()
      WHERE id = v_path_id
      RETURNING * INTO v_saved;
    END IF;
  END IF;

  DELETE FROM public.learning_path_courses WHERE path_id = v_path_id;

  IF p_course_ids IS NOT NULL AND array_length(p_course_ids, 1) > 0 THEN
    INSERT INTO public.learning_path_courses (path_id, course_id, position)
    SELECT v_path_id, t.cid, t.pos::integer
    FROM unnest(p_course_ids) WITH ORDINALITY AS t(cid, pos);
  END IF;

  v_res := jsonb_build_object('id', v_saved.id, 'updated_at', v_saved.updated_at);

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', v_res
  );

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.api_save_learning_path_v2(text, text, text, text, text, text, boolean, text, text, jsonb, jsonb, text, text[], timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_learning_path_v2(text, text, text, text, text, text, boolean, text, text, jsonb, jsonb, text, text[], timestamptz, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Course final v2 + Final publish v2 (V19-41 + DB-SEM-10)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_save_course_final_v2(
  p_course_id text,
  p_title text,
  p_description text,
  p_pass_percent integer,
  p_time_limit_seconds integer,
  p_questions jsonb,
  p_expected_course_version integer,
  p_operation_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_save_course_final_v2';
  v_req_hash text;
  v_op public.operation_idempotency;
  v_course public.courses;
  v_final_id text;
  v_q_count integer;
  v_new_version integer;
  v_q record;
  v_q_id text;
  v_opt record;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() OR NOT public.can_edit_course(p_course_id, v_uid) THEN
    RAISE EXCEPTION 'course_edit_forbidden' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_course_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_title, '')), '') IS NULL
     OR p_pass_percent IS NULL OR p_pass_percent < 0 OR p_pass_percent > 100
     OR (p_time_limit_seconds IS NOT NULL AND p_time_limit_seconds <= 0)
     OR jsonb_typeof(p_questions) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_questions) < 1
     OR p_expected_course_version IS NULL OR p_expected_course_version < 1 THEN
    RAISE EXCEPTION 'invalid_course_final_input' USING ERRCODE = '22023';
  END IF;

  v_q_count := jsonb_array_length(p_questions);

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'course_id', p_course_id,
          'title', p_title,
          'description', p_description,
          'pass_percent', p_pass_percent,
          'time_limit_seconds', p_time_limit_seconds,
          'questions', p_questions,
          'expected_course_version', p_expected_course_version
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN v_op.response_json;
  END IF;

  SELECT * INTO v_course
  FROM public.courses c
  WHERE c.id = p_course_id
  FOR UPDATE NOWAIT;

  IF NOT FOUND OR NOT public.can_edit_course(p_course_id, v_uid) THEN
    RAISE EXCEPTION 'course_edit_forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_course.published OR v_course.review_status NOT IN ('draft', 'changes_requested') THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;

  IF v_course.content_version IS DISTINCT FROM p_expected_course_version THEN
    RAISE EXCEPTION 'stale_course_version' USING ERRCODE = '40001';
  END IF;

  SELECT cf.id INTO v_final_id
  FROM public.course_finals cf
  WHERE cf.course_id = p_course_id
  FOR UPDATE;

  IF v_final_id IS NULL THEN
    v_final_id := 'final-' || gen_random_uuid()::text;
    INSERT INTO public.course_finals (id, course_id, title, description, pass_percent, time_limit_seconds)
    VALUES (v_final_id, p_course_id, p_title, p_description, p_pass_percent, p_time_limit_seconds);
  ELSE
    IF EXISTS (SELECT 1 FROM public.final_attempts fa WHERE fa.final_id = v_final_id) THEN
      RAISE EXCEPTION 'final_has_attempt_history' USING ERRCODE = '22023';
    END IF;
    UPDATE public.course_finals
    SET title = p_title,
        description = p_description,
        pass_percent = p_pass_percent,
        time_limit_seconds = p_time_limit_seconds,
        version = version + 1,
        updated_at = now()
    WHERE id = v_final_id;
  END IF;

  DELETE FROM public.final_questions WHERE final_id = v_final_id;

  FOR v_q IN
    SELECT value AS q, ordinality::integer AS pos
    FROM jsonb_array_elements(p_questions) WITH ORDINALITY
  LOOP
    v_q_id := 'fq-' || gen_random_uuid()::text;
    INSERT INTO public.final_questions (id, final_id, type, prompt, payload_json, explanation, points, position)
    VALUES (
      v_q_id,
      v_final_id,
      v_q.q->>'type',
      v_q.q->>'prompt',
      coalesce(v_q.q->'payload', '{}'::jsonb),
      v_q.q->>'explanation',
      coalesce((v_q.q->>'points')::integer, 10),
      v_q.pos
    );

    IF jsonb_typeof(v_q.q->'options') = 'array' THEN
      FOR v_opt IN
        SELECT value AS o, ordinality::integer AS opos
        FROM jsonb_array_elements(v_q.q->'options') WITH ORDINALITY
      LOOP
        INSERT INTO public.final_answer_options (id, question_id, label, is_correct, match_key, position)
        VALUES (
          'fo-' || gen_random_uuid()::text,
          v_q_id,
          v_opt.o->>'label',
          coalesce((v_opt.o->>'isCorrect')::boolean, false),
          v_opt.o->>'matchKey',
          coalesce((v_opt.o->>'position')::integer, v_opt.opos)
        );
      END LOOP;
    END IF;
  END LOOP;

  v_new_version := v_course.content_version + 1;
  UPDATE public.courses
  SET content_version = v_new_version, updated_at = now()
  WHERE id = p_course_id;

  v_res := jsonb_build_object(
    'final_id', v_final_id,
    'question_count', v_q_count,
    'content_version', v_new_version
  );

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', v_res
  );

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.api_save_course_final_v2(text, text, text, integer, integer, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_course_final_v2(text, text, text, integer, integer, jsonb, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.api_set_course_final_published_v2(
  p_course_id text,
  p_published boolean,
  p_expected_course_version integer,
  p_operation_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_set_course_final_published_v2';
  v_req_hash text;
  v_op public.operation_idempotency;
  v_course public.courses;
  v_final_id text;
  v_new_version integer;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() OR NOT public.can_edit_course(p_course_id, v_uid) THEN
    RAISE EXCEPTION 'course_edit_forbidden' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_course_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR p_published IS NULL
     OR p_expected_course_version IS NULL OR p_expected_course_version < 1 THEN
    RAISE EXCEPTION 'invalid_final_publish_input' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'course_id', p_course_id,
          'published', p_published,
          'expected_course_version', p_expected_course_version
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN v_op.response_json;
  END IF;

  SELECT * INTO v_course
  FROM public.courses c
  WHERE c.id = p_course_id
  FOR UPDATE NOWAIT;

  IF NOT FOUND OR NOT public.can_edit_course(p_course_id, v_uid) THEN
    RAISE EXCEPTION 'course_edit_forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_course.content_version IS DISTINCT FROM p_expected_course_version THEN
    RAISE EXCEPTION 'stale_course_version' USING ERRCODE = '40001';
  END IF;

  UPDATE public.course_finals
  SET published = p_published, updated_at = now()
  WHERE course_id = p_course_id
  RETURNING id INTO v_final_id;

  IF v_final_id IS NULL THEN
    RAISE EXCEPTION 'final_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_new_version := v_course.content_version + 1;
  UPDATE public.courses
  SET content_version = v_new_version, updated_at = now()
  WHERE id = p_course_id;

  v_res := jsonb_build_object(
    'final_id', v_final_id,
    'published', p_published,
    'content_version', v_new_version
  );

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', v_res
  );

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.api_set_course_final_published_v2(text, boolean, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_set_course_final_published_v2(text, boolean, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Lesson blocks v2 (A02-NEW-02)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_save_lesson_blocks_v2(
  p_lesson_id text,
  p_blocks jsonb,
  p_expected_version integer,
  p_operation_id text,
  p_title text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_fn constant text := 'api_save_lesson_blocks_v2';
  v_req_hash text;
  v_op public.operation_idempotency;
  v_count integer;
  v_new_version integer;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_active_account() OR NOT public.can_edit_lesson(p_lesson_id, v_uid) THEN
    RAISE EXCEPTION 'lesson_edit_forbidden' USING ERRCODE = '42501';
  END IF;

  IF nullif(btrim(coalesce(p_operation_id, '')), '') IS NULL
     OR p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION 'invalid_lesson_blocks' USING ERRCODE = '22023';
  END IF;

  v_req_hash := encode(
    pg_catalog.sha256(
      convert_to(
        v_fn || ':' || jsonb_build_object(
          'lesson_id', p_lesson_id,
          'blocks', p_blocks,
          'expected_version', p_expected_version,
          'title', p_title
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || v_fn || ':' || p_operation_id, 0)
  );

  SELECT * INTO v_op
  FROM public.operation_idempotency oi
  WHERE oi.profile_id = v_uid
    AND oi.function_name = v_fn
    AND oi.operation_id = p_operation_id;

  IF FOUND THEN
    IF v_op.request_hash IS DISTINCT FROM v_req_hash THEN
      RAISE EXCEPTION 'operation_payload_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN v_op.response_json;
  END IF;

  v_count := public.api_save_lesson_blocks(p_lesson_id, p_blocks, p_expected_version, p_title);
  SELECT l.blocks_version INTO v_new_version FROM public.lessons l WHERE l.id = p_lesson_id;

  v_res := jsonb_build_object('count', v_count, 'blocks_version', v_new_version);

  INSERT INTO public.operation_idempotency (
    profile_id, function_name, operation_id, operation_kind, request_hash, status, response_json
  )
  VALUES (
    v_uid, v_fn, p_operation_id, v_fn, v_req_hash, 'completed', v_res
  );

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.api_save_lesson_blocks_v2(text, jsonb, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_lesson_blocks_v2(text, jsonb, integer, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Submit RPCs & enroll_course_self hardening (DB-SEM-01..03 / 09 / 10)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enroll_course_self(p_course text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':enroll_course_self:' || coalesce(p_course, ''), 0)
  );
  RETURN public.enroll_course(v_uid, p_course);
END;
$$;

REVOKE ALL ON FUNCTION public.enroll_course_self(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enroll_course_self(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.api_quiz_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_quiz record;
  v_question record;
  v_response jsonb;
  v_options jsonb;
  v_out jsonb;
  v_score integer := 0;
  v_max integer := 0;
  v_percent integer;
  v_passed boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_attempt
  FROM public.quiz_attempts qa
  WHERE qa.id = p_attempt AND qa.profile_id = v_uid
  FOR UPDATE;

  IF v_attempt.id IS NULL THEN
    RAISE EXCEPTION 'ATTEMPT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.status = 'completed' THEN
    RETURN public.api_quiz_result(p_attempt);
  END IF;

  SELECT z.*, c.id AS course_ref INTO v_quiz
  FROM public.quizzes z
  JOIN public.courses c ON c.id = z.course_id
  WHERE z.id = v_attempt.quiz_id;

  FOR v_question IN
    SELECT * FROM public.questions WHERE quiz_id = v_attempt.quiz_id ORDER BY position
  LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.answer_options o WHERE o.question_id = v_question.id;

    SELECT response_json INTO v_response
    FROM public.quiz_answers WHERE attempt_id = p_attempt AND question_id = v_question.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    IF p_answers IS NOT NULL AND p_answers ? v_question.id THEN
      v_response := p_answers->v_question.id;
    END IF;

    v_out := public.api_score_question(v_question.type, v_question.points, v_response, v_options);

    INSERT INTO public.quiz_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, v_question.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::integer)
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      response_json = EXCLUDED.response_json,
      is_correct = EXCLUDED.is_correct,
      points_awarded = EXCLUDED.points_awarded;

    v_score := v_score + (v_out->>'awarded')::integer;
    v_max := v_max + v_question.points;
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max)::integer END;
  v_passed := v_percent >= v_quiz.pass_percent;

  UPDATE public.quiz_attempts
  SET status = 'completed',
      score = v_score,
      max_score = v_max,
      percent = v_percent,
      passed = v_passed,
      completed_at = now()
  WHERE id = p_attempt AND status = 'in_progress';

  INSERT INTO public.quiz_receipts (attempt_id, profile_id, quiz_id, quiz_version, score, max_score, percent, pass_percent, passed)
  VALUES (p_attempt, v_uid, v_attempt.quiz_id, v_attempt.quiz_version, v_score, v_max, v_percent, v_quiz.pass_percent, v_passed)
  ON CONFLICT (attempt_id) DO NOTHING;

  INSERT INTO public.learning_activity (profile_id, course_id, lesson_id, kind)
  VALUES (v_uid, v_quiz.course_id, v_quiz.lesson_id, 'quiz_submitted');

  IF v_passed AND v_quiz.lesson_id IS NOT NULL THEN
    BEGIN
      PERFORM public.complete_lesson(v_uid, v_quiz.lesson_id);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN public.api_quiz_result(p_attempt);
END;
$$;

REVOKE ALL ON FUNCTION public.api_quiz_submit(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_submit(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.api_practice_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  q record;
  v_options jsonb;
  v_response jsonb;
  v_out jsonb;
  v_score integer := 0;
  v_max integer := 0;
  v_percent integer;
  v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_attempt
  FROM public.practice_attempts pa
  WHERE pa.id = p_attempt AND pa.profile_id = v_uid
  FOR UPDATE;

  IF v_attempt.id IS NULL THEN
    RAISE EXCEPTION 'ATTEMPT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.status = 'completed' THEN
    RETURN jsonb_build_object(
      'attemptId', p_attempt,
      'status', 'completed',
      'score', v_attempt.score,
      'maxScore', v_attempt.max_score,
      'percent', v_attempt.percent,
      'review', coalesce(v_attempt.review_snapshot_json, '[]'::jsonb)
    );
  END IF;

  FOR q IN
    SELECT pq.*
    FROM public.questions pq
    WHERE pq.quiz_id = v_attempt.quiz_id
      AND EXISTS (
        SELECT 1 FROM public.quiz_answers a
        WHERE a.attempt_id = v_attempt.source_attempt_id AND a.question_id = pq.id AND a.is_correct = false
      )
    ORDER BY pq.position
  LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.answer_options o WHERE o.question_id = q.id;
    v_response := coalesce(p_answers->q.id, '{}'::jsonb);
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);

    INSERT INTO public.practice_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, q.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::integer)
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      response_json = EXCLUDED.response_json,
      is_correct = EXCLUDED.is_correct,
      points_awarded = EXCLUDED.points_awarded;

    v_score := v_score + (v_out->>'awarded')::integer;
    v_max := v_max + q.points;
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id,
      'isCorrect', (v_out->>'correct')::boolean,
      'pointsAwarded', (v_out->>'awarded')::integer,
      'points', q.points,
      'explanation', q.explanation
    ));
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max)::integer END;

  UPDATE public.practice_attempts
  SET status = 'completed',
      score = v_score,
      max_score = v_max,
      percent = v_percent,
      review_snapshot_json = v_review,
      completed_at = now()
  WHERE id = p_attempt AND status = 'in_progress';

  RETURN jsonb_build_object(
    'attemptId', p_attempt,
    'status', 'completed',
    'score', v_score,
    'maxScore', v_max,
    'percent', v_percent,
    'review', v_review
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_practice_submit(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_practice_submit(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.api_final_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_final record;
  q record;
  v_options jsonb;
  v_response jsonb;
  v_out jsonb;
  v_score integer := 0;
  v_max integer := 0;
  v_percent integer;
  v_passed boolean;
  v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_attempt
  FROM public.final_attempts fa
  WHERE fa.id = p_attempt AND fa.profile_id = v_uid
  FOR UPDATE;

  IF v_attempt.id IS NULL THEN
    RAISE EXCEPTION 'ATTEMPT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.status = 'completed' THEN
    RETURN public.api_final_result(p_attempt);
  END IF;

  SELECT * INTO v_final FROM public.course_finals WHERE id = v_attempt.final_id;

  FOR q IN
    SELECT * FROM public.final_questions WHERE final_id = v_attempt.final_id ORDER BY position
  LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.final_answer_options o WHERE o.question_id = q.id;

    SELECT response_json INTO v_response
    FROM public.final_answers WHERE attempt_id = p_attempt AND question_id = q.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    IF p_answers IS NOT NULL AND p_answers ? q.id THEN
      v_response := p_answers->q.id;
    END IF;

    v_out := public.api_score_question(q.type, q.points, v_response, v_options);

    INSERT INTO public.final_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, q.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::integer)
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      response_json = EXCLUDED.response_json,
      is_correct = EXCLUDED.is_correct,
      points_awarded = EXCLUDED.points_awarded;

    v_score := v_score + (v_out->>'awarded')::integer;
    v_max := v_max + q.points;
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id,
      'type', q.type,
      'prompt', q.prompt,
      'points', q.points,
      'pointsAwarded', (v_out->>'awarded')::integer,
      'isCorrect', (v_out->>'correct')::boolean,
      'response', v_response,
      'explanation', q.explanation
    ));
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max)::integer END;
  v_passed := v_percent >= v_final.pass_percent;

  UPDATE public.final_attempts
  SET status = 'completed',
      score = v_score,
      max_score = v_max,
      percent = v_percent,
      passed = v_passed,
      review_snapshot_json = v_review,
      completed_at = now()
  WHERE id = p_attempt AND status = 'in_progress';

  PERFORM public.api_sync_course_completion(v_attempt.course_id);
  RETURN public.api_final_result(p_attempt);
END;
$$;

REVOKE ALL ON FUNCTION public.api_final_submit(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_submit(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.api_final_result(p_attempt uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_final record;
  q record;
  v_ans record;
  v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_attempt FROM public.final_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN
    RAISE EXCEPTION 'ATTEMPT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_attempt.status <> 'completed' THEN
    RAISE EXCEPTION 'ATTEMPT_INCOMPLETE' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_final FROM public.course_finals WHERE id = v_attempt.final_id;

  IF v_attempt.review_snapshot_json IS NOT NULL THEN
    v_review := v_attempt.review_snapshot_json;
  ELSE
    FOR q IN
      SELECT * FROM public.final_questions WHERE final_id = v_attempt.final_id ORDER BY position
    LOOP
      SELECT response_json, is_correct, points_awarded INTO v_ans
      FROM public.final_answers WHERE attempt_id = p_attempt AND question_id = q.id;
      v_review := v_review || jsonb_build_array(jsonb_build_object(
        'questionId', q.id,
        'type', q.type,
        'prompt', q.prompt,
        'points', q.points,
        'pointsAwarded', coalesce(v_ans.points_awarded, 0),
        'isCorrect', coalesce(v_ans.is_correct, false),
        'response', coalesce(v_ans.response_json, '{}'::jsonb),
        'explanation', q.explanation
      ));
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id,
    'finalId', v_final.id,
    'courseId', v_attempt.course_id,
    'title', v_final.title,
    'score', v_attempt.score,
    'maxScore', v_attempt.max_score,
    'percent', v_attempt.percent,
    'passPercent', v_final.pass_percent,
    'passed', v_attempt.passed,
    'completedAt', v_attempt.completed_at,
    'review', v_review
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_final_result(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_result(uuid) TO authenticated;

COMMIT;
