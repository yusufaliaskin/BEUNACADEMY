BEGIN;

-- Private transaction marker: clients cannot set it by changing a request GUC.
CREATE TABLE IF NOT EXISTS app_private.course_revision_publish_guard (
  transaction_id bigint NOT NULL,
  course_id text NOT NULL,
  PRIMARY KEY (transaction_id,course_id)
);
REVOKE ALL ON app_private.course_revision_publish_guard FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.course_revision_publish_guard_active(p_course_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM app_private.course_revision_publish_guard
    WHERE transaction_id=txid_current() AND course_id=p_course_id)
$$;
REVOKE ALL ON FUNCTION public.course_revision_publish_guard_active(text) FROM PUBLIC,anon,authenticated;

-- Allow the protected publisher to pass the existing published-content freeze.
CREATE OR REPLACE FUNCTION public.guard_curriculum_edit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_parent_column text := TG_ARGV[0];
  v_old text; v_new text; v_course_id text; v_course public.courses%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD)->>v_parent_column; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW)->>v_parent_column; END IF;
  IF TG_OP='UPDATE' AND v_new IS DISTINCT FROM v_old THEN
    RAISE EXCEPTION 'curriculum_parent_immutable' USING ERRCODE='22023';
  END IF;
  v_new := coalesce(v_new,v_old);
  CASE v_parent_column
    WHEN 'course_id' THEN v_course_id:=v_new;
    WHEN 'module_id' THEN SELECT course_id INTO v_course_id FROM public.course_modules WHERE id=v_new;
    WHEN 'lesson_id' THEN SELECT m.course_id INTO v_course_id FROM public.lessons l
      JOIN public.course_modules m ON m.id=l.module_id WHERE l.id=v_new;
    WHEN 'quiz_id' THEN SELECT course_id INTO v_course_id FROM public.quizzes WHERE id=v_new;
    WHEN 'question_id' THEN
      IF TG_NARGS>1 AND TG_ARGV[1]='final_questions' THEN
        SELECT f.course_id INTO v_course_id FROM public.final_questions q
        JOIN public.course_finals f ON f.id=q.final_id WHERE q.id=v_new;
      ELSE
        SELECT z.course_id INTO v_course_id FROM public.questions q
        JOIN public.quizzes z ON z.id=q.quiz_id WHERE q.id=v_new;
      END IF;
    WHEN 'final_id' THEN SELECT course_id INTO v_course_id FROM public.course_finals WHERE id=v_new;
    ELSE RAISE EXCEPTION 'unknown_curriculum_parent';
  END CASE;
  IF TG_TABLE_NAME='quizzes' AND TG_OP<>'DELETE' THEN
    IF NEW.lesson_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
      WHERE l.id=NEW.lesson_id AND m.course_id=v_course_id) THEN
      RAISE EXCEPTION 'quiz_lesson_course_mismatch' USING ERRCODE='22023';
    END IF;
  END IF;
  SELECT * INTO v_course FROM public.courses WHERE id=v_course_id FOR UPDATE NOWAIT;
  IF (v_course.published OR v_course.review_status NOT IN ('draft','changes_requested'))
     AND NOT public.course_revision_publish_guard_active(v_course_id) THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE='55000';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_course_publish()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF current_user='authenticated' AND NEW.owner_id IS NULL THEN NEW.owner_id:=auth.uid(); END IF;
    IF current_user IN ('anon','authenticated') AND (
      NEW.published OR NEW.review_status<>'draft' OR NEW.review_revision<>0
      OR NEW.submitted_at IS NOT NULL OR NEW.review_note IS NOT NULL OR NEW.reviewed_by IS NOT NULL
      OR NEW.reviewed_at IS NOT NULL OR NEW.published_at IS NOT NULL OR NEW.archived_at IS NOT NULL
      OR (NEW.owner_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin())) THEN
      RAISE EXCEPTION 'invalid_draft_course' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'course_identity_immutable' USING ERRCODE='22023'; END IF;
  IF current_user IN ('anon','authenticated') AND (
    ROW(NEW.published,NEW.review_status,NEW.review_revision,NEW.submitted_at,NEW.review_note,
        NEW.reviewed_by,NEW.reviewed_at,NEW.published_at,NEW.archived_at)
    IS DISTINCT FROM ROW(OLD.published,OLD.review_status,OLD.review_revision,OLD.submitted_at,OLD.review_note,
        OLD.reviewed_by,OLD.reviewed_at,OLD.published_at,OLD.archived_at)
    OR NEW.content_version IS DISTINCT FROM OLD.content_version
    OR (NEW.owner_id IS DISTINCT FROM OLD.owner_id AND NOT public.is_admin())) THEN
    RAISE EXCEPTION 'course_workflow_requires_rpc' USING ERRCODE='42501';
  END IF;
  IF OLD.review_status IN ('submitted','approved','published','archived')
     AND (to_jsonb(NEW)-ARRAY['published','review_status','review_revision','review_note','submitted_at',
       'reviewed_by','reviewed_at','published_at','archived_at','owner_id','updated_at','search_vector','content_version'])
       IS DISTINCT FROM
       (to_jsonb(OLD)-ARRAY['published','review_status','review_revision','review_note','submitted_at',
       'reviewed_by','reviewed_at','published_at','archived_at','owner_id','updated_at','search_vector','content_version'])
  THEN
    IF current_user='authenticated' OR NOT public.course_revision_publish_guard_active(OLD.id) THEN
      RAISE EXCEPTION 'course_content_frozen' USING ERRCODE='55000';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.course_revision_array_without(p_items jsonb,p_column text,p_nested text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(
    CASE WHEN p_nested IS NULL THEN item-p_column
      ELSE jsonb_set(item,ARRAY[p_nested],coalesce(item->p_nested,'{}'::jsonb)-p_column) END
    ORDER BY item->>'id'),'[]'::jsonb)
  FROM jsonb_array_elements(p_items) AS x(item)
$$;

CREATE OR REPLACE FUNCTION public.api_publish_course_revision(
  p_course_id text,p_revision integer,p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_revision public.course_revisions%ROWTYPE;
  v_live jsonb;
  v_key text;
  v_item jsonb;
  v_module_id text;
  v_lesson_id text;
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

  v_live:=public.capture_course_review_snapshot(p_course_id);
  IF jsonb_typeof(v_revision.snapshot_json->'course') IS DISTINCT FROM 'object'
     OR ((v_revision.snapshot_json->'course')-ARRAY['title','description','updated_at','search_vector','content_version'])
       IS DISTINCT FROM ((v_live->'course')-ARRAY['title','description','updated_at','search_vector','content_version']) THEN
    RAISE EXCEPTION 'unsupported_revision_changes' USING ERRCODE='22023';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['modules','lessons','assets','quizzes','questions','options',
       'finals','finalQuestions','finalOptions','projects'] LOOP
    IF jsonb_typeof(v_revision.snapshot_json->v_key) IS DISTINCT FROM 'array'
       OR public.course_revision_array_without(v_revision.snapshot_json->v_key,
          CASE v_key WHEN 'modules' THEN 'name' WHEN 'lessons' THEN 'title' ELSE '' END)
          IS DISTINCT FROM public.course_revision_array_without(v_live->v_key,
          CASE v_key WHEN 'modules' THEN 'name' WHEN 'lessons' THEN 'title' ELSE '' END) THEN
      RAISE EXCEPTION 'unsupported_revision_changes' USING ERRCODE='22023';
    END IF;
  END LOOP;
  IF public.course_revision_array_without(v_revision.snapshot_json->'blocks','text','payload_json')
     IS DISTINCT FROM public.course_revision_array_without(v_live->'blocks','text','payload_json') THEN
    RAISE EXCEPTION 'unsupported_revision_changes' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_revision.snapshot_json->'blocks') b
      WHERE jsonb_typeof(b->'payload_json') IS DISTINCT FROM 'object'
        OR (b->'payload_json' ? 'text' AND jsonb_typeof(b->'payload_json'->'text') IS DISTINCT FROM 'string'))
     OR jsonb_typeof(v_revision.snapshot_json->'course'->'title') IS DISTINCT FROM 'string'
     OR jsonb_typeof(v_revision.snapshot_json->'course'->'description') NOT IN ('string','null') THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE='22023';
  END IF;

  INSERT INTO app_private.course_revision_publish_guard(transaction_id,course_id)
    VALUES(txid_current(),p_course_id);
  UPDATE public.courses SET title=v_revision.snapshot_json->'course'->>'title',
    description=v_revision.snapshot_json->'course'->>'description',
    review_revision=p_revision,content_version=content_version+1,updated_at=now()
    WHERE id=p_course_id;
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_revision.snapshot_json->'modules') LOOP
    UPDATE public.course_modules SET name=v_item->>'name',updated_at=now()
      WHERE id=v_item->>'id' AND course_id=p_course_id;
  END LOOP;
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_revision.snapshot_json->'lessons') LOOP
    UPDATE public.lessons l SET title=v_item->>'title',updated_at=now()
      FROM public.course_modules m WHERE l.id=v_item->>'id' AND l.module_id=m.id AND m.course_id=p_course_id;
  END LOOP;
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_revision.snapshot_json->'blocks') LOOP
    UPDATE public.lesson_blocks b SET payload_json=b.payload_json||jsonb_build_object('text',v_item->'payload_json'->'text')
      FROM public.lessons l JOIN public.course_modules m ON m.id=l.module_id
      WHERE b.id=v_item->>'id' AND b.lesson_id=l.id AND m.course_id=p_course_id
        AND v_item->'payload_json' ? 'text';
  END LOOP;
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
    'contentVersion',v_course.content_version+1,'publishedAt',now(),'snapshot',v_revision.snapshot_json);
END $$;

REVOKE ALL ON FUNCTION public.course_revision_array_without(jsonb,text,text),
  public.api_publish_course_revision(text,integer,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.api_publish_course_revision(text,integer,timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.course_revision_array_without(jsonb,text,text) FROM authenticated;

COMMIT;
