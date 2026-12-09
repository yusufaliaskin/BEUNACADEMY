BEGIN;

-- Revision drafts are isolated snapshots. They do not touch the live course or
-- curriculum rows, so enrolled learners continue to read the published edition.
ALTER TABLE public.course_revisions
  ADD COLUMN IF NOT EXISTS draft_state text NOT NULL DEFAULT 'draft'
    CHECK (draft_state IN ('draft','submitted','approved','changes_requested','rejected','published','restored')),
  ADD COLUMN IF NOT EXISTS base_content_version integer,
  ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_note text;

-- Preserve the meaning of historical ledger rows after adding the draft lifecycle.
UPDATE public.course_revisions SET draft_state=status
 WHERE status IN ('published','restored') AND draft_state='draft';

CREATE OR REPLACE FUNCTION public.api_get_or_create_course_revision_draft(p_course_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_course public.courses%ROWTYPE;
  v_revision public.course_revisions%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.can_edit_course(p_course_id, v_actor) THEN
    RAISE EXCEPTION 'course_editor_required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id FOR UPDATE;
  IF NOT FOUND OR NOT v_course.published THEN
    RAISE EXCEPTION 'published_course_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_revision FROM public.course_revisions
   WHERE course_id = p_course_id AND created_by = v_actor
     AND status='draft' AND draft_state IN ('draft','changes_requested','submitted','approved')
   ORDER BY revision DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    SELECT coalesce(max(revision),0)+1 INTO v_revision.revision
      FROM public.course_revisions WHERE course_id = p_course_id;
    INSERT INTO public.course_revisions
      (course_id,revision,status,snapshot_json,created_by,draft_state,base_content_version,draft_updated_at)
    VALUES (p_course_id,v_revision.revision,'draft',public.capture_course_review_snapshot(p_course_id),
      v_actor,'draft',v_course.content_version,now())
    RETURNING * INTO v_revision;
  END IF;
  RETURN jsonb_build_object('courseId',p_course_id,'revision',v_revision.revision,
    'status',v_revision.draft_state,'baseContentVersion',v_revision.base_content_version,
    'createdAt',v_revision.created_at,'createdBy',v_revision.created_by,'updatedAt',v_revision.draft_updated_at,
    'reviewNote',v_revision.review_note,'snapshot',v_revision.snapshot_json);
END $$;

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
    'snapshot',v_revision.snapshot_json);
END $$;

CREATE OR REPLACE FUNCTION public.api_save_course_revision_draft(
  p_course_id text,p_revision integer,p_expected_updated_at timestamptz,p_snapshot jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_revision public.course_revisions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'course_editor_required' USING ERRCODE = '42501';
  END IF;
  IF p_expected_updated_at IS NULL OR jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_snapshot->'course') IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM unnest(ARRAY['modules','lessons','blocks','assets','quizzes','questions',
          'options','finals','finalQuestions','finalOptions','projects']) AS k
         WHERE jsonb_typeof(p_snapshot->k) IS DISTINCT FROM 'array') > 0 THEN
    RAISE EXCEPTION 'invalid_revision_snapshot' USING ERRCODE = '22023';
  END IF;
  UPDATE public.course_revisions SET snapshot_json=p_snapshot,draft_updated_at=now()
   WHERE course_id=p_course_id AND revision=p_revision AND created_by=auth.uid()
     AND draft_state IN ('draft','changes_requested') AND draft_updated_at=p_expected_updated_at
  RETURNING * INTO v_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict' USING ERRCODE = '40001'; END IF;
  RETURN jsonb_build_object('courseId',p_course_id,'revision',p_revision,
    'status',v_revision.draft_state,'createdBy',v_revision.created_by,'updatedAt',v_revision.draft_updated_at,
    'reviewNote',v_revision.review_note,'snapshot',v_revision.snapshot_json);
END $$;

CREATE OR REPLACE FUNCTION public.api_submit_course_revision_draft(
  p_course_id text,p_revision integer,p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_revision public.course_revisions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'course_editor_required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.course_revisions SET draft_state='submitted',submitted_at=now(),reviewed_by=NULL,
    reviewed_at=NULL,review_note=NULL,draft_updated_at=now()
   WHERE course_id=p_course_id AND revision=p_revision AND created_by=auth.uid()
     AND draft_state IN ('draft','changes_requested') AND draft_updated_at=p_expected_updated_at
  RETURNING * INTO v_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict' USING ERRCODE = '40001'; END IF;
  RETURN jsonb_build_object('courseId',p_course_id,'revision',p_revision,'status',v_revision.draft_state,
    'baseContentVersion',v_revision.base_content_version,'createdAt',v_revision.created_at,'createdBy',v_revision.created_by,
    'updatedAt',v_revision.draft_updated_at,'submittedAt',v_revision.submitted_at,
    'snapshot',v_revision.snapshot_json);
END $$;

CREATE OR REPLACE FUNCTION public.api_review_course_revision(
  p_course_id text,p_revision integer,p_decision text,p_note text,p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_revision public.course_revisions%ROWTYPE; v_state text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_decision NOT IN ('approve','request_changes','reject') OR char_length(coalesce(p_note,''))>2000
     OR (p_decision='request_changes' AND nullif(btrim(p_note),'') IS NULL) THEN
    RAISE EXCEPTION 'invalid_revision_decision' USING ERRCODE = '22023';
  END IF;
  v_state := CASE p_decision WHEN 'approve' THEN 'approved'
    WHEN 'request_changes' THEN 'changes_requested' ELSE 'rejected' END;
  UPDATE public.course_revisions SET draft_state=v_state,reviewed_by=auth.uid(),reviewed_at=now(),
    review_note=p_note,draft_updated_at=now()
   WHERE course_id=p_course_id AND revision=p_revision AND draft_state='submitted'
     AND draft_updated_at=p_expected_updated_at
  RETURNING * INTO v_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict' USING ERRCODE = '40001'; END IF;
  RETURN jsonb_build_object('courseId',p_course_id,'revision',p_revision,'status',v_revision.draft_state,
    'baseContentVersion',v_revision.base_content_version,'createdAt',v_revision.created_at,
    'updatedAt',v_revision.draft_updated_at,'submittedAt',v_revision.submitted_at,
    'reviewedBy',v_revision.reviewed_by,'reviewedAt',v_revision.reviewed_at,
    'reviewNote',v_revision.review_note,'snapshot',v_revision.snapshot_json);
END $$;

CREATE OR REPLACE FUNCTION public.api_list_course_revision_reviews()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('courseId',r.course_id,'revision',r.revision,
    'status',r.draft_state,'title',r.snapshot_json->'course'->>'title','createdBy',r.created_by,
    'createdAt',r.created_at,'updatedAt',r.draft_updated_at,'submittedAt',r.submitted_at,
    'reviewedBy',r.reviewed_by,'reviewedAt',r.reviewed_at,'reviewNote',r.review_note,
    'baseContentVersion',r.base_content_version) ORDER BY r.submitted_at DESC)
    FROM public.course_revisions r WHERE r.draft_state IN ('submitted','approved')),'[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.api_get_or_create_course_revision_draft(text),
  public.api_get_course_revision(text,integer), public.api_save_course_revision_draft(text,integer,timestamptz,jsonb),
  public.api_submit_course_revision_draft(text,integer,timestamptz),
  public.api_review_course_revision(text,integer,text,text,timestamptz),
  public.api_list_course_revision_reviews() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.api_get_or_create_course_revision_draft(text),
  public.api_get_course_revision(text,integer), public.api_save_course_revision_draft(text,integer,timestamptz,jsonb),
  public.api_submit_course_revision_draft(text,integer,timestamptz),
  public.api_review_course_revision(text,integer,text,text,timestamptz),
  public.api_list_course_revision_reviews() TO authenticated;

COMMIT;
