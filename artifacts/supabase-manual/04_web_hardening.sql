-- BEÜN Academy Web — production security hardening & mobile parity delta (2026-12-01)
-- 100% additive and idempotent; safe to run on hosted Supabase and local PGlite rehearsals.
-- Addresses W0-SEC-DEVOPS (#6) and W0-DB-ARCH (#8) P0/P1/P2 findings.

BEGIN;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Guest-safe course enrollment counter + invoker-security catalog view
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.course_enrollment_count(p_course_id text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::int
  FROM public.enrollments e
  JOIN public.courses c ON c.id = e.course_id
  WHERE e.course_id = p_course_id
    AND (c.published OR public.is_admin());
$$;

REVOKE ALL ON FUNCTION public.course_enrollment_count(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.course_enrollment_count(text) TO anon, authenticated;

CREATE OR REPLACE VIEW public.v_course_catalog AS
SELECT c.id, c.slug, c.category_id, cat.slug AS category_slug, cat.name AS category_name,
       cat.accent AS category_accent, c.title, c.subtitle, c.description, c.cover_key,
       c.difficulty, c.language, c.estimated_minutes, c.skills_json, c.outcomes_json,
       c.instructor_name, c.published, c.content_version, c.published_at, c.created_at, c.updated_at,
       (SELECT count(*)::int FROM public.course_modules m WHERE m.course_id = c.id) AS module_count,
       (SELECT count(*)::int FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
         WHERE m.course_id = c.id) AS lesson_count,
       (SELECT coalesce(sum(l.estimated_minutes), 0)::int FROM public.lessons l
         JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = c.id) AS total_minutes,
       c.search_vector,
       public.course_enrollment_count(c.id) AS enrollments_count,
       c.prerequisites_json,
       c.target_audience,
       c.instructor_title
FROM public.courses c
LEFT JOIN public.categories cat ON cat.id = c.category_id;

ALTER VIEW public.v_course_catalog SET (security_invoker = true);
GRANT SELECT ON public.v_course_catalog TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Lock down api_quiz_attempt_json (IDOR fix + revoke direct RPC execute)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_attempt_json(p_attempt uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_questions jsonb;
  v_answers jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt;
  IF v_attempt.id IS NULL OR (v_attempt.profile_id IS DISTINCT FROM v_uid AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'ATTEMPT_NOT_FOUND';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', z.id, 'type', z.type, 'prompt', z.prompt, 'points', z.points, 'position', z.position,
      'payload', z.payload_json,
      'options', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
        FROM public.answer_options o WHERE o.question_id = z.id
      )
    ) ORDER BY z.position), '[]'::jsonb) INTO v_questions
  FROM public.questions z WHERE z.quiz_id = v_attempt.quiz_id;
  SELECT coalesce(jsonb_object_agg(question_id, response_json), '{}'::jsonb) INTO v_answers
  FROM public.quiz_answers WHERE attempt_id = p_attempt;
  RETURN jsonb_build_object(
    'id', v_attempt.id, 'quizId', v_attempt.quiz_id, 'status', v_attempt.status,
    'startedAt', v_attempt.started_at, 'questions', v_questions, 'answers', v_answers
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_quiz_attempt_json(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Enable RLS + least-privilege policies & grants on 7 previously unguarded tables
-- ---------------------------------------------------------------------------

-- 3a. search_history (self-only)
ALTER TABLE public.search_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.search_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.search_history TO authenticated;
DROP POLICY IF EXISTS p_search_history_self ON public.search_history;
CREATE POLICY p_search_history_self ON public.search_history
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

-- 3b. learning_activity (server-authoritative; user SELECT own, admin SELECT all)
ALTER TABLE public.learning_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.learning_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.learning_activity TO authenticated;
DROP POLICY IF EXISTS p_learning_activity_self ON public.learning_activity;
CREATE POLICY p_learning_activity_self ON public.learning_activity
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

-- 3c. media_assets (admin-only CRUD)
ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.media_assets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.media_assets TO authenticated;
DROP POLICY IF EXISTS p_media_assets_admin ON public.media_assets;
CREATE POLICY p_media_assets_admin ON public.media_assets
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 3d. publication_receipts (server-written via api_publish_course; admin SELECT)
ALTER TABLE public.publication_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.publication_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.publication_receipts TO authenticated;
DROP POLICY IF EXISTS p_publication_receipts_admin ON public.publication_receipts;
CREATE POLICY p_publication_receipts_admin ON public.publication_receipts
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 3e. lesson_assets (entitled read + admin CRUD)
ALTER TABLE public.lesson_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lesson_assets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lesson_assets TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.lesson_assets TO authenticated;
DROP POLICY IF EXISTS p_lesson_assets_read ON public.lesson_assets;
CREATE POLICY p_lesson_assets_read ON public.lesson_assets
  FOR SELECT TO anon, authenticated
  USING (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.lessons l
      JOIN public.course_modules m ON m.id = l.module_id
      JOIN public.courses c ON c.id = m.course_id
      WHERE l.id = lesson_id
        AND c.published
        AND (l.preview OR EXISTS (
          SELECT 1 FROM public.enrollments e
          WHERE e.profile_id = auth.uid() AND e.course_id = c.id
        ))
    )
  );
DROP POLICY IF EXISTS p_lesson_assets_admin_write ON public.lesson_assets;
CREATE POLICY p_lesson_assets_admin_write ON public.lesson_assets
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 3f. operation_idempotency (server-written; self/admin SELECT)
ALTER TABLE public.operation_idempotency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.operation_idempotency FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.operation_idempotency TO authenticated;
DROP POLICY IF EXISTS p_operation_idempotency_self ON public.operation_idempotency;
CREATE POLICY p_operation_idempotency_self ON public.operation_idempotency
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

-- 3g. app_meta (admin read-only)
ALTER TABLE public.app_meta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_meta FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.app_meta TO authenticated;
DROP POLICY IF EXISTS p_app_meta_admin ON public.app_meta;
CREATE POLICY p_app_meta_admin ON public.app_meta
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- 4. Restrict server-authoritative learning & quiz tables to SELECT-only
--    (all mutations MUST go through SECURITY DEFINER RPCs)
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON public.enrollments, public.lesson_progress,
  public.course_progress, public.quiz_attempts, public.quiz_answers FROM anon, authenticated;
GRANT SELECT ON public.enrollments, public.lesson_progress,
  public.course_progress, public.quiz_attempts, public.quiz_answers TO authenticated;

DROP POLICY IF EXISTS p_enrollments_self ON public.enrollments;
CREATE POLICY p_enrollments_self ON public.enrollments
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS p_lesson_progress_self ON public.lesson_progress;
CREATE POLICY p_lesson_progress_self ON public.lesson_progress
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS p_course_progress_self ON public.course_progress;
CREATE POLICY p_course_progress_self ON public.course_progress
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS p_attempts_self ON public.quiz_attempts;
CREATE POLICY p_attempts_self ON public.quiz_attempts
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS p_answers_self ON public.quiz_answers;
CREATE POLICY p_answers_self ON public.quiz_answers
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quiz_attempts a
      WHERE a.id = attempt_id AND (a.profile_id = auth.uid() OR public.is_admin())
    )
  );

-- Ensure internal p_profile RPCs stay revoked and safe *_self wrappers exist
REVOKE ALL ON FUNCTION public.recompute_course_progress(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enroll_course(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_lesson(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enroll_course_self(p_course text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  RETURN public.enroll_course(v_uid, p_course);
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_lesson_self(p_lesson text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  RETURN public.complete_lesson(v_uid, p_lesson);
END;
$$;

REVOKE ALL ON FUNCTION public.enroll_course_self(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_lesson_self(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_course_self(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_lesson_self(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Studio admin write grants/policies + admin reads + api_studio_quiz_detail
-- ---------------------------------------------------------------------------
GRANT INSERT, UPDATE, DELETE ON public.categories, public.courses, public.course_modules,
  public.lessons, public.lesson_blocks, public.quizzes, public.questions,
  public.announcements, public.notifications TO authenticated;
GRANT SELECT ON public.course_revisions, public.audit_logs TO authenticated;

DROP POLICY IF EXISTS p_modules_write ON public.course_modules;
CREATE POLICY p_modules_write ON public.course_modules
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_lessons_write ON public.lessons;
CREATE POLICY p_lessons_write ON public.lessons
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_blocks_write ON public.lesson_blocks;
CREATE POLICY p_blocks_write ON public.lesson_blocks
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_quizzes_write ON public.quizzes;
CREATE POLICY p_quizzes_write ON public.quizzes
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_questions_write ON public.questions;
CREATE POLICY p_questions_write ON public.questions
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_announcements_write ON public.announcements;
CREATE POLICY p_announcements_write ON public.announcements
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_notifications_write ON public.notifications;
CREATE POLICY p_notifications_write ON public.notifications
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Private answer keys remain strictly revoked from anon & authenticated;
-- Studio reads quiz editor payload exclusively through this admin-gated RPC.
REVOKE ALL ON public.answer_options FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.api_studio_quiz_detail(p_quiz_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_quiz record;
  v_questions jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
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

REVOKE ALL ON FUNCTION public.api_studio_quiz_detail(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_studio_quiz_detail(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Column-level SELECT restriction on public.questions (hide explanation)
--    (Matches mobile migration 0009; post-submit review returns explanation via RPC)
-- ---------------------------------------------------------------------------
REVOKE SELECT ON public.questions FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, quiz_id, type, prompt, payload_json, points, position, created_at, updated_at)
  ON public.questions TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Rate-limit ledger (immune to INSERT+DELETE churn), triggers, search_path,
--    URL CHECK constraints, avatar storage policy & mobile-compat columns
-- ---------------------------------------------------------------------------

-- 7a. Churn-proof rate-limit ledger in app_private
CREATE TABLE IF NOT EXISTS app_private.write_rate_events (
  id bigserial PRIMARY KEY,
  profile_id uuid NOT NULL,
  bucket text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_write_rate_events_lookup
  ON app_private.write_rate_events (profile_id, bucket, created_at DESC);
REVOKE ALL ON TABLE app_private.write_rate_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE app_private.write_rate_events_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.enforce_write_rate_limit(
  p_profile uuid,
  p_bucket text,
  p_limit integer,
  p_window interval
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_profile IS NULL OR public.is_admin() THEN
    RETURN;
  END IF;

  DELETE FROM app_private.write_rate_events
  WHERE profile_id = p_profile
    AND bucket = p_bucket
    AND created_at <= now() - p_window;

  SELECT count(*)::int INTO v_count
  FROM app_private.write_rate_events
  WHERE profile_id = p_profile
    AND bucket = p_bucket
    AND created_at > now() - p_window;

  IF v_count >= p_limit THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  INSERT INTO app_private.write_rate_events (profile_id, bucket, created_at)
  VALUES (p_profile, p_bucket, now());
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_write_rate_limit(uuid, text, integer, interval)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.api_limit_quiz_attempts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public, pg_temp
AS $$
BEGIN
  PERFORM app_private.enforce_write_rate_limit(NEW.profile_id, 'quiz_attempts', 10, interval '1 minute');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rate_quiz_attempts ON public.quiz_attempts;
CREATE TRIGGER trg_rate_quiz_attempts
  BEFORE INSERT ON public.quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_quiz_attempts();

CREATE OR REPLACE FUNCTION public.api_limit_bookmarks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public, pg_temp
AS $$
BEGIN
  PERFORM app_private.enforce_write_rate_limit(NEW.profile_id, 'bookmarks', 60, interval '1 minute');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rate_bookmarks ON public.course_bookmarks;
CREATE TRIGGER trg_rate_bookmarks
  BEFORE INSERT ON public.course_bookmarks
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_bookmarks();

CREATE OR REPLACE FUNCTION public.api_limit_search_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public, pg_temp
AS $$
BEGIN
  PERFORM app_private.enforce_write_rate_limit(NEW.profile_id, 'search_history', 60, interval '1 minute');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rate_search_history ON public.search_history;
CREATE TRIGGER trg_rate_search_history
  BEFORE INSERT ON public.search_history
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_search_history();

CREATE OR REPLACE FUNCTION public.api_limit_learning_notes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_private, public, pg_temp
AS $$
BEGIN
  PERFORM app_private.enforce_write_rate_limit(NEW.profile_id, 'learning_notes', 30, interval '1 minute');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rate_learning_notes ON public.learning_notes;
CREATE TRIGGER trg_rate_learning_notes
  BEFORE INSERT OR UPDATE ON public.learning_notes
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_learning_notes();

-- 7b. Pin search_path = public, pg_temp on all public helper/definer functions
--     and revoke direct execute on trigger-only functions
DO $$
DECLARE
  fn text;
  all_fns text[] := ARRAY[
    'public.touch_updated_at()',
    'public.tr_normalize_text(text)',
    'public.tr_sort_key(text)',
    'public.courses_sync_search_vector()',
    'public.is_admin()',
    'public.prevent_profile_role_escalation()',
    'public.recompute_course_progress(uuid, text)',
    'public.enroll_course(uuid, text)',
    'public.complete_lesson(uuid, text)',
    'public.enroll_course_self(text)',
    'public.complete_lesson_self(text)',
    'public.handle_new_user()',
    'public.api_empty_answer(jsonb)',
    'public.api_score_question(text, integer, jsonb, jsonb)',
    'public.api_quiz_intro(text)',
    'public.api_quiz_attempt_json(uuid)',
    'public.api_quiz_start(text, text)',
    'public.api_quiz_save(uuid, text, jsonb)',
    'public.api_quiz_submit(uuid, jsonb)',
    'public.api_quiz_result(uuid)',
    'public.api_quiz_state(uuid)',
    'public.api_publish_course(text)',
    'public.api_restore_course(text, integer)',
    'public.api_save_quiz_questions(text, jsonb)',
    'public.api_studio_summary()',
    'public.api_studio_students()',
    'public.api_studio_analytics()',
    'public.api_studio_quiz_detail(text)',
    'public.course_enrollment_count(text)'
  ];
  trigger_fns text[] := ARRAY[
    'public.touch_updated_at()',
    'public.courses_sync_search_vector()',
    'public.prevent_profile_role_escalation()',
    'public.api_limit_quiz_attempts()',
    'public.api_limit_bookmarks()',
    'public.api_limit_search_history()',
    'public.api_limit_learning_notes()'
  ];
BEGIN
  FOREACH fn IN ARRAY all_fns LOOP
    IF to_regprocedure(fn) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp;', fn);
    END IF;
  END LOOP;
  FOREACH fn IN ARRAY trigger_fns LOOP
    IF to_regprocedure(fn) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated;', fn);
    END IF;
  END LOOP;
END $$;

-- 7c. Attach touch_updated_at triggers to all mutable tables with updated_at
DO $$
DECLARE
  t text;
  mutable_tables text[] := ARRAY[
    'app_meta',
    'profiles',
    'user_settings',
    'categories',
    'courses',
    'course_modules',
    'lessons',
    'lesson_blocks',
    'lesson_progress',
    'course_progress',
    'quizzes',
    'questions',
    'learning_notes'
  ];
BEGIN
  FOREACH t IN ARRAY mutable_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();',
      t, t
    );
  END LOOP;
END $$;

-- 7d. URL / href safety CHECK constraints (reject javascript:, //, /\)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass AND conname = 'chk_profiles_avatar_url'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_avatar_url CHECK (
        avatar_url IS NULL OR (
          char_length(avatar_url) <= 500 AND (
            avatar_url ~ '^https?://[^[:space:]]+$'
            OR (avatar_url LIKE '/%' AND avatar_url NOT LIKE '//%' AND avatar_url NOT LIKE '/\\%')
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass AND conname = 'chk_notifications_href'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT chk_notifications_href CHECK (
        href IS NULL OR (
          char_length(href) <= 300 AND (
            (href LIKE '/%' AND href NOT LIKE '//%' AND href NOT LIKE '/\\%')
            OR href ~ '^https?://[^[:space:]]+$'
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.announcements'::regclass AND conname = 'chk_announcements_href'
  ) THEN
    ALTER TABLE public.announcements
      ADD CONSTRAINT chk_announcements_href CHECK (
        href IS NULL OR (
          char_length(href) <= 300 AND (
            (href LIKE '/%' AND href NOT LIKE '//%' AND href NOT LIKE '/\\%')
            OR href ~ '^https?://[^[:space:]]+$'
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.search_history'::regclass AND conname = 'chk_search_history_query_len'
  ) THEN
    ALTER TABLE public.search_history
      ADD CONSTRAINT chk_search_history_query_len CHECK (
        char_length(btrim(query)) BETWEEN 1 AND 200
      );
  END IF;
END $$;

-- 7e. Learner own-folder CRUD policies on storage bucket 'avatars' (<auth.uid()>/<file>)
--     Guarded so local PGlite without Supabase storage schema remains clean.
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS beun_avatars_owner_insert ON storage.objects';
    EXECUTE 'CREATE POLICY beun_avatars_owner_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = ''avatars'' AND (storage.foldername(name))[1] = auth.uid()::text)';

    EXECUTE 'DROP POLICY IF EXISTS beun_avatars_owner_update ON storage.objects';
    EXECUTE 'CREATE POLICY beun_avatars_owner_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id = ''avatars'' AND (storage.foldername(name))[1] = auth.uid()::text)
      WITH CHECK (bucket_id = ''avatars'' AND (storage.foldername(name))[1] = auth.uid()::text)';

    EXECUTE 'DROP POLICY IF EXISTS beun_avatars_owner_delete ON storage.objects';
    EXECUTE 'CREATE POLICY beun_avatars_owner_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id = ''avatars'' AND (storage.foldername(name))[1] = auth.uid()::text)';
  END IF;
END $$;

-- 7f. Additive mobile-compatibility columns (zero breaking changes for web)
ALTER TABLE public.enrollments
  ADD COLUMN IF NOT EXISTS operation_id text;

ALTER TABLE public.lesson_progress
  ADD COLUMN IF NOT EXISTS position_seconds integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.lesson_progress'::regclass AND conname = 'chk_lesson_progress_position_seconds'
  ) THEN
    ALTER TABLE public.lesson_progress
      ADD CONSTRAINT chk_lesson_progress_position_seconds CHECK (position_seconds >= 0);
  END IF;
END $$;

ALTER TABLE public.learning_notes
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS request_hash text;

-- ---------------------------------------------------------------------------
-- 8. Brand accent normalization (#0093A4 legacy teal -> #0032A0 BEÜN navy)
-- ---------------------------------------------------------------------------
UPDATE public.categories
SET accent = '#0032A0'
WHERE accent = '#0093A4';

COMMIT;
