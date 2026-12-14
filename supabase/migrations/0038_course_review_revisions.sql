-- Serialize curriculum writes with review and publish the snapshot that was approved.
BEGIN;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS review_revision integer NOT NULL DEFAULT 0 CHECK (review_revision >= 0);

-- Reuse the shared revision ledger. Keep historical published rows accessible, including
-- courses imported before there were publication receipts.
UPDATE public.courses
SET review_status = 'published'
WHERE published AND review_status <> 'published';

CREATE OR REPLACE FUNCTION public.guard_course_publish()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF current_user = 'authenticated' AND NEW.owner_id IS NULL THEN NEW.owner_id := auth.uid(); END IF;
    IF current_user IN ('anon', 'authenticated') AND (
      NEW.published OR NEW.review_status <> 'draft' OR NEW.review_revision <> 0
      OR NEW.submitted_at IS NOT NULL OR NEW.review_note IS NOT NULL
      OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL
      OR NEW.published_at IS NOT NULL OR NEW.archived_at IS NOT NULL
      OR (NEW.owner_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin())
    ) THEN
      RAISE EXCEPTION 'invalid_draft_course' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'course_identity_immutable' USING ERRCODE = '22023';
  END IF;

  IF current_user IN ('anon','authenticated') AND (
    ROW(NEW.published,NEW.review_status,NEW.review_revision,NEW.submitted_at,NEW.review_note,
        NEW.reviewed_by,NEW.reviewed_at,NEW.published_at,NEW.archived_at)
    IS DISTINCT FROM
    ROW(OLD.published,OLD.review_status,OLD.review_revision,OLD.submitted_at,OLD.review_note,
        OLD.reviewed_by,OLD.reviewed_at,OLD.published_at,OLD.archived_at)
    OR NEW.content_version IS DISTINCT FROM OLD.content_version
    OR (NEW.owner_id IS DISTINCT FROM OLD.owner_id AND NOT public.is_admin())
  ) THEN
    RAISE EXCEPTION 'course_workflow_requires_rpc' USING ERRCODE = '42501';
  END IF;

  IF OLD.review_status IN ('submitted','approved','published','archived')
     AND (to_jsonb(NEW) - ARRAY['published','review_status','review_revision','review_note',
          'submitted_at','reviewed_by','reviewed_at','published_at','archived_at','owner_id',
          'updated_at','search_vector','content_version'])
     IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['published','review_status','review_revision','review_note',
          'submitted_at','reviewed_by','reviewed_at','published_at','archived_at','owner_id',
          'updated_at','search_vector','content_version'])
  THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_course_history()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.published OR OLD.review_status NOT IN ('draft','changes_requested')
    OR OLD.published_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.enrollments WHERE course_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.publication_receipts WHERE course_id = OLD.id)
  THEN
    RAISE EXCEPTION 'course_history_requires_archive' USING ERRCODE = '55000';
  END IF;
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS trg_course_history ON public.courses;
CREATE TRIGGER trg_course_history
  BEFORE DELETE ON public.courses FOR EACH ROW EXECUTE FUNCTION public.guard_course_history();

-- All editions acquire the canonical course lock before their row is changed.
-- NOWAIT avoids waiting behind publish or an edit that already holds a child row lock.
CREATE OR REPLACE FUNCTION public.guard_curriculum_edit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_parent_column text := TG_ARGV[0];
  v_old text;
  v_new text;
  v_course_id text;
  v_course public.courses%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD)->>v_parent_column; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW)->>v_parent_column; END IF;
  IF TG_OP = 'UPDATE' AND v_new IS DISTINCT FROM v_old THEN
    RAISE EXCEPTION 'curriculum_parent_immutable' USING ERRCODE = '22023';
  END IF;

  v_new := coalesce(v_new, v_old);
  CASE v_parent_column
    WHEN 'course_id' THEN v_course_id := v_new;
    WHEN 'module_id' THEN
      SELECT course_id INTO v_course_id FROM public.course_modules WHERE id = v_new;
    WHEN 'lesson_id' THEN
      SELECT m.course_id INTO v_course_id FROM public.lessons l
      JOIN public.course_modules m ON m.id = l.module_id WHERE l.id = v_new;
    WHEN 'quiz_id' THEN
      SELECT course_id INTO v_course_id FROM public.quizzes WHERE id = v_new;
    WHEN 'question_id' THEN
      IF TG_NARGS > 1 AND TG_ARGV[1] = 'final_questions' THEN
        SELECT f.course_id INTO v_course_id FROM public.final_questions q
        JOIN public.course_finals f ON f.id = q.final_id WHERE q.id = v_new;
      ELSE
        SELECT q.course_id INTO v_course_id FROM public.questions x
        JOIN public.quizzes q ON q.id = x.quiz_id WHERE x.id = v_new;
      END IF;
    WHEN 'final_id' THEN
      SELECT course_id INTO v_course_id FROM public.course_finals WHERE id = v_new;
    ELSE RAISE EXCEPTION 'unknown_curriculum_parent';
  END CASE;

  IF TG_TABLE_NAME = 'quizzes' AND TG_OP <> 'DELETE' THEN
    IF NEW.lesson_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.lessons AS l JOIN public.course_modules AS m ON m.id = l.module_id
      WHERE l.id = NEW.lesson_id AND m.course_id = v_course_id
    ) THEN
      RAISE EXCEPTION 'quiz_lesson_course_mismatch' USING ERRCODE = '22023';
    END IF;
  END IF;
  SELECT * INTO v_course FROM public.courses WHERE id = v_course_id FOR UPDATE NOWAIT;
  IF v_course.published OR v_course.review_status NOT IN ('draft','changes_requested') THEN
    RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.course_modules;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.course_modules
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('course_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.lessons;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.lessons
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('module_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.lesson_blocks;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.lesson_blocks
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('lesson_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.lesson_assets;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.lesson_assets
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('lesson_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.quizzes;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.quizzes
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('course_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.questions;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('quiz_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.answer_options;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.answer_options
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('question_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.course_finals;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.course_finals
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('course_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.final_questions;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.final_questions
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('final_id');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.final_answer_options;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.final_answer_options
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('question_id', 'final_questions');
DROP TRIGGER IF EXISTS trg_curriculum_edit ON public.mini_projects;
CREATE TRIGGER trg_curriculum_edit BEFORE INSERT OR UPDATE OR DELETE ON public.mini_projects
  FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_edit('course_id');

CREATE OR REPLACE FUNCTION public.capture_course_review_snapshot(p_course_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH
    course_modules AS (SELECT * FROM public.course_modules WHERE course_id = p_course_id),
    lessons AS (SELECT l.* FROM public.lessons l JOIN course_modules m ON m.id = l.module_id),
    quizzes AS (SELECT * FROM public.quizzes WHERE course_id = p_course_id),
    questions AS (SELECT q.* FROM public.questions q JOIN quizzes z ON q.quiz_id = z.id),
    finals AS (SELECT * FROM public.course_finals WHERE course_id = p_course_id),
    final_questions AS (SELECT q.* FROM public.final_questions q JOIN finals f ON q.final_id = f.id)
  SELECT jsonb_build_object(
    'course', to_jsonb(c),
    'modules', coalesce((SELECT jsonb_agg(m ORDER BY m.position, m.id) FROM course_modules m), '[]'),
    'lessons', coalesce((SELECT jsonb_agg(l ORDER BY l.module_id, l.position, l.id) FROM lessons l), '[]'),
    'blocks', coalesce((SELECT jsonb_agg(b ORDER BY b.lesson_id, b.position, b.id)
                        FROM public.lesson_blocks b JOIN lessons l ON b.lesson_id = l.id), '[]'),
    'assets', coalesce((SELECT jsonb_agg(a ORDER BY a.id)
                        FROM public.lesson_assets a JOIN lessons l ON a.lesson_id = l.id), '[]'),
    'quizzes', coalesce((SELECT jsonb_agg(z ORDER BY z.id) FROM quizzes z), '[]'),
    'questions', coalesce((SELECT jsonb_agg(q ORDER BY q.quiz_id, q.position, q.id) FROM questions q), '[]'),
    'options', coalesce((SELECT jsonb_agg(o ORDER BY o.question_id, o.position, o.id)
                         FROM public.answer_options o JOIN questions q ON q.id = o.question_id), '[]'),
    'finals', coalesce((SELECT jsonb_agg(f ORDER BY f.id) FROM finals f), '[]'),
    'finalQuestions', coalesce((SELECT jsonb_agg(q ORDER BY q.final_id, q.position, q.id) FROM final_questions q), '[]'),
    'finalOptions', coalesce((SELECT jsonb_agg(o ORDER BY o.question_id, o.position, o.id)
                              FROM public.final_answer_options o JOIN final_questions q ON q.id = o.question_id), '[]'),
    'projects', coalesce((SELECT jsonb_agg(p ORDER BY p.id)
                          FROM public.mini_projects p WHERE p.course_id = p_course_id), '[]'),
    'capturedAt', now()
  ) FROM public.courses c WHERE c.id = p_course_id;
$$;

CREATE OR REPLACE FUNCTION public.instructor_submit_review(p_course_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_revision integer;
BEGIN
  IF NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id FOR UPDATE;
  IF NOT FOUND OR v_course.published OR v_course.review_status NOT IN ('draft','changes_requested') THEN
    RAISE EXCEPTION 'course_not_editable' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(max(revision), 0) + 1 INTO v_revision
  FROM public.course_revisions WHERE course_id = p_course_id;

  INSERT INTO public.course_revisions (course_id,revision,status,snapshot_json,created_by)
  VALUES (p_course_id,v_revision,'draft',public.capture_course_review_snapshot(p_course_id),auth.uid());

  UPDATE public.courses
  SET review_status = 'submitted', review_revision = v_revision, submitted_at = now(),
      review_note = NULL, reviewed_by = NULL, reviewed_at = NULL, updated_at = now()
  WHERE id = p_course_id;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id,detail)
  VALUES (auth.uid(),'course.submit_review','course',p_course_id,jsonb_build_object('revision',v_revision));
  RETURN true;
END;
$$;

-- Preserve the preexisting shared web publishing validation.
CREATE OR REPLACE FUNCTION public.validate_course_review_publication(p_course_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_modules integer;
  v_issues text[] := '{}';
BEGIN
  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF length(btrim(coalesce(v_course.title, ''))) < 3 THEN v_issues := array_append(v_issues, 'Kurs başlığı en az 3 karakter olmalıdır.'); END IF;
  IF length(btrim(coalesce(v_course.description, ''))) < 20 THEN v_issues := array_append(v_issues, 'Yayın için en az 20 karakterlik bir açıklama gerekir.'); END IF;
  SELECT count(*)::int INTO v_modules FROM public.course_modules WHERE course_id = p_course_id;
  IF v_modules = 0 THEN v_issues := array_append(v_issues, 'En az bir modül eklenmelidir.'); END IF;
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" modülünde ders bulunmuyor.', m.name)
    FROM public.course_modules m WHERE m.course_id = p_course_id
      AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.module_id = m.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersinde içerik bloğu yok.', l.title)
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course_id AND NOT EXISTS (SELECT 1 FROM public.lesson_blocks b WHERE b.lesson_id = l.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersine bağlı "%s" quizinde soru yok.', l.title, z.title)
    FROM public.quizzes z JOIN public.lessons l ON l.id = z.lesson_id JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course_id AND z.lesson_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.questions q WHERE q.quiz_id = z.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersi quiz ile tamamlanıyor ancak bağlı quiz yok.', l.title)
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course_id AND l.completion_rule = 'quiz_pass'
      AND NOT EXISTS (SELECT 1 FROM public.quizzes z WHERE z.lesson_id = l.id)
  );
  IF array_length(v_issues, 1) > 0 THEN
    RAISE EXCEPTION 'PUBLISH_VALIDATION: %', array_to_string(v_issues, ' | ') USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_course(
  p_course_id text, p_decision text, p_note text, p_expected_revision integer
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_status text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_expected_revision IS NULL THEN
    RAISE EXCEPTION 'review_revision_required' USING ERRCODE = '22023';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve','request_changes','reject','publish','archive')
    OR char_length(p_note) > 2000 THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'request_changes' AND nullif(btrim(p_note), '') IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_course.review_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'stale_review_revision' USING ERRCODE = '40001';
  END IF;

  v_status := CASE
    WHEN p_decision = 'approve' AND v_course.review_status = 'submitted' AND p_expected_revision > 0 THEN 'approved'
    WHEN p_decision = 'request_changes' AND v_course.review_status IN ('submitted','approved') THEN 'changes_requested'
    WHEN p_decision = 'reject' AND v_course.review_status IN ('submitted','approved') THEN 'draft'
    WHEN p_decision = 'publish' AND v_course.review_status = 'approved' AND p_expected_revision > 0 THEN 'published'
    WHEN p_decision = 'archive' AND v_course.review_status = 'published' THEN 'archived'
  END;
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'invalid_review_transition' USING ERRCODE = '22023';
  END IF;

  IF v_status = 'published' THEN
    PERFORM public.validate_course_review_publication(p_course_id);
    UPDATE public.course_revisions SET status = 'published'
    WHERE course_id = p_course_id AND revision = p_expected_revision AND status = 'draft';
    IF NOT FOUND THEN RAISE EXCEPTION 'approved_revision_missing' USING ERRCODE = '55000'; END IF;

    INSERT INTO public.publication_receipts (course_id,revision,published_by)
    VALUES (p_course_id,p_expected_revision,auth.uid());

    INSERT INTO public.audit_logs (actor_id,action,target_type,target_id,result,meta_json)
    VALUES (auth.uid(),'studio.course.publish','course',p_course_id,'success',
            jsonb_build_object('revision',p_expected_revision));

    IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE href = '/course/' || p_course_id) THEN
      INSERT INTO public.notifications (audience,type,title,body,href)
      VALUES ('all','course','Yeni bir kurs yayında',v_course.title || ' artık BEÜN Academy kataloğunda.',
              '/course/' || p_course_id);
    END IF;
  END IF;

  UPDATE public.courses
  SET review_status = v_status,
      published = v_status = 'published',
      content_version = content_version + (v_status = 'published')::int,
      published_at = CASE WHEN v_status = 'published' THEN now() ELSE published_at END,
      archived_at = CASE WHEN v_status = 'archived' THEN now() ELSE archived_at END,
      review_note = p_note, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  WHERE id = p_course_id;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id,detail)
  VALUES (auth.uid(),'course.review.' || p_decision,'course',p_course_id,
          jsonb_build_object('note',p_note,'revision',p_expected_revision));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_course(p_course_id text,p_decision text,p_note text DEFAULT NULL)
RETURNS boolean
LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT public.admin_review_course(p_course_id,p_decision,p_note,NULL::integer);
$$;

-- The shared web RPC retains its successful response shape. Publication now requires approval.
CREATE OR REPLACE FUNCTION public.api_publish_course(p_course text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_revision integer;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  SELECT review_revision INTO v_revision FROM public.courses WHERE id = p_course FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'COURSE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  PERFORM public.admin_review_course(p_course,'publish',NULL,v_revision);
  RETURN jsonb_build_object('revision',v_revision,'publishedAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.api_save_quiz_questions(p_quiz text, p_questions jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_question jsonb;
  v_option jsonb;
  v_qid text;
  v_pos int;
  v_opt_pos int;
BEGIN
  IF NOT public.can_edit_quiz(p_quiz, v_actor) THEN
    RAISE EXCEPTION 'QUIZ_EDIT_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.courses c JOIN public.quizzes q ON q.course_id = c.id
  WHERE q.id = p_quiz AND NOT c.published AND c.review_status IN ('draft','changes_requested')
  FOR UPDATE OF c;
  IF NOT FOUND THEN RAISE EXCEPTION 'course_content_frozen' USING ERRCODE = '55000'; END IF;
  IF EXISTS (SELECT 1 FROM public.quiz_attempts WHERE quiz_id = p_quiz) THEN
    RAISE EXCEPTION 'QUIZ_HAS_ATTEMPTS';
  END IF;
  IF jsonb_typeof(p_questions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'QUESTIONS_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_questions) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'QUESTION_COUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.questions WHERE quiz_id = p_quiz;
  v_pos := 0;
  FOR v_question IN SELECT * FROM jsonb_array_elements(p_questions) LOOP
    v_pos := v_pos + 1;
    v_qid := 'q-' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO public.questions (id, quiz_id, type, prompt, payload_json, explanation, points, position)
    VALUES (v_qid, p_quiz, v_question->>'type', v_question->>'prompt',
      coalesce(v_question->'payload', '{}'::jsonb), v_question->>'explanation',
      coalesce((v_question->>'points')::int, 10), coalesce((v_question->>'position')::int, v_pos));
    v_opt_pos := 0;
    FOR v_option IN SELECT * FROM jsonb_array_elements(coalesce(v_question->'options', '[]'::jsonb)) LOOP
      v_opt_pos := v_opt_pos + 1;
      INSERT INTO public.answer_options (id, question_id, label, is_correct, match_key, position)
      VALUES ('o-' || replace(gen_random_uuid()::text, '-', ''), v_qid, v_option->>'label',
        coalesce((v_option->>'isCorrect')::boolean, false), v_option->>'matchKey',
        coalesce((v_option->>'position')::int, v_opt_pos));
    END LOOP;
  END LOOP;
  UPDATE public.quizzes SET question_count = jsonb_array_length(p_questions), quiz_version = quiz_version + 1, updated_at = now() WHERE id = p_quiz;
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, result, meta_json)
  VALUES (v_actor, 'studio.quiz.save', 'quiz', p_quiz, 'success', jsonb_build_object('questions', jsonb_array_length(p_questions)));
  RETURN jsonb_build_object('ok', true);
END; $$;

CREATE OR REPLACE FUNCTION public.api_studio_quiz_detail(p_quiz_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_quiz record;
  v_questions jsonb;
BEGIN
  IF NOT public.is_admin() AND NOT public.can_edit_quiz(p_quiz_id, auth.uid()) THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_quiz FROM public.quizzes WHERE id = p_quiz_id;
  IF v_quiz.id IS NULL THEN
    RAISE EXCEPTION 'QUIZ_NOT_FOUND';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id,
    'type', q.type,
    'prompt', q.prompt,
    'points', q.points,
    'position', q.position,
    'payload', coalesce(q.payload_json, '{}'::jsonb),
    'explanation', coalesce(q.explanation, ''),
    'options', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id,
        'label', o.label,
        'isCorrect', o.is_correct,
        'matchKey', o.match_key,
        'position', o.position
      ) ORDER BY o.position), '[]'::jsonb)
      FROM public.answer_options o
      WHERE o.question_id = q.id
    )
  ) ORDER BY q.position), '[]'::jsonb)
  INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = p_quiz_id;

  RETURN jsonb_build_object(
    'id', v_quiz.id,
    'title', v_quiz.title,
    'description', coalesce(v_quiz.description, ''),
    'courseId', v_quiz.course_id,
    'lessonId', v_quiz.lesson_id,
    'passPercent', v_quiz.pass_percent,
    'timeLimitSeconds', v_quiz.time_limit_seconds,
    'questions', v_questions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_studio_quiz_detail(text), public.api_save_quiz_questions(text,jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_studio_quiz_detail(text), public.api_save_quiz_questions(text,jsonb)
  TO authenticated;
GRANT SELECT ON public.course_assignments TO authenticated;

REVOKE ALL ON FUNCTION public.guard_course_history(), public.guard_curriculum_edit(),
  public.capture_course_review_snapshot(text), public.validate_course_review_publication(text) FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.course_revisions, public.publication_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_review_course(text,text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_course(text,text,text,integer) TO authenticated;

COMMIT;
