BEGIN;

-- Full revision publication: a draft of a published course may add, edit,
-- reorder and remove modules, lessons, blocks, assets, quizzes, finals and
-- mini projects. Publication is still a single transaction and learner
-- history is never destroyed: removals are rejected when the affected row
-- already carries learner data (progress, notes, bookmarks, attempts).

-- ---------------------------------------------------------------------------
-- 1. Covers for published-course revisions (new immutable keys only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_upload_course_cover(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT p_name ~ '^courses/[A-Za-z0-9_-]+/covers/[0-9a-fA-F-]+\.(jpg|png|webp)$'
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = split_part(p_name, '/', 2)
        AND public.can_edit_course(c.id, auth.uid())
        AND (
          (NOT c.published AND c.review_status IN ('draft', 'changes_requested'))
          OR (c.published AND EXISTS (
            SELECT 1 FROM public.course_revisions r
            WHERE r.course_id = c.id AND r.created_by = auth.uid()
              AND r.status = 'draft' AND r.draft_state IN ('draft', 'changes_requested')
          ))
        )
    )
$$;
REVOKE ALL ON FUNCTION public.can_upload_course_cover(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_upload_course_cover(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Guard: the protected publisher may move curriculum rows between parents
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_curriculum_edit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_parent_column text := TG_ARGV[0];
  v_old text; v_new text;
  v_old_course text; v_new_course text;
  v_course public.courses%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD)->>v_parent_column; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW)->>v_parent_column; END IF;
  CASE v_parent_column
    WHEN 'course_id' THEN
      v_old_course := v_old; v_new_course := v_new;
    WHEN 'module_id' THEN
      IF TG_OP <> 'INSERT' THEN SELECT m.course_id INTO v_old_course FROM public.lessons l
        JOIN public.course_modules m ON m.id=l.module_id WHERE l.id=(to_jsonb(OLD)->>'id'); END IF;
      IF TG_OP <> 'DELETE' THEN SELECT m.course_id INTO v_new_course FROM public.lessons l
        JOIN public.course_modules m ON m.id=l.module_id WHERE l.id=(to_jsonb(NEW)->>'id'); END IF;
    WHEN 'lesson_id' THEN
      IF TG_OP <> 'INSERT' THEN SELECT m.course_id INTO v_old_course FROM public.lessons l
        JOIN public.course_modules m ON m.id=l.module_id WHERE l.id=v_old; END IF;
      IF TG_OP <> 'DELETE' THEN SELECT m.course_id INTO v_new_course FROM public.lessons l
        JOIN public.course_modules m ON m.id=l.module_id WHERE l.id=v_new; END IF;
    WHEN 'quiz_id' THEN
      IF TG_OP <> 'INSERT' THEN SELECT course_id INTO v_old_course FROM public.quizzes WHERE id=v_old; END IF;
      IF TG_OP <> 'DELETE' THEN SELECT course_id INTO v_new_course FROM public.quizzes WHERE id=v_new; END IF;
    WHEN 'question_id' THEN
      IF TG_NARGS>1 AND TG_ARGV[1]='final_questions' THEN
        IF TG_OP <> 'INSERT' THEN SELECT f.course_id INTO v_old_course FROM public.final_questions q
          JOIN public.course_finals f ON f.id=q.final_id WHERE q.id=v_old; END IF;
        IF TG_OP <> 'DELETE' THEN SELECT f.course_id INTO v_new_course FROM public.final_questions q
          JOIN public.course_finals f ON f.id=q.final_id WHERE q.id=v_new; END IF;
      ELSE
        IF TG_OP <> 'INSERT' THEN SELECT z.course_id INTO v_old_course FROM public.questions q
          JOIN public.quizzes z ON z.id=q.quiz_id WHERE q.id=v_old; END IF;
        IF TG_OP <> 'DELETE' THEN SELECT z.course_id INTO v_new_course FROM public.questions q
          JOIN public.quizzes z ON z.id=q.quiz_id WHERE q.id=v_new; END IF;
      END IF;
    WHEN 'final_id' THEN
      IF TG_OP <> 'INSERT' THEN SELECT course_id INTO v_old_course FROM public.course_finals WHERE id=v_old; END IF;
      IF TG_OP <> 'DELETE' THEN SELECT course_id INTO v_new_course FROM public.course_finals WHERE id=v_new; END IF;
    ELSE
      RAISE EXCEPTION 'unknown_curriculum_parent';
  END CASE;
  IF TG_OP='UPDATE' AND v_new IS DISTINCT FROM v_old
     AND NOT public.course_revision_publish_guard_active(coalesce(v_old_course, v_new_course)) THEN
    RAISE EXCEPTION 'curriculum_parent_immutable' USING ERRCODE='22023';
  END IF;
  IF TG_TABLE_NAME='quizzes' AND TG_OP<>'DELETE' THEN
    IF NEW.lesson_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
      WHERE l.id=NEW.lesson_id AND m.course_id=v_new_course) THEN
      RAISE EXCEPTION 'quiz_lesson_course_mismatch' USING ERRCODE='22023';
    END IF;
  END IF;
  SELECT * INTO v_course FROM public.courses
    WHERE id=coalesce(v_new_course, v_old_course) FOR UPDATE NOWAIT;
  IF (v_course.published OR v_course.review_status NOT IN ('draft','changes_requested'))
     AND NOT public.course_revision_publish_guard_active(v_course.id) THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE='55000';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Reviewers also receive the currently published snapshot for a diff.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_get_course_revision(p_course_id text,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_revision public.course_revisions%ROWTYPE;
BEGIN
  SELECT * INTO v_revision FROM public.course_revisions
   WHERE course_id=p_course_id AND revision=p_revision;
  IF NOT public.is_admin() AND (v_revision.created_by IS DISTINCT FROM auth.uid()
    OR auth.uid() IS NULL OR NOT public.can_edit_course(p_course_id, auth.uid())) THEN
    RAISE EXCEPTION 'course_editor_required' USING ERRCODE = '42501';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_not_found' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object('courseId',p_course_id,'revision',p_revision,
    'status',v_revision.draft_state,'baseContentVersion',v_revision.base_content_version,
    'createdAt',v_revision.created_at,'createdBy',v_revision.created_by,'updatedAt',v_revision.draft_updated_at,
    'submittedAt',v_revision.submitted_at,'reviewedBy',v_revision.reviewed_by,
    'reviewedAt',v_revision.reviewed_at,'reviewNote',v_revision.review_note,
    'snapshot',v_revision.snapshot_json,
    'live',public.capture_course_review_snapshot(p_course_id));
END $$;

-- ---------------------------------------------------------------------------
-- 4. Canonical quiz/final content fingerprints (attempt version bumping)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.course_revision_live_quiz_content(p_quiz_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'questions', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',q.id,'type',q.type,'prompt',q.prompt,'payload',q.payload_json,
        'explanation',q.explanation,'points',q.points) ORDER BY q.id)
      FROM public.questions q WHERE q.quiz_id=p_quiz_id),'[]'::jsonb),
    'options', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',o.id,'question',o.question_id,'label',o.label,
        'correct',o.is_correct,'match',o.match_key) ORDER BY o.id)
      FROM public.answer_options o JOIN public.questions q ON q.id=o.question_id
      WHERE q.quiz_id=p_quiz_id),'[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.course_revision_snapshot_quiz_content(p_snap jsonb, p_quiz_id text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'questions', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',q->>'id','type',q->>'type','prompt',q->>'prompt','payload',coalesce(q->'payload_json','{}'::jsonb),
        'explanation',q->>'explanation','points',coalesce((q->>'points')::int,10)) ORDER BY q->>'id')
      FROM jsonb_array_elements(p_snap->'questions') q WHERE q->>'quiz_id'=p_quiz_id),'[]'::jsonb),
    'options', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',o->>'id','question',o->>'question_id','label',o->>'label',
        'correct',coalesce((o->>'is_correct')::boolean,false),'match',o->>'match_key') ORDER BY o->>'id')
      FROM jsonb_array_elements(p_snap->'options') o
      WHERE o->>'question_id' IN (SELECT q->>'id' FROM jsonb_array_elements(p_snap->'questions') q
                                  WHERE q->>'quiz_id'=p_quiz_id)),'[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.course_revision_live_final_content(p_final_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'questions', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',q.id,'type',q.type,'prompt',q.prompt,'payload',q.payload_json,
        'explanation',q.explanation,'points',q.points) ORDER BY q.id)
      FROM public.final_questions q WHERE q.final_id=p_final_id),'[]'::jsonb),
    'options', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',o.id,'question',o.question_id,'label',o.label,
        'correct',o.is_correct,'match',o.match_key) ORDER BY o.id)
      FROM public.final_answer_options o JOIN public.final_questions q ON q.id=o.question_id
      WHERE q.final_id=p_final_id),'[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.course_revision_snapshot_final_content(p_snap jsonb, p_final_id text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'questions', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',q->>'id','type',q->>'type','prompt',q->>'prompt','payload',coalesce(q->'payload_json','{}'::jsonb),
        'explanation',q->>'explanation','points',coalesce((q->>'points')::int,10)) ORDER BY q->>'id')
      FROM jsonb_array_elements(p_snap->'finalQuestions') q WHERE q->>'final_id'=p_final_id),'[]'::jsonb),
    'options', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',o->>'id','question',o->>'question_id','label',o->>'label',
        'correct',coalesce((o->>'is_correct')::boolean,false),'match',o->>'match_key') ORDER BY o->>'id')
      FROM jsonb_array_elements(p_snap->'finalOptions') o
      WHERE o->>'question_id' IN (SELECT q->>'id' FROM jsonb_array_elements(p_snap->'finalQuestions') q
                                  WHERE q->>'final_id'=p_final_id)),'[]'::jsonb))
$$;

-- ---------------------------------------------------------------------------
-- 4. Atomic publisher
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_publish_course_revision(
  p_course_id text, p_revision integer, p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_revision public.course_revisions%ROWTYPE;
  v_snap jsonb;
  v_live_final_id text;
  v_snap_final_id text;
  v_issues text[] := '{}';
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_course FROM public.courses WHERE id=p_course_id FOR UPDATE;
  IF NOT FOUND OR NOT v_course.published THEN RAISE EXCEPTION 'published_course_required' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_revision FROM public.course_revisions WHERE course_id=p_course_id AND revision=p_revision FOR UPDATE;
  IF NOT FOUND OR v_revision.status<>'draft' OR v_revision.draft_state<>'approved'
     OR v_revision.draft_updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'revision_conflict' USING ERRCODE='40001';
  END IF;
  IF v_revision.base_content_version IS DISTINCT FROM v_course.content_version THEN
    RAISE EXCEPTION 'stale_course_revision' USING ERRCODE='40001';
  END IF;
  v_snap := v_revision.snapshot_json;
  IF jsonb_typeof(v_snap) IS DISTINCT FROM 'object'
     OR jsonb_typeof(v_snap->'course') IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM unnest(ARRAY['modules','lessons','blocks','assets','quizzes',
          'questions','options','finals','finalQuestions','finalOptions','projects']) AS k
         WHERE jsonb_typeof(v_snap->k) IS DISTINCT FROM 'array') > 0 THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE='22023';
  END IF;

  -- No duplicate ids inside one collection (global text primary keys).
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['modules','lessons','blocks','assets','quizzes',
       'questions','options','finals','finalQuestions','finalOptions','projects']) AS k
     WHERE (SELECT count(*) FROM jsonb_array_elements(v_snap->k) e)
        <> (SELECT count(DISTINCT e->>'id') FROM jsonb_array_elements(v_snap->k) e))
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['modules','lessons','blocks','assets','quizzes',
       'questions','options','finals','finalQuestions','finalOptions','projects']) AS k
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->k) e WHERE nullif(btrim(e->>'id'),'') IS NULL))
     OR jsonb_array_length(v_snap->'finals') > 1 THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE='22023';
  END IF;

  -- Snapshot-internal parent references.
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'modules') m WHERE m->>'id'=e->>'module_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'blocks') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') l WHERE l->>'id'=e->>'lesson_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'assets') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') l WHERE l->>'id'=e->>'lesson_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'quizzes') e
       WHERE nullif(e->>'lesson_id','') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') l WHERE l->>'id'=e->>'lesson_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'questions') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'quizzes') z WHERE z->>'id'=e->>'quiz_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'options') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'questions') q WHERE q->>'id'=e->>'question_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finalQuestions') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finals') f WHERE f->>'id'=e->>'final_id'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finalOptions') e
       WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finalQuestions') q WHERE q->>'id'=e->>'question_id')) THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE='22023';
  END IF;

  -- A lesson id owned by another course may never be adopted by this snapshot.
  IF EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
       WHERE m.course_id <> p_course_id
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') e WHERE e->>'id'=l.id)) THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE='22023';
  END IF;

  -- Learner-history protection: refuse removals that would cascade private data.
  SELECT (v_issues || coalesce(array_agg(format('"%s" dersinde öğrenci verisi var', l.title)),'{}'::text[]))
    INTO v_issues FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
   WHERE m.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') s WHERE s->>'id'=l.id)
     AND (EXISTS (SELECT 1 FROM public.lesson_progress lp WHERE lp.lesson_id=l.id)
       OR EXISTS (SELECT 1 FROM public.learning_notes n WHERE n.lesson_id=l.id AND n.deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM public.saved_items si WHERE si.item_type='lesson' AND si.item_id=l.id AND si.bookmarked));
  SELECT (v_issues || coalesce(array_agg(format('"%s" quizinde deneme geçmişi var', z.title)),'{}'::text[]))
    INTO v_issues FROM public.quizzes z
   WHERE z.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'quizzes') s WHERE s->>'id'=z.id)
     AND EXISTS (SELECT 1 FROM public.quiz_attempts a WHERE a.quiz_id=z.id);
  SELECT (v_issues || coalesce(array_agg(format('"%s" quizinde cevaplanmış soru var', q.prompt)),'{}'::text[]))
    INTO v_issues FROM public.questions q JOIN public.quizzes z ON z.id=q.quiz_id
   WHERE z.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'questions') s WHERE s->>'id'=q.id)
     AND EXISTS (SELECT 1 FROM public.quiz_answers a WHERE a.question_id=q.id);
  IF array_length(v_issues,1) > 0 THEN
    RAISE EXCEPTION 'revision_removes_learner_data: %', array_to_string(v_issues,' | ') USING ERRCODE='22023';
  END IF;

  -- Finals are replaced or removed only when no attempt history is attached.
  SELECT f.id INTO v_live_final_id FROM public.course_finals f WHERE f.course_id=p_course_id;
  SELECT f->>'id' INTO v_snap_final_id FROM jsonb_array_elements(v_snap->'finals') f LIMIT 1;
  IF v_live_final_id IS NOT NULL AND v_live_final_id IS DISTINCT FROM v_snap_final_id THEN
    IF EXISTS (SELECT 1 FROM public.final_attempts a WHERE a.final_id=v_live_final_id) THEN
      RAISE EXCEPTION 'revision_removes_learner_data: final deneme geçmişi var' USING ERRCODE='22023';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.final_questions q JOIN public.course_finals f ON f.id=q.final_id
       WHERE f.course_id=p_course_id
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finalQuestions') s WHERE s->>'id'=q.id)
         AND EXISTS (SELECT 1 FROM public.final_answers a WHERE a.question_id=q.id)) THEN
    RAISE EXCEPTION 'revision_removes_learner_data: final sorusu cevaplanmış' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.mini_projects pj
       WHERE pj.course_id=p_course_id
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'projects') s WHERE s->>'id'=pj.id)
         AND EXISTS (SELECT 1 FROM public.mini_project_progress mp WHERE mp.project_id=pj.id)) THEN
    RAISE EXCEPTION 'revision_removes_learner_data: mini proje ilerlemesi var' USING ERRCODE='22023';
  END IF;

  INSERT INTO app_private.course_revision_publish_guard(transaction_id,course_id)
    VALUES(txid_current(),p_course_id);

  -- ---------------------------------------------------------------------
  -- Course metadata (allowlisted columns only)
  -- ---------------------------------------------------------------------
  UPDATE public.courses SET
    title=coalesce(nullif(btrim(v_snap->'course'->>'title'),''),title),
    subtitle=v_snap->'course'->>'subtitle',
    description=v_snap->'course'->>'description',
    cover_key=CASE WHEN v_snap->'course' ? 'cover_key' THEN v_snap->'course'->>'cover_key' ELSE cover_key END,
    category_id=CASE WHEN v_snap->'course' ? 'category_id' THEN v_snap->'course'->>'category_id' ELSE category_id END,
    difficulty=coalesce(nullif(v_snap->'course'->>'difficulty',''),difficulty),
    language=coalesce(nullif(v_snap->'course'->>'language',''),language),
    estimated_minutes=CASE WHEN v_snap->'course' ? 'estimated_minutes'
      THEN nullif(v_snap->'course'->>'estimated_minutes','')::integer ELSE estimated_minutes END,
    outcomes_json=CASE WHEN jsonb_typeof(v_snap->'course'->'outcomes_json')='array'
      THEN v_snap->'course'->'outcomes_json' ELSE outcomes_json END,
    prerequisites_json=CASE WHEN jsonb_typeof(v_snap->'course'->'prerequisites_json')='array'
      THEN v_snap->'course'->'prerequisites_json' ELSE prerequisites_json END,
    skills_json=CASE WHEN jsonb_typeof(v_snap->'course'->'skills_json')='array'
      THEN v_snap->'course'->'skills_json' ELSE skills_json END,
    target_audience=v_snap->'course'->>'target_audience',
    instructor_name=v_snap->'course'->>'instructor_name',
    instructor_title=v_snap->'course'->>'instructor_title',
    review_revision=p_revision, content_version=content_version+1, updated_at=now()
  WHERE id=p_course_id;

  -- ---------------------------------------------------------------------
  -- Move every live position out of the way, then insert draft rows at a
  -- distinct temporary range so unique(parent, position) never collides.
  -- ---------------------------------------------------------------------
  UPDATE public.course_modules SET position=position+1000000 WHERE course_id=p_course_id;
  UPDATE public.lessons l SET position=l.position+1000000 FROM public.course_modules m
    WHERE l.module_id=m.id AND m.course_id=p_course_id;
  UPDATE public.lesson_blocks b SET position=b.position+1000000 FROM public.lessons l
    JOIN public.course_modules m ON m.id=l.module_id WHERE b.lesson_id=l.id AND m.course_id=p_course_id;
  UPDATE public.quizzes SET position=position+1000000 WHERE course_id=p_course_id;
  UPDATE public.questions q SET position=q.position+1000000 FROM public.quizzes z
    WHERE q.quiz_id=z.id AND z.course_id=p_course_id;
  UPDATE public.answer_options o SET position=o.position+1000000 FROM public.questions q
    JOIN public.quizzes z ON z.id=q.quiz_id WHERE o.question_id=q.id AND z.course_id=p_course_id;
  UPDATE public.final_questions q SET position=q.position+1000000 FROM public.course_finals f
    WHERE q.final_id=f.id AND f.course_id=p_course_id;
  UPDATE public.final_answer_options o SET position=o.position+1000000 FROM public.final_questions q
    JOIN public.course_finals f ON f.id=q.final_id WHERE o.question_id=q.id AND f.course_id=p_course_id;

  -- ---------------------------------------------------------------------
  -- Modules
  -- ---------------------------------------------------------------------
  INSERT INTO public.course_modules (id,course_id,name,description,position)
  SELECT s->>'id', p_course_id, coalesce(s->>'name',''), s->>'description', 2000000+ord
  FROM jsonb_array_elements(v_snap->'modules') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET name=excluded.name, description=excluded.description, updated_at=now()
  WHERE public.course_modules.course_id=p_course_id;

  -- ---------------------------------------------------------------------
  -- Lessons (may move between modules)
  -- ---------------------------------------------------------------------
  INSERT INTO public.lessons (id,module_id,title,type,estimated_minutes,objective,blocks_version,
    completion_rule,preview,position,xp_reward)
  SELECT s->>'id', s->>'module_id', coalesce(s->>'title',''), coalesce(s->>'type','reading'),
    nullif(s->>'estimated_minutes','')::integer, s->>'objective',
    greatest(coalesce((s->>'blocks_version')::integer,1),1),
    coalesce(s->>'completion_rule','view'), coalesce((s->>'preview')::boolean,false),
    2000000+ord, coalesce((s->>'xp_reward')::integer,10)
  FROM jsonb_array_elements(v_snap->'lessons') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET module_id=excluded.module_id, title=excluded.title, type=excluded.type,
    estimated_minutes=excluded.estimated_minutes, objective=excluded.objective,
    blocks_version=excluded.blocks_version, completion_rule=excluded.completion_rule,
    preview=excluded.preview, xp_reward=excluded.xp_reward, updated_at=now()
  WHERE public.lessons.module_id IN (
    SELECT m.id FROM public.course_modules m WHERE m.course_id=p_course_id);

  -- ---------------------------------------------------------------------
  -- Blocks and assets
  -- ---------------------------------------------------------------------
  INSERT INTO public.lesson_blocks (id,lesson_id,type,position,payload_json)
  SELECT s->>'id', s->>'lesson_id', coalesce(s->>'type','markdown'), 2000000+ord,
    coalesce(s->'payload_json','{}'::jsonb)
  FROM jsonb_array_elements(v_snap->'blocks') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET type=excluded.type, payload_json=excluded.payload_json, updated_at=now()
  WHERE EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
                WHERE l.id=public.lesson_blocks.lesson_id AND m.course_id=p_course_id);

  INSERT INTO public.lesson_assets (id,lesson_id,kind,uri,bytes,checksum,version)
  SELECT (s->>'id')::uuid, s->>'lesson_id', coalesce(s->>'kind','video'), s->>'uri',
    nullif(s->>'bytes','')::bigint, s->>'checksum', greatest(coalesce((s->>'version')::integer,1),1)
  FROM jsonb_array_elements(v_snap->'assets') AS t(s)
  ON CONFLICT (id) DO UPDATE SET kind=excluded.kind, uri=excluded.uri, bytes=excluded.bytes,
    checksum=excluded.checksum
  WHERE EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
                WHERE l.id=public.lesson_assets.lesson_id AND m.course_id=p_course_id);

  -- ---------------------------------------------------------------------
  -- Quizzes and questions (bump the quiz version when content changes)
  -- ---------------------------------------------------------------------
  UPDATE public.quizzes z SET quiz_version=z.quiz_version+1
  WHERE z.course_id=p_course_id AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_snap->'quizzes') s WHERE s->>'id'=z.id AND (
      z.title IS DISTINCT FROM s->>'title'
      OR z.description IS DISTINCT FROM s->>'description'
      OR z.pass_percent IS DISTINCT FROM coalesce((s->>'pass_percent')::integer,z.pass_percent)
      OR z.time_limit_seconds IS DISTINCT FROM nullif(s->>'time_limit_seconds','')::integer
      OR z.xp_reward IS DISTINCT FROM coalesce((s->>'xp_reward')::integer,z.xp_reward)
      OR z.lesson_id IS DISTINCT FROM nullif(s->>'lesson_id','')
      OR public.course_revision_live_quiz_content(z.id)
         IS DISTINCT FROM public.course_revision_snapshot_quiz_content(v_snap,z.id)));

  INSERT INTO public.quizzes (id,lesson_id,course_id,title,description,quiz_version,question_count,
    time_limit_seconds,pass_percent,xp_reward,position)
  SELECT s->>'id', nullif(s->>'lesson_id',''), p_course_id, coalesce(s->>'title',''), s->>'description',
    greatest(coalesce((s->>'quiz_version')::integer,1),1),
    (SELECT count(*) FROM jsonb_array_elements(v_snap->'questions') q WHERE q->>'quiz_id'=s->>'id'),
    nullif(s->>'time_limit_seconds','')::integer, coalesce((s->>'pass_percent')::integer,70),
    coalesce((s->>'xp_reward')::integer,25), 2000000+ord
  FROM jsonb_array_elements(v_snap->'quizzes') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET lesson_id=excluded.lesson_id, title=excluded.title,
    description=excluded.description, question_count=excluded.question_count,
    time_limit_seconds=excluded.time_limit_seconds, pass_percent=excluded.pass_percent,
    xp_reward=excluded.xp_reward, position=excluded.position, updated_at=now()
  WHERE public.quizzes.course_id=p_course_id;

  INSERT INTO public.questions (id,quiz_id,type,prompt,payload_json,explanation,points,position)
  SELECT s->>'id', s->>'quiz_id', coalesce(s->>'type','single'), coalesce(s->>'prompt',''),
    coalesce(s->'payload_json','{}'::jsonb), s->>'explanation', greatest(coalesce((s->>'points')::integer,10),1),
    2000000+ord
  FROM jsonb_array_elements(v_snap->'questions') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET quiz_id=excluded.quiz_id, type=excluded.type, prompt=excluded.prompt,
    payload_json=excluded.payload_json, explanation=excluded.explanation, points=excluded.points, updated_at=now()
  WHERE EXISTS (SELECT 1 FROM public.quizzes z WHERE z.id=public.questions.quiz_id AND z.course_id=p_course_id);

  INSERT INTO public.answer_options (id,question_id,label,is_correct,match_key,position)
  SELECT s->>'id', s->>'question_id', coalesce(s->>'label',''), coalesce((s->>'is_correct')::boolean,false),
    s->>'match_key', 2000000+ord
  FROM jsonb_array_elements(v_snap->'options') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET question_id=excluded.question_id, label=excluded.label,
    is_correct=excluded.is_correct, match_key=excluded.match_key
  WHERE EXISTS (SELECT 1 FROM public.questions q JOIN public.quizzes z ON z.id=q.quiz_id
                WHERE q.id=public.answer_options.question_id AND z.course_id=p_course_id);

  -- ---------------------------------------------------------------------
  -- Finals
  -- ---------------------------------------------------------------------
  IF v_live_final_id IS NOT NULL AND v_live_final_id IS DISTINCT FROM v_snap_final_id THEN
    DELETE FROM public.course_finals WHERE id=v_live_final_id;
    v_live_final_id := NULL;
  END IF;

  UPDATE public.course_finals f SET version=f.version+1
  WHERE f.id=v_snap_final_id AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_snap->'finals') s WHERE s->>'id'=f.id AND (
      f.title IS DISTINCT FROM s->>'title'
      OR f.description IS DISTINCT FROM s->>'description'
      OR f.pass_percent IS DISTINCT FROM coalesce((s->>'pass_percent')::integer,f.pass_percent)
      OR f.time_limit_seconds IS DISTINCT FROM nullif(s->>'time_limit_seconds','')::integer
      OR public.course_revision_live_final_content(f.id)
         IS DISTINCT FROM public.course_revision_snapshot_final_content(v_snap,f.id)));

  INSERT INTO public.course_finals (id,course_id,title,description,version,pass_percent,
    time_limit_seconds,published)
  SELECT s->>'id', p_course_id, coalesce(s->>'title','Final'), s->>'description',
    greatest(coalesce((s->>'version')::integer,1),1), coalesce((s->>'pass_percent')::integer,70),
    nullif(s->>'time_limit_seconds','')::integer, coalesce((s->>'published')::boolean,true)
  FROM jsonb_array_elements(v_snap->'finals') AS t(s)
  ON CONFLICT (id) DO UPDATE SET title=excluded.title, description=excluded.description,
    pass_percent=excluded.pass_percent, time_limit_seconds=excluded.time_limit_seconds,
    published=excluded.published, updated_at=now()
  WHERE public.course_finals.course_id=p_course_id;

  INSERT INTO public.final_questions (id,final_id,type,prompt,payload_json,explanation,points,position)
  SELECT s->>'id', s->>'final_id', coalesce(s->>'type','single'), coalesce(s->>'prompt',''),
    coalesce(s->'payload_json','{}'::jsonb), s->>'explanation', greatest(coalesce((s->>'points')::integer,10),1),
    2000000+ord
  FROM jsonb_array_elements(v_snap->'finalQuestions') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET final_id=excluded.final_id, type=excluded.type, prompt=excluded.prompt,
    payload_json=excluded.payload_json, explanation=excluded.explanation, points=excluded.points
  WHERE EXISTS (SELECT 1 FROM public.course_finals f WHERE f.id=public.final_questions.final_id
                AND f.course_id=p_course_id);

  INSERT INTO public.final_answer_options (id,question_id,label,is_correct,match_key,position)
  SELECT s->>'id', s->>'question_id', coalesce(s->>'label',''), coalesce((s->>'is_correct')::boolean,false),
    s->>'match_key', 2000000+ord
  FROM jsonb_array_elements(v_snap->'finalOptions') WITH ORDINALITY AS t(s,ord)
  ON CONFLICT (id) DO UPDATE SET question_id=excluded.question_id, label=excluded.label,
    is_correct=excluded.is_correct, match_key=excluded.match_key
  WHERE EXISTS (SELECT 1 FROM public.final_questions q JOIN public.course_finals f ON f.id=q.final_id
                WHERE q.id=public.final_answer_options.question_id AND f.course_id=p_course_id);

  -- ---------------------------------------------------------------------
  -- Mini projects
  -- ---------------------------------------------------------------------
  INSERT INTO public.mini_projects (id,course_id,slug,title,description,level,estimated_minutes,
    goals_json,requirements_json,steps_json,starter_code,starter_language,hints_json,
    expected_output,solution_code,solution_language,checklist_json,published)
  SELECT s->>'id', p_course_id, s->>'slug', coalesce(s->>'title',''), coalesce(s->>'description',''),
    coalesce(s->>'level','beginner'), coalesce((s->>'estimated_minutes')::integer,30),
    coalesce(s->'goals_json','[]'::jsonb), coalesce(s->'requirements_json','[]'::jsonb),
    coalesce(s->'steps_json','[]'::jsonb), coalesce(s->>'starter_code',''),
    coalesce(s->>'starter_language','python'), coalesce(s->'hints_json','[]'::jsonb),
    coalesce(s->>'expected_output',''), coalesce(s->>'solution_code',''),
    coalesce(s->>'solution_language','python'), coalesce(s->'checklist_json','[]'::jsonb),
    coalesce((s->>'published')::boolean,true)
  FROM jsonb_array_elements(v_snap->'projects') AS t(s)
  ON CONFLICT (id) DO UPDATE SET slug=excluded.slug, title=excluded.title, description=excluded.description,
    level=excluded.level, estimated_minutes=excluded.estimated_minutes, goals_json=excluded.goals_json,
    requirements_json=excluded.requirements_json, steps_json=excluded.steps_json,
    starter_code=excluded.starter_code, starter_language=excluded.starter_language,
    hints_json=excluded.hints_json, expected_output=excluded.expected_output,
    solution_code=excluded.solution_code, solution_language=excluded.solution_language,
    checklist_json=excluded.checklist_json, published=excluded.published, updated_at=now()
  WHERE public.mini_projects.course_id=p_course_id;

  -- ---------------------------------------------------------------------
  -- Removals (guards above already proved they carry no learner data)
  -- ---------------------------------------------------------------------
  DELETE FROM public.answer_options o USING public.questions q, public.quizzes z
   WHERE o.question_id=q.id AND q.quiz_id=z.id AND z.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'options') s WHERE s->>'id'=o.id);
  DELETE FROM public.questions q USING public.quizzes z
   WHERE q.quiz_id=z.id AND z.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'questions') s WHERE s->>'id'=q.id);
  DELETE FROM public.quizzes z
   WHERE z.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'quizzes') s WHERE s->>'id'=z.id);
  DELETE FROM public.final_answer_options o USING public.final_questions q, public.course_finals f
   WHERE o.question_id=q.id AND q.final_id=f.id AND f.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finalOptions') s WHERE s->>'id'=o.id);
  DELETE FROM public.final_questions q USING public.course_finals f
   WHERE q.final_id=f.id AND f.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'finalQuestions') s WHERE s->>'id'=q.id);
  DELETE FROM public.mini_projects pj
   WHERE pj.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'projects') s WHERE s->>'id'=pj.id);
  DELETE FROM public.lesson_blocks b USING public.lessons l, public.course_modules m
   WHERE b.lesson_id=l.id AND l.module_id=m.id AND m.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'blocks') s WHERE s->>'id'=b.id);
  DELETE FROM public.lesson_assets a USING public.lessons l, public.course_modules m
   WHERE a.lesson_id=l.id AND l.module_id=m.id AND m.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'assets') s WHERE s->>'id'=a.id::text);
  DELETE FROM public.lessons l USING public.course_modules m
   WHERE l.module_id=m.id AND m.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'lessons') s WHERE s->>'id'=l.id);
  DELETE FROM public.course_modules m
   WHERE m.course_id=p_course_id
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_snap->'modules') s WHERE s->>'id'=m.id);
  IF v_live_final_id IS NOT NULL AND v_snap_final_id IS NULL THEN
    DELETE FROM public.course_finals WHERE id=v_live_final_id;
  END IF;

  -- ---------------------------------------------------------------------
  -- Final ordering comes from snapshot array order.
  -- ---------------------------------------------------------------------
  UPDATE public.course_modules m SET position=o.ord FROM (
    SELECT e->>'id' AS id, row_number() OVER ()::integer AS ord
    FROM jsonb_array_elements(v_snap->'modules') e) o
  WHERE m.id=o.id AND m.course_id=p_course_id;
  UPDATE public.lessons l SET position=o.ord FROM (
    SELECT e->>'id' AS id, row_number() OVER (PARTITION BY e->>'module_id')::integer AS ord
    FROM jsonb_array_elements(v_snap->'lessons') e) o
  WHERE l.id=o.id AND EXISTS (SELECT 1 FROM public.course_modules m WHERE m.id=l.module_id AND m.course_id=p_course_id);
  UPDATE public.lesson_blocks b SET position=o.ord FROM (
    SELECT e->>'id' AS id, row_number() OVER (PARTITION BY e->>'lesson_id')::integer AS ord
    FROM jsonb_array_elements(v_snap->'blocks') e) o
  WHERE b.id=o.id AND EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
                              WHERE l.id=b.lesson_id AND m.course_id=p_course_id);
  UPDATE public.quizzes z SET position=o.ord FROM (
    SELECT e->>'id' AS id, row_number() OVER ()::integer AS ord
    FROM jsonb_array_elements(v_snap->'quizzes') e) o
  WHERE z.id=o.id AND z.course_id=p_course_id;
  UPDATE public.questions q SET position=o.ord FROM (
    SELECT e->>'id' AS id, row_number() OVER (PARTITION BY e->>'quiz_id')::integer AS ord
    FROM jsonb_array_elements(v_snap->'questions') e) o
  WHERE q.id=o.id AND EXISTS (SELECT 1 FROM public.quizzes z WHERE z.id=q.quiz_id AND z.course_id=p_course_id);
  UPDATE public.answer_options a SET position=o.ord FROM (
    SELECT e->>'id' AS id, row_number() OVER (PARTITION BY e->>'question_id')::integer AS ord
    FROM jsonb_array_elements(v_snap->'options') e) o
  WHERE a.id=o.id AND EXISTS (SELECT 1 FROM public.questions q JOIN public.quizzes z ON z.id=q.quiz_id
                              WHERE q.id=a.question_id AND z.course_id=p_course_id);
  UPDATE public.final_questions q SET position=greatest(o.ord,1) FROM (
    SELECT e->>'id' AS id, row_number() OVER (PARTITION BY e->>'final_id')::integer AS ord
    FROM jsonb_array_elements(v_snap->'finalQuestions') e) o
  WHERE q.id=o.id AND EXISTS (SELECT 1 FROM public.course_finals f WHERE f.id=q.final_id AND f.course_id=p_course_id);
  UPDATE public.final_answer_options a SET position=greatest(o.ord,1) FROM (
    SELECT e->>'id' AS id, row_number() OVER (PARTITION BY e->>'question_id')::integer AS ord
    FROM jsonb_array_elements(v_snap->'finalOptions') e) o
  WHERE a.id=o.id AND EXISTS (SELECT 1 FROM public.final_questions q JOIN public.course_finals f ON f.id=q.final_id
                              WHERE q.id=a.question_id AND f.course_id=p_course_id);

  -- ---------------------------------------------------------------------
  -- Integrity: every snapshot row must belong to this course.
  -- ---------------------------------------------------------------------
  IF (SELECT count(*) FROM public.course_modules WHERE course_id=p_course_id)
       <> jsonb_array_length(v_snap->'modules')
     OR (SELECT count(*) FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
         WHERE m.course_id=p_course_id) <> jsonb_array_length(v_snap->'lessons')
     OR (SELECT count(*) FROM public.lesson_blocks b JOIN public.lessons l ON l.id=b.lesson_id
         JOIN public.course_modules m ON m.id=l.module_id WHERE m.course_id=p_course_id)
         <> jsonb_array_length(v_snap->'blocks')
     OR (SELECT count(*) FROM public.lesson_assets a JOIN public.lessons l ON l.id=a.lesson_id
         JOIN public.course_modules m ON m.id=l.module_id WHERE m.course_id=p_course_id)
         <> jsonb_array_length(v_snap->'assets')
     OR (SELECT count(*) FROM public.quizzes WHERE course_id=p_course_id)
         <> jsonb_array_length(v_snap->'quizzes')
     OR (SELECT count(*) FROM public.questions q JOIN public.quizzes z ON z.id=q.quiz_id
         WHERE z.course_id=p_course_id) <> jsonb_array_length(v_snap->'questions')
     OR (SELECT count(*) FROM public.answer_options o JOIN public.questions q ON q.id=o.question_id
         JOIN public.quizzes z ON z.id=q.quiz_id WHERE z.course_id=p_course_id)
         <> jsonb_array_length(v_snap->'options')
     OR (SELECT count(*) FROM public.course_finals WHERE course_id=p_course_id)
         <> jsonb_array_length(v_snap->'finals')
     OR (SELECT count(*) FROM public.final_questions q JOIN public.course_finals f ON f.id=q.final_id
         WHERE f.course_id=p_course_id) <> jsonb_array_length(v_snap->'finalQuestions')
     OR (SELECT count(*) FROM public.final_answer_options o JOIN public.final_questions q ON q.id=o.question_id
         JOIN public.course_finals f ON f.id=q.final_id WHERE f.course_id=p_course_id)
         <> jsonb_array_length(v_snap->'finalOptions')
     OR (SELECT count(*) FROM public.mini_projects WHERE course_id=p_course_id)
         <> jsonb_array_length(v_snap->'projects') THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE='22023';
  END IF;

  PERFORM public.validate_course_review_publication(p_course_id);
  UPDATE public.course_revisions SET status='published',draft_state='published',draft_updated_at=now()
    WHERE course_id=p_course_id AND revision=p_revision;
  INSERT INTO public.publication_receipts(course_id,revision,published_by)
    VALUES(p_course_id,p_revision,auth.uid());
  INSERT INTO public.audit_events(actor_id,action,entity_type,entity_id,detail)
    VALUES(auth.uid(),'course.revision.publish','course',p_course_id,jsonb_build_object('revision',p_revision));
  DELETE FROM app_private.course_revision_publish_guard WHERE transaction_id=txid_current() AND course_id=p_course_id;
  RETURN jsonb_build_object('courseId',p_course_id,'revision',p_revision,'status','published',
    'baseContentVersion',v_revision.base_content_version,'createdAt',v_revision.created_at,
    'updatedAt',now(),'submittedAt',v_revision.submitted_at,'reviewedBy',v_revision.reviewed_by,
    'reviewedAt',v_revision.reviewed_at,'reviewNote',v_revision.review_note,
    'contentVersion',v_course.content_version+1,'publishedAt',now(),'snapshot',v_snap);
END $$;

REVOKE ALL ON FUNCTION public.course_revision_live_quiz_content(text),
  public.course_revision_snapshot_quiz_content(jsonb,text),
  public.course_revision_live_final_content(text),
  public.course_revision_snapshot_final_content(jsonb,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.api_publish_course_revision(text,integer,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_publish_course_revision(text,integer,timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_course_cover(text) TO authenticated;

COMMIT;
