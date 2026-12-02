-- 0004_rls_grants_views_and_triggers.sql
-- Beun Academy — Deny-by-Default RLS, Least-Privilege Grants, Views, Triggers & Caller-Checked D1 RPCs

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Security Helper Functions (fixed search_path, schema-qualified)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_admin(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN p_uid IS NULL THEN false
    WHEN coalesce(auth.role(), '') IN ('anon', 'authenticated')
      AND p_uid IS DISTINCT FROM auth.uid() THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = p_uid AND p.role = 'admin'
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_content_manager(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN p_uid IS NULL THEN false
    WHEN coalesce(auth.role(), '') IN ('anon', 'authenticated')
      AND p_uid IS DISTINCT FROM auth.uid() THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = p_uid AND p.role IN ('admin', 'creator', 'moderator')
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_course_published(p_course_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.courses c
    WHERE c.id = p_course_id AND c.published = true
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Triggers: Role Escalation Guard, User Signup Sync & updated_at
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, auth
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
    OR coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.role IS DISTINCT FROM 'user' AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION 'role_escalation_forbidden' USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION 'role_escalation_forbidden' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_role ON public.profiles;
CREATE TRIGGER trg_profiles_guard_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_role();

CREATE OR REPLACE FUNCTION public.handle_new_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_preferences (profile_id)
  VALUES (NEW.id)
  ON CONFLICT (profile_id) DO NOTHING;

  INSERT INTO public.user_levels (profile_id)
  VALUES (NEW.id)
  ON CONFLICT (profile_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_after_insert ON public.profiles;
CREATE TRIGGER trg_profiles_after_insert
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_profile();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_display_name text;
BEGIN
  v_display_name := nullif(btrim(NEW.raw_user_meta_data ->> 'display_name'), '');

  INSERT INTO public.profiles (id, display_name, role)
  VALUES (NEW.id, v_display_name, 'user')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_preferences (profile_id)
  VALUES (NEW.id)
  ON CONFLICT (profile_id) DO NOTHING;

  INSERT INTO public.user_levels (profile_id)
  VALUES (NEW.id)
  ON CONFLICT (profile_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_users_after_insert ON auth.users;
CREATE TRIGGER trg_auth_users_after_insert
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Attach touch_updated_at triggers
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'profiles',
    'user_preferences',
    'categories',
    'courses',
    'learning_paths',
    'course_modules',
    'lessons',
    'lesson_blocks',
    'lesson_assets',
    'quizzes',
    'questions',
    'lesson_progress',
    'course_progress',
    'mission_progress',
    'streak_days',
    'saved_items',
    'learning_notes',
    'learning_events',
    'user_devices',
    'content_downloads',
    'operation_idempotency'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();',
      t,
      t
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Views (Public Safe DTOs)
-- ---------------------------------------------------------------------------

-- Strips is_correct and match_key; excludes fill & image answer targets and unpublished courses
CREATE OR REPLACE VIEW public.answer_options_view
WITH (security_invoker = false) AS
SELECT
  ao.id,
  ao.question_id,
  ao.label,
  ao.position
FROM public.answer_options ao
JOIN public.questions q ON q.id = ao.question_id
JOIN public.quizzes qz ON qz.id = q.quiz_id
JOIN public.courses c ON c.id = qz.course_id
WHERE c.published = true
  AND q.type NOT IN ('fill', 'image');

-- Respects caller RLS on underlying courses/modules/lessons
CREATE OR REPLACE VIEW public.course_stats
WITH (security_invoker = true) AS
SELECT
  c.id AS course_id,
  count(DISTINCT cm.id)::integer AS module_count,
  count(DISTINCT l.id)::integer AS lesson_count,
  coalesce(sum(l.estimated_minutes), 0)::integer AS lesson_minutes
FROM public.courses c
LEFT JOIN public.course_modules cm ON cm.course_id = c.id
LEFT JOIN public.lessons l ON l.module_id = cm.id
GROUP BY c.id;

-- ---------------------------------------------------------------------------
-- 4. Enable RLS on ALL Exposed Tables & Revoke Default Privileges
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  t text;
  all_tables text[] := ARRAY[
    'profiles',
    'user_preferences',
    'categories',
    'courses',
    'learning_paths',
    'learning_path_courses',
    'course_modules',
    'lessons',
    'lesson_blocks',
    'lesson_assets',
    'quizzes',
    'questions',
    'answer_options',
    'quiz_attempts',
    'quiz_answers',
    'quiz_receipts',
    'enrollments',
    'lesson_progress',
    'course_progress',
    'saved_items',
    'learning_notes',
    'learning_events',
    'xp_transactions',
    'user_levels',
    'missions',
    'mission_progress',
    'achievements',
    'user_achievements',
    'streak_days',
    'learning_activity',
    'notifications',
    'search_history',
    'contact_messages',
    'user_devices',
    'content_downloads',
    'operation_idempotency'
  ];
BEGIN
  FOREACH t IN ARRAY all_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated;', t);
  END LOOP;
END $$;

REVOKE ALL ON public.answer_options_view FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.course_stats FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Least-Privilege Grants
-- ---------------------------------------------------------------------------

-- Views
GRANT SELECT ON public.answer_options_view TO anon, authenticated, service_role;
GRANT SELECT ON public.course_stats TO anon, authenticated, service_role;

-- Public-read catalog tables (writes gated to content managers via RLS)
GRANT SELECT ON public.categories, public.courses, public.learning_paths,
  public.learning_path_courses, public.course_modules, public.lessons,
  public.lesson_blocks, public.lesson_assets, public.quizzes, public.questions,
  public.missions, public.achievements
  TO anon, authenticated;

GRANT INSERT, UPDATE, DELETE ON public.categories, public.courses, public.learning_paths,
  public.learning_path_courses, public.course_modules, public.lessons,
  public.lesson_blocks, public.lesson_assets, public.quizzes, public.questions,
  public.missions, public.achievements
  TO authenticated;

-- Private answer_options: strictly revoked from anon; authenticated RLS = content manager ONLY
GRANT SELECT, INSERT, UPDATE, DELETE ON public.answer_options TO authenticated;

-- Identity & personal owner-CRUD tables
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.user_preferences,
  public.saved_items, public.learning_notes, public.learning_events,
  public.search_history, public.user_devices, public.content_downloads
  TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.enrollments TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.notifications TO authenticated;

-- Contact form: anon/authenticated INSERT only; admin SELECT/DELETE
GRANT INSERT ON public.contact_messages TO anon, authenticated;
GRANT SELECT, DELETE ON public.contact_messages TO authenticated;

-- Server-authoritative tables: authenticated SELECT own-row ONLY (no direct INSERT/UPDATE/DELETE)
GRANT SELECT ON public.quiz_attempts, public.quiz_answers, public.quiz_receipts,
  public.lesson_progress, public.course_progress, public.xp_transactions,
  public.user_levels, public.mission_progress, public.user_achievements,
  public.streak_days, public.learning_activity, public.operation_idempotency
  TO authenticated;

-- Service role full access
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- ---------------------------------------------------------------------------
-- 6. RLS Policies (Explicit USING + WITH CHECK)
-- ---------------------------------------------------------------------------

-- profiles
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((id = auth.uid() AND role = 'user') OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS profiles_update_own_or_admin ON public.profiles;
CREATE POLICY profiles_update_own_or_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin(auth.uid()))
  WITH CHECK (id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS profiles_delete_own_or_admin ON public.profiles;
CREATE POLICY profiles_delete_own_or_admin ON public.profiles
  FOR DELETE TO authenticated
  USING (id = auth.uid() OR public.is_admin(auth.uid()));

-- user_preferences
DROP POLICY IF EXISTS user_preferences_own ON public.user_preferences;
CREATE POLICY user_preferences_own ON public.user_preferences
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

-- categories
DROP POLICY IF EXISTS categories_public_read ON public.categories;
CREATE POLICY categories_public_read ON public.categories
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS categories_manager_write ON public.categories;
CREATE POLICY categories_manager_write ON public.categories
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- courses
DROP POLICY IF EXISTS courses_published_read ON public.courses;
CREATE POLICY courses_published_read ON public.courses
  FOR SELECT TO anon, authenticated
  USING (published = true OR public.is_content_manager(auth.uid()));

DROP POLICY IF EXISTS courses_manager_write ON public.courses;
CREATE POLICY courses_manager_write ON public.courses
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- learning_paths
DROP POLICY IF EXISTS learning_paths_published_read ON public.learning_paths;
CREATE POLICY learning_paths_published_read ON public.learning_paths
  FOR SELECT TO anon, authenticated
  USING (published = true OR public.is_content_manager(auth.uid()));

DROP POLICY IF EXISTS learning_paths_manager_write ON public.learning_paths;
CREATE POLICY learning_paths_manager_write ON public.learning_paths
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- learning_path_courses
DROP POLICY IF EXISTS lpc_published_read ON public.learning_path_courses;
CREATE POLICY lpc_published_read ON public.learning_path_courses
  FOR SELECT TO anon, authenticated
  USING (
    public.is_content_manager(auth.uid())
    OR (
      EXISTS (SELECT 1 FROM public.learning_paths lp WHERE lp.id = learning_path_id AND lp.published = true)
      AND public.is_course_published(course_id)
    )
  );

DROP POLICY IF EXISTS lpc_manager_write ON public.learning_path_courses;
CREATE POLICY lpc_manager_write ON public.learning_path_courses
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- course_modules
DROP POLICY IF EXISTS course_modules_published_read ON public.course_modules;
CREATE POLICY course_modules_published_read ON public.course_modules
  FOR SELECT TO anon, authenticated
  USING (public.is_course_published(course_id) OR public.is_content_manager(auth.uid()));

DROP POLICY IF EXISTS course_modules_manager_write ON public.course_modules;
CREATE POLICY course_modules_manager_write ON public.course_modules
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- lessons
DROP POLICY IF EXISTS lessons_published_read ON public.lessons;
CREATE POLICY lessons_published_read ON public.lessons
  FOR SELECT TO anon, authenticated
  USING (
    public.is_content_manager(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.course_modules cm
      WHERE cm.id = lessons.module_id AND public.is_course_published(cm.course_id)
    )
  );

DROP POLICY IF EXISTS lessons_manager_write ON public.lessons;
CREATE POLICY lessons_manager_write ON public.lessons
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- lesson_blocks
DROP POLICY IF EXISTS lesson_blocks_published_read ON public.lesson_blocks;
CREATE POLICY lesson_blocks_published_read ON public.lesson_blocks
  FOR SELECT TO anon, authenticated
  USING (
    public.is_content_manager(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.lessons l
      JOIN public.course_modules cm ON cm.id = l.module_id
      WHERE l.id = lesson_blocks.lesson_id AND public.is_course_published(cm.course_id)
    )
  );

DROP POLICY IF EXISTS lesson_blocks_manager_write ON public.lesson_blocks;
CREATE POLICY lesson_blocks_manager_write ON public.lesson_blocks
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- lesson_assets
DROP POLICY IF EXISTS lesson_assets_published_read ON public.lesson_assets;
CREATE POLICY lesson_assets_published_read ON public.lesson_assets
  FOR SELECT TO anon, authenticated
  USING (
    public.is_content_manager(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.lessons l
      JOIN public.course_modules cm ON cm.id = l.module_id
      WHERE l.id = lesson_assets.lesson_id AND public.is_course_published(cm.course_id)
    )
  );

DROP POLICY IF EXISTS lesson_assets_manager_write ON public.lesson_assets;
CREATE POLICY lesson_assets_manager_write ON public.lesson_assets
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- quizzes
DROP POLICY IF EXISTS quizzes_published_read ON public.quizzes;
CREATE POLICY quizzes_published_read ON public.quizzes
  FOR SELECT TO anon, authenticated
  USING (public.is_course_published(course_id) OR public.is_content_manager(auth.uid()));

DROP POLICY IF EXISTS quizzes_manager_write ON public.quizzes;
CREATE POLICY quizzes_manager_write ON public.quizzes
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- questions
DROP POLICY IF EXISTS questions_published_read ON public.questions;
CREATE POLICY questions_published_read ON public.questions
  FOR SELECT TO anon, authenticated
  USING (
    public.is_content_manager(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.quizzes qz
      WHERE qz.id = questions.quiz_id AND public.is_course_published(qz.course_id)
    )
  );

DROP POLICY IF EXISTS questions_manager_write ON public.questions;
CREATE POLICY questions_manager_write ON public.questions
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- answer_options: strictly manager/admin only
DROP POLICY IF EXISTS answer_options_manager_only ON public.answer_options;
CREATE POLICY answer_options_manager_only ON public.answer_options
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()));

-- enrollments
DROP POLICY IF EXISTS enrollments_select_own ON public.enrollments;
CREATE POLICY enrollments_select_own ON public.enrollments
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS enrollments_insert_own ON public.enrollments;
CREATE POLICY enrollments_insert_own ON public.enrollments
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = auth.uid()
    AND public.is_course_published(course_id)
    AND completed_at IS NULL
  );

DROP POLICY IF EXISTS enrollments_delete_own ON public.enrollments;
CREATE POLICY enrollments_delete_own ON public.enrollments
  FOR DELETE TO authenticated
  USING (profile_id = auth.uid());

-- Server-authoritative SELECT-own tables
DROP POLICY IF EXISTS quiz_attempts_select_own ON public.quiz_attempts;
CREATE POLICY quiz_attempts_select_own ON public.quiz_attempts
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS quiz_answers_select_own ON public.quiz_answers;
CREATE POLICY quiz_answers_select_own ON public.quiz_answers
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.quiz_attempts qa
      WHERE qa.id = quiz_answers.attempt_id
        AND (qa.profile_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS quiz_receipts_select_own ON public.quiz_receipts;
CREATE POLICY quiz_receipts_select_own ON public.quiz_receipts
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS lesson_progress_select_own ON public.lesson_progress;
CREATE POLICY lesson_progress_select_own ON public.lesson_progress
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS course_progress_select_own ON public.course_progress;
CREATE POLICY course_progress_select_own ON public.course_progress
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS xp_transactions_select_own ON public.xp_transactions;
CREATE POLICY xp_transactions_select_own ON public.xp_transactions
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS user_levels_select_own ON public.user_levels;
CREATE POLICY user_levels_select_own ON public.user_levels
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS mission_progress_select_own ON public.mission_progress;
CREATE POLICY mission_progress_select_own ON public.mission_progress
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS user_achievements_select_own ON public.user_achievements;
CREATE POLICY user_achievements_select_own ON public.user_achievements
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS streak_days_select_own ON public.streak_days;
CREATE POLICY streak_days_select_own ON public.streak_days
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS learning_activity_select_own ON public.learning_activity;
CREATE POLICY learning_activity_select_own ON public.learning_activity
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS operation_idempotency_select_own ON public.operation_idempotency;
CREATE POLICY operation_idempotency_select_own ON public.operation_idempotency
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

-- Missions & Achievements catalog
DROP POLICY IF EXISTS missions_active_read ON public.missions;
CREATE POLICY missions_active_read ON public.missions
  FOR SELECT TO anon, authenticated
  USING (active = true OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS missions_admin_write ON public.missions;
CREATE POLICY missions_admin_write ON public.missions
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS achievements_public_read ON public.achievements;
CREATE POLICY achievements_public_read ON public.achievements
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS achievements_admin_write ON public.achievements;
CREATE POLICY achievements_admin_write ON public.achievements
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Personal CRUD tables
DROP POLICY IF EXISTS saved_items_own ON public.saved_items;
CREATE POLICY saved_items_own ON public.saved_items
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS learning_notes_own ON public.learning_notes;
CREATE POLICY learning_notes_own ON public.learning_notes
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS learning_events_own ON public.learning_events;
CREATE POLICY learning_events_own ON public.learning_events
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS search_history_own ON public.search_history;
CREATE POLICY search_history_own ON public.search_history
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS user_devices_own ON public.user_devices;
CREATE POLICY user_devices_own ON public.user_devices
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS content_downloads_own_entitled ON public.content_downloads;
CREATE POLICY content_downloads_own_entitled ON public.content_downloads
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (
    profile_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.profile_id = auth.uid() AND e.course_id = content_downloads.course_id
    )
  );

-- notifications (owner read/update/delete, no client insert)
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS notifications_delete_own ON public.notifications;
CREATE POLICY notifications_delete_own ON public.notifications
  FOR DELETE TO authenticated
  USING (profile_id = auth.uid());

-- contact_messages (anti-spoofing INSERT guard; admin read/delete)
DROP POLICY IF EXISTS contact_messages_insert_guarded ON public.contact_messages;
CREATE POLICY contact_messages_insert_guarded ON public.contact_messages
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    (auth.uid() IS NULL AND profile_id IS NULL)
    OR (auth.uid() IS NOT NULL AND (profile_id IS NULL OR profile_id = auth.uid()))
  );

DROP POLICY IF EXISTS contact_messages_admin_read ON public.contact_messages;
CREATE POLICY contact_messages_admin_read ON public.contact_messages
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS contact_messages_admin_delete ON public.contact_messages;
CREATE POLICY contact_messages_admin_delete ON public.contact_messages
  FOR DELETE TO authenticated
  USING (public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 7. Caller-Checked D1 RPCs (enroll, start lesson, video checkpoint, streaks)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enroll_in_course(p_course_id text)
RETURNS public.enrollments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_published boolean;
  v_total_modules integer;
  v_total_lessons integer;
  v_enrollment public.enrollments;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  SELECT c.published INTO v_published
  FROM public.courses c
  WHERE c.id = p_course_id;

  IF NOT FOUND OR (NOT v_published AND NOT public.is_content_manager(v_uid)) THEN
    RAISE EXCEPTION 'course_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.enrollments (profile_id, course_id)
  VALUES (v_uid, p_course_id)
  ON CONFLICT (profile_id, course_id)
  DO UPDATE SET revision = public.enrollments.revision
  RETURNING * INTO v_enrollment;

  SELECT
    count(DISTINCT cm.id)::integer,
    count(DISTINCT l.id)::integer
  INTO v_total_modules, v_total_lessons
  FROM public.course_modules cm
  LEFT JOIN public.lessons l ON l.module_id = cm.id
  WHERE cm.course_id = p_course_id;

  INSERT INTO public.course_progress (
    profile_id,
    course_id,
    total_modules,
    total_lessons,
    last_activity_at
  )
  VALUES (v_uid, p_course_id, v_total_modules, v_total_lessons, now())
  ON CONFLICT (profile_id, course_id)
  DO UPDATE SET
    total_modules = EXCLUDED.total_modules,
    total_lessons = EXCLUDED.total_lessons,
    last_activity_at = now();

  RETURN v_enrollment;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_lesson_started(p_lesson_id text)
RETURNS public.lesson_progress
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course_id text;
  v_published boolean;
  v_progress public.lesson_progress;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  SELECT cm.course_id, c.published
  INTO v_course_id, v_published
  FROM public.lessons l
  JOIN public.course_modules cm ON cm.id = l.module_id
  JOIN public.courses c ON c.id = cm.course_id
  WHERE l.id = p_lesson_id;

  IF NOT FOUND OR (NOT v_published AND NOT public.is_content_manager(v_uid)) THEN
    RAISE EXCEPTION 'lesson_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_course_id
  ) THEN
    RAISE EXCEPTION 'not_enrolled' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.lesson_progress (
    profile_id,
    lesson_id,
    course_id,
    status,
    started_at
  )
  VALUES (v_uid, p_lesson_id, v_course_id, 'in_progress', now())
  ON CONFLICT (profile_id, lesson_id)
  DO UPDATE SET
    status = CASE
      WHEN public.lesson_progress.status = 'completed' THEN 'completed'
      ELSE 'in_progress'
    END,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    revision = public.lesson_progress.revision + 1
  RETURNING * INTO v_progress;

  RETURN v_progress;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_video_position(
  p_lesson_id text,
  p_position integer,
  p_last jsonb DEFAULT NULL
)
RETURNS public.lesson_progress
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course_id text;
  v_published boolean;
  v_progress public.lesson_progress;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
  END IF;

  IF p_position IS NULL OR p_position < 0 THEN
    RAISE EXCEPTION 'invalid_video_position' USING ERRCODE = '22023';
  END IF;

  SELECT cm.course_id, c.published
  INTO v_course_id, v_published
  FROM public.lessons l
  JOIN public.course_modules cm ON cm.id = l.module_id
  JOIN public.courses c ON c.id = cm.course_id
  WHERE l.id = p_lesson_id;

  IF NOT FOUND OR (NOT v_published AND NOT public.is_content_manager(v_uid)) THEN
    RAISE EXCEPTION 'lesson_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_course_id
  ) THEN
    RAISE EXCEPTION 'not_enrolled' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.lesson_progress (
    profile_id,
    lesson_id,
    course_id,
    status,
    position_seconds,
    started_at,
    last_position_json
  )
  VALUES (v_uid, p_lesson_id, v_course_id, 'in_progress', p_position, now(), p_last)
  ON CONFLICT (profile_id, lesson_id)
  DO UPDATE SET
    status = CASE
      WHEN public.lesson_progress.status = 'completed' THEN 'completed'
      ELSE 'in_progress'
    END,
    position_seconds = EXCLUDED.position_seconds,
    started_at = coalesce(public.lesson_progress.started_at, now()),
    last_position_json = coalesce(EXCLUDED.last_position_json, public.lesson_progress.last_position_json),
    revision = public.lesson_progress.revision + 1
  RETURNING * INTO v_progress;

  RETURN v_progress;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_streak(p_profile uuid DEFAULT auth.uid())
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_tz text := 'Europe/Istanbul';
  v_today date;
  v_streak integer := 0;
  v_cursor date;
  v_met boolean;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    IF v_caller IS NULL THEN
      RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
    END IF;
    IF p_profile IS NULL OR (p_profile IS DISTINCT FROM v_caller AND NOT public.is_admin(v_caller)) THEN
      RAISE EXCEPTION 'forbidden_cross_user_streak' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT coalesce(nullif(up.tz, ''), 'Europe/Istanbul')
  INTO v_tz
  FROM public.user_preferences up
  WHERE up.profile_id = p_profile;

  v_today := (now() AT TIME ZONE coalesce(v_tz, 'Europe/Istanbul'))::date;

  SELECT sd.goal_met INTO v_met
  FROM public.streak_days sd
  WHERE sd.profile_id = p_profile AND sd.day = v_today;

  IF coalesce(v_met, false) THEN
    v_cursor := v_today;
  ELSE
    v_cursor := v_today - 1;
  END IF;

  LOOP
    SELECT sd.goal_met INTO v_met
    FROM public.streak_days sd
    WHERE sd.profile_id = p_profile AND sd.day = v_cursor;

    EXIT WHEN NOT coalesce(v_met, false);
    v_streak := v_streak + 1;
    v_cursor := v_cursor - 1;
  END LOOP;

  RETURN v_streak;
END;
$$;

CREATE OR REPLACE FUNCTION public.longest_streak(p_profile uuid DEFAULT auth.uid())
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_longest integer := 0;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    IF v_caller IS NULL THEN
      RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000';
    END IF;
    IF p_profile IS NULL OR (p_profile IS DISTINCT FROM v_caller AND NOT public.is_admin(v_caller)) THEN
      RAISE EXCEPTION 'forbidden_cross_user_streak' USING ERRCODE = '42501';
    END IF;
  END IF;

  WITH met_days AS (
    SELECT
      sd.day,
      sd.day - (row_number() OVER (ORDER BY sd.day))::integer AS grp
    FROM public.streak_days sd
    WHERE sd.profile_id = p_profile AND sd.goal_met = true
  ),
  grouped AS (
    SELECT count(*)::integer AS len
    FROM met_days
    GROUP BY grp
  )
  SELECT coalesce(max(len), 0) INTO v_longest FROM grouped;

  RETURN v_longest;
END;
$$;

-- Restrict function EXECUTE grants explicitly
REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tr_normalize_text(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.courses_sync_search_vector() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_content_manager(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_course_published(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guard_profile_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enroll_in_course(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_lesson_started(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_video_position(text, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_streak(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.longest_streak(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.tr_normalize_text(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_content_manager(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_course_published(text) TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.enroll_in_course(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_lesson_started(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_video_position(text, integer, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_streak(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.longest_streak(uuid) TO authenticated, service_role;

COMMIT;
