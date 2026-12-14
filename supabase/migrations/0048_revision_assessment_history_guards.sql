BEGIN;

-- Dynamic FK checks run on each assessment/project parent before DELETE. This
-- closes the gap between api_publish_course_revision's early history checks
-- and the cascade deletes: concurrent learner inserts serialize on the parent
-- FK key-share lock, then this trigger observes committed dependent rows.
CREATE OR REPLACE FUNCTION public.guard_revision_learner_references()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_fk record; v_exists boolean;
BEGIN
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
      AND NOT (
        (TG_TABLE_NAME='lessons' AND n.nspname='public'
          AND c.relname IN ('lesson_blocks','lesson_assets','quizzes'))
        OR (TG_TABLE_NAME='quizzes' AND n.nspname='public' AND c.relname='questions')
        OR (TG_TABLE_NAME='questions' AND n.nspname='public' AND c.relname='answer_options')
        OR (TG_TABLE_NAME='course_finals' AND n.nspname='public' AND c.relname='final_questions')
        OR (TG_TABLE_NAME='final_questions' AND n.nspname='public' AND c.relname='final_answer_options')
      )
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)',
      v_fk.nspname,v_fk.relname,v_fk.attname) INTO v_exists USING OLD.id;
    IF v_exists THEN
      RAISE EXCEPTION 'revision_removes_learner_data: dependent row exists for %', TG_TABLE_NAME
        USING ERRCODE='22023';
    END IF;
  END LOOP;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_revision_quiz_references ON public.quizzes;
CREATE TRIGGER trg_revision_quiz_references BEFORE DELETE ON public.quizzes
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();
DROP TRIGGER IF EXISTS trg_revision_question_references ON public.questions;
CREATE TRIGGER trg_revision_question_references BEFORE DELETE ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();
DROP TRIGGER IF EXISTS trg_revision_final_references ON public.course_finals;
CREATE TRIGGER trg_revision_final_references BEFORE DELETE ON public.course_finals
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();
DROP TRIGGER IF EXISTS trg_revision_final_question_references ON public.final_questions;
CREATE TRIGGER trg_revision_final_question_references BEFORE DELETE ON public.final_questions
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();
DROP TRIGGER IF EXISTS trg_revision_project_references ON public.mini_projects;
CREATE TRIGGER trg_revision_project_references BEFORE DELETE ON public.mini_projects
  FOR EACH ROW EXECUTE FUNCTION public.guard_revision_learner_references();

COMMIT;
