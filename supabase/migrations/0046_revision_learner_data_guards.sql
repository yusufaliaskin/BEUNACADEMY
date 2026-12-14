BEGIN;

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
      IF TG_OP <> 'INSERT' THEN SELECT m.course_id INTO v_old_course FROM public.course_modules m WHERE m.id=v_old; END IF;
      IF TG_OP <> 'DELETE' THEN SELECT m.course_id INTO v_new_course FROM public.course_modules m WHERE m.id=v_new; END IF;
      IF TG_OP='DELETE' AND v_old_course IS NULL AND pg_trigger_depth()>1 THEN
        -- A referential action already deleted the parent module.
        RETURN OLD;
      END IF;
      IF (TG_OP <> 'INSERT' AND v_old_course IS NULL) OR (TG_OP <> 'DELETE' AND v_new_course IS NULL) THEN
        RAISE EXCEPTION 'unknown_curriculum_parent' USING ERRCODE='23503';
      END IF;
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
     AND (v_old_course IS DISTINCT FROM v_new_course
       OR NOT public.course_revision_publish_guard_active(coalesce(v_old_course, v_new_course))) THEN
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


-- Preserve rows linked by foreign key when revision publication removes content.
-- Curriculum children are intentionally removed by the publisher; their own
-- dependent rows are checked on asset deletion. All other references are data.
CREATE OR REPLACE FUNCTION public.guard_revision_learner_references()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_fk record; v_exists boolean;
BEGIN
  -- Publication markers are private and transaction-scoped. Check the marker
  -- before resolving parents, which may already be gone in an FK cascade.
  IF NOT EXISTS (SELECT 1 FROM app_private.course_revision_publish_guard
                 WHERE transaction_id=txid_current()) THEN RETURN OLD; END IF;
  FOR v_fk IN
    SELECT n.nspname, c.relname, a.attname
    FROM pg_constraint f
    JOIN pg_class c ON c.oid=f.conrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=f.conrelid AND a.attnum=f.conkey[1]
    JOIN pg_attribute target ON target.attrelid=f.confrelid AND target.attnum=f.confkey[1]
    WHERE f.contype='f' AND f.confrelid=TG_RELID
      AND cardinality(f.conkey)=1 AND target.attname='id'
      AND NOT (TG_TABLE_NAME='lessons' AND n.nspname='public'
               AND c.relname IN ('lesson_blocks','lesson_assets','quizzes'))
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)', v_fk.nspname,v_fk.relname,v_fk.attname)
      INTO v_exists USING OLD.id;
    IF v_exists THEN
      RAISE EXCEPTION 'revision_removes_learner_data: dependent lesson data exists' USING ERRCODE='22023';
    END IF;
  END LOOP;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.guard_revision_learner_references() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_revision_lesson_references ON public.lessons;
CREATE TRIGGER trg_revision_lesson_references BEFORE DELETE ON public.lessons
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();
DROP TRIGGER IF EXISTS trg_revision_asset_references ON public.lesson_assets;
CREATE TRIGGER trg_revision_asset_references BEFORE DELETE ON public.lesson_assets
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();

COMMIT;
