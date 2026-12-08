-- 0035_role_architecture_instructor_workspaces.sql
-- Additive, idempotent hardening for the three product roles:
--   user | instructor | admin
-- Legacy hosted roles ('creator', 'moderator') stay valid in the constraint and
-- are mapped to "instructor" in the client, so no destructive data rewrite runs.
--
-- NOT applied automatically. Hosted migrations require explicit user approval.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Identity: split names, account status, instructor role value
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text,
  ADD COLUMN IF NOT EXISTS instructor_title text,
  ADD COLUMN IF NOT EXISTS expertise text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_account_status_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_account_status_check
      CHECK (account_status IN ('active', 'invited', 'suspended', 'disabled'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_first_name_length'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_first_name_length CHECK (first_name IS NULL OR char_length(first_name) BETWEEN 1 AND 60),
      ADD CONSTRAINT profiles_last_name_length CHECK (last_name IS NULL OR char_length(last_name) BETWEEN 1 AND 60);
  END IF;
END $$;

-- Widen the role domain without removing legacy values.
DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def
  FROM pg_constraint c
  WHERE c.conrelid = 'public.profiles'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%role%'
  LIMIT 1;
  IF v_def IS NULL OR v_def NOT LIKE '%instructor%' THEN
    ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_role_check
      CHECK (role IN ('user', 'instructor', 'creator', 'moderator', 'admin'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_role_status
  ON public.profiles (role, account_status);

-- ---------------------------------------------------------------------------
-- 2. Profile bootstrap copies first/last name from auth metadata
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_first text;
  v_last text;
  v_display text;
BEGIN
  v_first := nullif(btrim(NEW.raw_user_meta_data ->> 'first_name'), '');
  v_last := nullif(btrim(NEW.raw_user_meta_data ->> 'last_name'), '');
  v_display := nullif(btrim(NEW.raw_user_meta_data ->> 'display_name'), '');
  IF v_display IS NULL THEN
    v_display := nullif(btrim(concat_ws(' ', v_first, v_last)), '');
  END IF;

  INSERT INTO public.profiles (id, display_name, first_name, last_name, role)
  VALUES (NEW.id, v_display, v_first, v_last, 'user')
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

-- ---------------------------------------------------------------------------
-- 3. Role helpers honor account status; instructors join the content family
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_admin_uuid(p_uid uuid)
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
      WHERE p.id = p_uid AND p.role = 'admin' AND p.account_status = 'active'
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin' AND p.account_status = 'active'
  );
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
      WHERE p.id = p_uid
        AND p.role IN ('admin', 'instructor', 'creator', 'moderator')
        AND p.account_status = 'active'
    )
  END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Course ownership and review workflow
-- ---------------------------------------------------------------------------

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE public.courses
  ALTER COLUMN review_status SET DEFAULT 'draft';

-- Existing rows adopted the old default during ADD COLUMN; published rows keep their state.
UPDATE public.courses
SET review_status = 'published'
WHERE published = true AND review_status = 'draft' AND published_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'courses_review_status_check'
      AND conrelid = 'public.courses'::regclass
  ) THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_review_status_check
      CHECK (review_status IN ('draft', 'submitted', 'changes_requested', 'approved', 'published', 'archived'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_courses_owner_id ON public.courses (owner_id);
CREATE INDEX IF NOT EXISTS idx_courses_review_status ON public.courses (review_status);

CREATE TABLE IF NOT EXISTS public.course_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  instructor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, instructor_id)
);
CREATE INDEX IF NOT EXISTS idx_course_assignments_instructor
  ON public.course_assignments (instructor_id);

ALTER TABLE public.course_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS course_assignments_admin_all ON public.course_assignments;
CREATE POLICY course_assignments_admin_all ON public.course_assignments
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS course_assignments_instructor_read ON public.course_assignments;
CREATE POLICY course_assignments_instructor_read ON public.course_assignments
  FOR SELECT TO authenticated
  USING (instructor_id = auth.uid());

CREATE OR REPLACE FUNCTION public.is_course_instructor(p_course_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN p_uid IS NULL OR p_course_id IS NULL THEN false
    WHEN coalesce(auth.role(), '') IN ('anon', 'authenticated')
      AND p_uid IS DISTINCT FROM auth.uid() THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = p_course_id AND (c.owner_id = p_uid OR EXISTS (
        SELECT 1 FROM public.course_assignments a
        WHERE a.course_id = c.id AND a.instructor_id = p_uid
      ))
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_course_owner(p_course_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT CASE
    WHEN p_uid IS NULL OR p_course_id IS NULL THEN false
    WHEN coalesce(auth.role(), '') IN ('anon', 'authenticated')
      AND p_uid IS DISTINCT FROM auth.uid() THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = p_course_id AND c.owner_id = p_uid
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_edit_course(p_course_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_admin_uuid(p_uid) OR (
    public.is_content_manager(p_uid) AND public.is_course_instructor(p_course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_module(p_module_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.course_modules m
    WHERE m.id = p_module_id
      AND public.can_edit_course(m.course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_lesson(p_lesson_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.lessons l
    JOIN public.course_modules m ON m.id = l.module_id
    WHERE l.id = p_lesson_id
      AND public.can_edit_course(m.course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_quiz(p_quiz_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.quizzes q
    WHERE q.id = p_quiz_id AND public.can_edit_course(q.course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_question(p_question_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.questions qn
    JOIN public.quizzes q ON q.id = qn.quiz_id
    WHERE qn.id = p_question_id AND public.can_edit_course(q.course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_final(p_final_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.course_finals f
    WHERE f.id = p_final_id AND public.can_edit_course(f.course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_final_question(p_question_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.final_questions fq
    JOIN public.course_finals f ON f.id = fq.final_id
    WHERE fq.id = p_question_id AND public.can_edit_course(f.course_id, p_uid)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_project(p_project_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.mini_projects mp
    WHERE mp.id = p_project_id AND public.can_edit_course(mp.course_id, p_uid)
  );
$$;

-- Publishing is an admin decision; instructors may only submit for review.
CREATE OR REPLACE FUNCTION public.guard_course_publish()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.published = true AND NOT public.is_admin_uuid(auth.uid()) THEN
      RAISE EXCEPTION 'publish_requires_admin' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.published IS DISTINCT FROM OLD.published AND NOT public.is_admin_uuid(auth.uid()) THEN
    RAISE EXCEPTION 'publish_requires_admin' USING ERRCODE = '42501';
  END IF;
  IF NEW.review_status = 'published' AND NOT public.is_admin_uuid(auth.uid()) THEN
    RAISE EXCEPTION 'publish_requires_admin' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_courses_guard_publish ON public.courses;
CREATE TRIGGER trg_courses_guard_publish
  BEFORE INSERT OR UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.guard_course_publish();

-- ---------------------------------------------------------------------------
-- 5. Ownership-scoped RLS
-- ---------------------------------------------------------------------------

-- Courses: everyone reads published; owners read their drafts; admins all.
DROP POLICY IF EXISTS courses_published_read ON public.courses;
DROP POLICY IF EXISTS courses_owner_read ON public.courses;
DROP POLICY IF EXISTS courses_read_scope ON public.courses;
DROP POLICY IF EXISTS courses_manager_write ON public.courses;
DROP POLICY IF EXISTS courses_admin_write ON public.courses;
DROP POLICY IF EXISTS courses_owner_write ON public.courses;

DROP POLICY IF EXISTS courses_read_scope ON public.courses;
CREATE POLICY courses_read_scope ON public.courses
  FOR SELECT TO anon, authenticated
  USING (published = true OR public.can_edit_course(id, auth.uid()));

DROP POLICY IF EXISTS courses_admin_write ON public.courses;
CREATE POLICY courses_admin_write ON public.courses
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));

DROP POLICY IF EXISTS courses_owner_write ON public.courses;
CREATE POLICY courses_owner_write ON public.courses
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() AND public.is_content_manager(auth.uid()))
  WITH CHECK (owner_id = auth.uid() AND public.is_content_manager(auth.uid()));

-- Platform taxonomy stays admin-only.
DROP POLICY IF EXISTS categories_manager_write ON public.categories;
DROP POLICY IF EXISTS categories_admin_write ON public.categories;
CREATE POLICY categories_admin_write ON public.categories
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));

DROP POLICY IF EXISTS learning_paths_manager_write ON public.learning_paths;
DROP POLICY IF EXISTS learning_paths_admin_write ON public.learning_paths;
CREATE POLICY learning_paths_admin_write ON public.learning_paths
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));

DROP POLICY IF EXISTS learning_path_courses_manager_write ON public.learning_path_courses;
DROP POLICY IF EXISTS learning_path_courses_admin_write ON public.learning_path_courses;
CREATE POLICY learning_path_courses_admin_write ON public.learning_path_courses
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));

-- Curriculum ownership follows the parent course.
DROP POLICY IF EXISTS course_modules_manager_write ON public.course_modules;
DROP POLICY IF EXISTS course_modules_admin_write ON public.course_modules;
DROP POLICY IF EXISTS course_modules_owner_write ON public.course_modules;
CREATE POLICY course_modules_admin_write ON public.course_modules
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS course_modules_owner_write ON public.course_modules;
CREATE POLICY course_modules_owner_write ON public.course_modules
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()));

DROP POLICY IF EXISTS lessons_manager_write ON public.lessons;
DROP POLICY IF EXISTS lessons_admin_write ON public.lessons;
DROP POLICY IF EXISTS lessons_owner_write ON public.lessons;
CREATE POLICY lessons_admin_write ON public.lessons
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS lessons_owner_write ON public.lessons;
CREATE POLICY lessons_owner_write ON public.lessons
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_module(module_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_module(module_id, auth.uid()));

DROP POLICY IF EXISTS lesson_blocks_manager_write ON public.lesson_blocks;
DROP POLICY IF EXISTS lesson_blocks_admin_write ON public.lesson_blocks;
DROP POLICY IF EXISTS lesson_blocks_owner_write ON public.lesson_blocks;
CREATE POLICY lesson_blocks_admin_write ON public.lesson_blocks
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS lesson_blocks_owner_write ON public.lesson_blocks;
CREATE POLICY lesson_blocks_owner_write ON public.lesson_blocks
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_lesson(lesson_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_lesson(lesson_id, auth.uid()));

DROP POLICY IF EXISTS lesson_assets_manager_write ON public.lesson_assets;
DROP POLICY IF EXISTS lesson_assets_admin_write ON public.lesson_assets;
DROP POLICY IF EXISTS lesson_assets_owner_write ON public.lesson_assets;
CREATE POLICY lesson_assets_admin_write ON public.lesson_assets
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS lesson_assets_owner_write ON public.lesson_assets;
CREATE POLICY lesson_assets_owner_write ON public.lesson_assets
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_lesson(lesson_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_lesson(lesson_id, auth.uid()));

-- Assessment and project ownership follows the parent course.
DROP POLICY IF EXISTS quizzes_manager_write ON public.quizzes;
DROP POLICY IF EXISTS quizzes_admin_write ON public.quizzes;
DROP POLICY IF EXISTS quizzes_owner_write ON public.quizzes;
DROP POLICY IF EXISTS quizzes_owner_read ON public.quizzes;
CREATE POLICY quizzes_admin_write ON public.quizzes
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS quizzes_owner_write ON public.quizzes;
CREATE POLICY quizzes_owner_write ON public.quizzes
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()));
DROP POLICY IF EXISTS quizzes_owner_read ON public.quizzes;
CREATE POLICY quizzes_owner_read ON public.quizzes
  FOR SELECT TO authenticated
  USING (public.can_edit_course(course_id, auth.uid()));

DROP POLICY IF EXISTS questions_manager_write ON public.questions;
DROP POLICY IF EXISTS questions_admin_write ON public.questions;
DROP POLICY IF EXISTS questions_owner_write ON public.questions;
DROP POLICY IF EXISTS questions_owner_read ON public.questions;
CREATE POLICY questions_admin_write ON public.questions
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS questions_owner_write ON public.questions;
CREATE POLICY questions_owner_write ON public.questions
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_quiz(quiz_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_quiz(quiz_id, auth.uid()));
DROP POLICY IF EXISTS questions_owner_read ON public.questions;
CREATE POLICY questions_owner_read ON public.questions
  FOR SELECT TO authenticated
  USING (public.can_edit_quiz(quiz_id, auth.uid()));

DROP POLICY IF EXISTS answer_options_manager_only ON public.answer_options;
DROP POLICY IF EXISTS answer_options_admin_write ON public.answer_options;
DROP POLICY IF EXISTS answer_options_owner_write ON public.answer_options;
CREATE POLICY answer_options_admin_write ON public.answer_options
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS answer_options_owner_write ON public.answer_options;
CREATE POLICY answer_options_owner_write ON public.answer_options
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_question(question_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_question(question_id, auth.uid()));

DROP POLICY IF EXISTS p_finals_owner_read ON public.course_finals;
DROP POLICY IF EXISTS p_finals_owner_write ON public.course_finals;
CREATE POLICY p_finals_owner_read ON public.course_finals
  FOR SELECT TO authenticated
  USING (public.can_edit_course(course_id, auth.uid()));
CREATE POLICY p_finals_owner_write ON public.course_finals
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()));

DROP POLICY IF EXISTS p_final_questions_owner_read ON public.final_questions;
DROP POLICY IF EXISTS p_final_questions_owner_write ON public.final_questions;
CREATE POLICY p_final_questions_owner_read ON public.final_questions
  FOR SELECT TO authenticated
  USING (public.can_edit_final(final_id, auth.uid()));
CREATE POLICY p_final_questions_owner_write ON public.final_questions
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_final(final_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_final(final_id, auth.uid()));

DROP POLICY IF EXISTS p_final_answer_options_owner_write ON public.final_answer_options;
CREATE POLICY p_final_answer_options_owner_write ON public.final_answer_options
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_final_question(question_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_final_question(question_id, auth.uid()));

DROP POLICY IF EXISTS p_projects_write ON public.mini_projects;
DROP POLICY IF EXISTS p_projects_admin_write ON public.mini_projects;
DROP POLICY IF EXISTS p_projects_owner_write ON public.mini_projects;
DROP POLICY IF EXISTS p_projects_owner_read ON public.mini_projects;
CREATE POLICY p_projects_admin_write ON public.mini_projects
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));
DROP POLICY IF EXISTS p_projects_owner_write ON public.mini_projects;
CREATE POLICY p_projects_owner_write ON public.mini_projects
  FOR ALL TO authenticated
  USING (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()))
  WITH CHECK (public.is_content_manager(auth.uid()) AND public.can_edit_course(course_id, auth.uid()));
DROP POLICY IF EXISTS p_projects_owner_read ON public.mini_projects;
CREATE POLICY p_projects_owner_read ON public.mini_projects
  FOR SELECT TO authenticated
  USING (public.can_edit_course(course_id, auth.uid()));

-- Private course media bucket. Path convention: courses/<courseId>/<lessonId>/<file>.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'course-media',
  'course-media',
  false,
  52428800,
  ARRAY['video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp','application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS course_media_read ON storage.objects;
DROP POLICY IF EXISTS course_media_write ON storage.objects;
DROP POLICY IF EXISTS course_media_update ON storage.objects;
DROP POLICY IF EXISTS course_media_delete ON storage.objects;
CREATE POLICY course_media_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'course-media' AND (
      public.is_admin_uuid(auth.uid())
      OR public.is_course_instructor(split_part(name, '/', 2), auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = split_part(name, '/', 2) AND c.published AND public.is_enrolled(c.id)
      )
    )
  );
CREATE POLICY course_media_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'course-media'
    AND public.can_edit_course(split_part(name, '/', 2), auth.uid())
  );
CREATE POLICY course_media_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'course-media'
    AND public.can_edit_course(split_part(name, '/', 2), auth.uid())
  )
  WITH CHECK (
    bucket_id = 'course-media'
    AND public.can_edit_course(split_part(name, '/', 2), auth.uid())
  );
CREATE POLICY course_media_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'course-media'
    AND public.can_edit_course(split_part(name, '/', 2), auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 6. Audit trail, instructor invitations and admin role management RPCs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON public.audit_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON public.audit_events (entity_type, entity_id);

ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_events_admin_read ON public.audit_events;
CREATE POLICY audit_events_admin_read ON public.audit_events
  FOR SELECT TO authenticated
  USING (public.is_admin_uuid(auth.uid()));

CREATE TABLE IF NOT EXISTS public.instructor_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  title text,
  expertise text,
  bio text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  accepted_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_instructor_invitations_pending_email
  ON public.instructor_invitations (lower(email))
  WHERE status = 'pending';

ALTER TABLE public.instructor_invitations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS instructor_invitations_admin_all ON public.instructor_invitations;
CREATE POLICY instructor_invitations_admin_all ON public.instructor_invitations
  FOR ALL TO authenticated
  USING (public.is_admin_uuid(auth.uid()))
  WITH CHECK (public.is_admin_uuid(auth.uid()));

CREATE OR REPLACE FUNCTION public.admin_promote_instructor(p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_email IS NULL OR btrim(p_email) = '' THEN
    RAISE EXCEPTION 'email_required' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE lower(u.email) = lower(btrim(p_email))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_profile.role = 'admin' THEN
    RETURN 'already_admin';
  END IF;
  IF v_profile.account_status <> 'active' THEN
    RETURN 'inactive';
  END IF;

  UPDATE public.profiles
  SET role = 'instructor', updated_at = now()
  WHERE id = v_profile.id;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'role.promote_instructor', 'profile', v_profile.id::text,
          jsonb_build_object('previous_role', v_profile.role));

  RETURN 'promoted';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revoke_instructor(p_profile_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_previous text;
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_profile_id = v_actor THEN
    RAISE EXCEPTION 'self_role_change_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_previous FROM public.profiles WHERE id = p_profile_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_previous = 'admin' THEN
    RETURN 'admin_untouched';
  END IF;

  UPDATE public.profiles SET role = 'user', updated_at = now() WHERE id = p_profile_id;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'role.revoke_instructor', 'profile', p_profile_id::text,
          jsonb_build_object('previous_role', v_previous));

  RETURN 'revoked';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_account_status(p_profile_id uuid, p_status text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_profile_id = v_actor THEN
    RAISE EXCEPTION 'self_status_change_forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('active', 'suspended', 'disabled') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles SET account_status = p_status, updated_at = now() WHERE id = p_profile_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'account.status_change', 'profile', p_profile_id::text,
          jsonb_build_object('status', p_status));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_course_owner(p_course_id text, p_owner_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_owner_role text;
  v_owner_status text;
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  SELECT role, account_status INTO v_owner_role, v_owner_status
  FROM public.profiles WHERE id = p_owner_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'owner_not_found' USING ERRCODE = '22023';
  END IF;
  IF v_owner_role NOT IN ('instructor', 'creator', 'moderator', 'admin') OR v_owner_status <> 'active' THEN
    RAISE EXCEPTION 'owner_not_eligible' USING ERRCODE = '22023';
  END IF;

  UPDATE public.courses SET owner_id = p_owner_id, updated_at = now() WHERE id = p_course_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'course.assign_owner', 'course', p_course_id,
          jsonb_build_object('owner_id', p_owner_id));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.instructor_submit_review(p_course_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.courses
  SET review_status = 'submitted', submitted_at = now(),
      review_note = NULL, updated_at = now()
  WHERE id = p_course_id AND published = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'course_not_editable' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (auth.uid(), 'course.submit_review', 'course', p_course_id, '{}'::jsonb);

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_course(
  p_course_id text,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approve', 'request_changes', 'reject', 'publish', 'archive') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;

  UPDATE public.courses
  SET review_status = CASE p_decision
        WHEN 'approve' THEN 'approved'
        WHEN 'request_changes' THEN 'changes_requested'
        WHEN 'reject' THEN 'draft'
        WHEN 'publish' THEN 'published'
        WHEN 'archive' THEN 'archived'
      END,
      published = CASE
        WHEN p_decision = 'publish' THEN true
        WHEN p_decision = 'archive' THEN false
        ELSE published
      END,
      published_at = CASE WHEN p_decision = 'publish' THEN now() ELSE published_at END,
      archived_at = CASE WHEN p_decision = 'archive' THEN now() ELSE archived_at END,
      review_note = p_note,
      reviewed_by = v_actor,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = p_course_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'course.review.' || p_decision, 'course', p_course_id,
          jsonb_build_object('note', p_note));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_instructors()
RETURNS TABLE (
  id uuid,
  email text,
  display_name text,
  first_name text,
  last_name text,
  instructor_title text,
  expertise text,
  bio text,
  role text,
  account_status text,
  course_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT p.id,
         u.email::text,
         p.display_name,
         p.first_name,
         p.last_name,
         p.instructor_title,
         p.expertise,
         p.bio,
         p.role,
         p.account_status,
         (SELECT count(*) FROM public.courses c WHERE c.owner_id = p.id)
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE public.is_admin_uuid(auth.uid())
    AND p.role IN ('instructor', 'creator', 'moderator', 'admin')
  ORDER BY p.updated_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_instructor_profile(
  p_profile_id uuid,
  p_title text DEFAULT NULL,
  p_expertise text DEFAULT NULL,
  p_bio text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin_uuid(auth.uid()) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
  SET instructor_title = nullif(btrim(p_title), ''),
      expertise = nullif(btrim(p_expertise), ''),
      bio = nullif(btrim(p_bio), ''),
      updated_at = now()
  WHERE id = p_profile_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (auth.uid(), 'instructor.profile_update', 'profile', p_profile_id::text, '{}'::jsonb);

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_course_instructor(p_course_id text, p_profile_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin_uuid(auth.uid()) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.course_assignments (course_id, instructor_id, assigned_by)
  SELECT p_course_id, p_profile_id, auth.uid()
  WHERE EXISTS (SELECT 1 FROM public.courses WHERE id = p_course_id)
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = p_profile_id AND role IN ('instructor', 'creator', 'moderator', 'admin')
    )
  ON CONFLICT (course_id, instructor_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (auth.uid(), 'course.assign_instructor', 'course', p_course_id,
          jsonb_build_object('instructor_id', p_profile_id));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_course_instructor(p_course_id text, p_profile_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_admin_uuid(auth.uid()) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.course_assignments
  WHERE course_id = p_course_id AND instructor_id = p_profile_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (auth.uid(), 'course.remove_instructor', 'course', p_course_id,
          jsonb_build_object('instructor_id', p_profile_id));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_search text DEFAULT NULL,
  p_role text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  email text,
  display_name text,
  first_name text,
  last_name text,
  role text,
  account_status text,
  created_at timestamptz,
  enrollment_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT p.id,
         u.email::text,
         p.display_name,
         p.first_name,
         p.last_name,
         p.role,
         p.account_status,
         p.created_at,
         (SELECT count(*) FROM public.enrollments e WHERE e.profile_id = p.id)
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE public.is_admin_uuid(auth.uid())
    AND (p_search IS NULL OR btrim(p_search) = ''
      OR coalesce(p.display_name, '') ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(u.email, '') ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(p.first_name, '') ILIKE '%' || btrim(p_search) || '%'
      OR coalesce(p.last_name, '') ILIKE '%' || btrim(p_search) || '%')
    AND (p_role IS NULL OR p_role = '' OR p.role = p_role)
    AND (p_status IS NULL OR p_status = '' OR p.account_status = p_status)
  ORDER BY p.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
  OFFSET greatest(0, coalesce(p_offset, 0));
$$;

CREATE OR REPLACE FUNCTION public.admin_user_detail(p_profile_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT jsonb_build_object(
    'profile', to_jsonb(p),
    'email', u.email,
    'last_sign_in_at', u.last_sign_in_at,
    'enrollments', (SELECT count(*) FROM public.enrollments e WHERE e.profile_id = p.id),
    'completed_lessons', (SELECT count(*) FROM public.lesson_progress lp WHERE lp.profile_id = p.id AND lp.completed_at IS NOT NULL),
    'quiz_attempts', (SELECT count(*) FROM public.quiz_attempts qa WHERE qa.profile_id = p.id),
    'final_attempts', (SELECT count(*) FROM public.final_attempts fa WHERE fa.profile_id = p.id),
    'owned_courses', (SELECT count(*) FROM public.courses c WHERE c.owner_id = p.id),
    'assigned_courses', (SELECT count(*) FROM public.course_assignments ca WHERE ca.instructor_id = p.id)
  )
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.id = p_profile_id AND public.is_admin_uuid(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.instructor_course_stats(p_course_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_enrollments bigint;
  v_completed bigint;
  v_avg_progress numeric;
  v_quiz_attempts bigint;
  v_lessons bigint;
BEGIN
  IF NOT public.can_edit_course(p_course_id, auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_enrollments FROM public.enrollments e WHERE e.course_id = p_course_id;
  SELECT count(*) INTO v_completed FROM public.enrollments e
    WHERE e.course_id = p_course_id AND e.completed_at IS NOT NULL;
  SELECT coalesce(avg(lp.progress_percent), 0) INTO v_avg_progress
    FROM public.lesson_progress lp WHERE lp.course_id = p_course_id;
  SELECT count(*) INTO v_quiz_attempts
    FROM public.quiz_attempts qa JOIN public.quizzes q ON q.id = qa.quiz_id
    WHERE q.course_id = p_course_id;
  SELECT count(*) INTO v_lessons
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course_id;

  RETURN jsonb_build_object(
    'enrollments', v_enrollments,
    'completedEnrollments', v_completed,
    'avgProgressPercent', round(coalesce(v_avg_progress, 0), 1),
    'quizAttempts', v_quiz_attempts,
    'lessonCount', v_lessons
  );
END;
$$;

-- The previous DEFAULT-argument overload made zero-argument is_admin() ambiguous.
-- All dependents above now use is_admin_uuid(uuid); the legacy zero-arg helper is unique.
DROP FUNCTION IF EXISTS public.is_admin(uuid);

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.admin_promote_instructor(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_revoke_instructor(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_account_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_assign_course_owner(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.instructor_submit_review(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_course(text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_promote_instructor(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_instructor(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_account_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_course_owner(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.instructor_submit_review(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_course(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_instructors() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text, text, text, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_user_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_instructor_profile(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_course_instructor(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_course_instructor(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_course_instructor(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_uuid(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_quiz(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_question(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_final(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_final_question(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_project(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.instructor_course_stats(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_course_owner(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_course(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_module(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_lesson(text, uuid) TO authenticated;

GRANT SELECT ON public.audit_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.instructor_invitations TO authenticated;

COMMIT;
