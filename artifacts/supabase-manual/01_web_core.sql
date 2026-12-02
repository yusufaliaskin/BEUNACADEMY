-- BEÜN Academy Web — hosted Supabase core schema
-- Generated from server/db/schema.sql on 2026-11-30.
-- Local auth tables removed; GoTrue owns auth.users. Safe self-RPC wrappers added.

-- BEÜN Academy Web — canonical local schema (PostgreSQL 17 / PGlite / Supabase compatible)
-- Provenance: adapted from the BEÜN Academy mobile migration snapshot (0001–0003),
-- removing gamification scope and adding web auth/session, publishing, audit and settings.

BEGIN;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS app_private;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;

-- Turkish NFC case folding: İ -> i, I -> ı (mobile parity)
CREATE OR REPLACE FUNCTION public.tr_normalize_text(p_text text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT regexp_replace(
    btrim(lower(translate(normalize(p_text, NFC), U&'\0130I', U&'i\0131'))),
    '\s+', ' ', 'g'
  );
$$;

-- Hosted auth: Supabase GoTrue owns auth.users/sessions. Local auth tables are not created.

-- ASCII/Turkish friendly sort key (deterministic under C collation)
CREATE OR REPLACE FUNCTION public.tr_sort_key(p_text text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT translate(public.tr_normalize_text(p_text), 'çğıöşüâîû', 'cgiosuaiu');
$$;

-- ---------------------------------------------------------------------------
-- Identity, profile, settings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_meta (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  username text UNIQUE,
  avatar_url text,
  bio text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  onboarding_completed boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_settings (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme_preference text NOT NULL DEFAULT 'system' CHECK (theme_preference IN ('system', 'light', 'dark')),
  language text NOT NULL DEFAULT 'tr' CHECK (language IN ('tr', 'en')),
  timezone text NOT NULL DEFAULT 'Europe/Istanbul',
  daily_goal_minutes integer NOT NULL DEFAULT 15 CHECK (daily_goal_minutes BETWEEN 5 AND 480),
  notify_course_updates boolean NOT NULL DEFAULT true,
  notify_reminders boolean NOT NULL DEFAULT true,
  notify_announcements boolean NOT NULL DEFAULT true,
  reduce_motion boolean NOT NULL DEFAULT false,
  high_contrast boolean NOT NULL DEFAULT false,
  profile_visibility text NOT NULL DEFAULT 'private' CHECK (profile_visibility IN ('private', 'public')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Catalog & curriculum (text identifiers preserve mobile parity)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  accent text,
  artwork_key text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.courses (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  category_id text REFERENCES public.categories(id) ON DELETE SET NULL,
  title text NOT NULL,
  subtitle text,
  description text,
  cover_key text,
  difficulty text NOT NULL DEFAULT 'beginner' CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  language text NOT NULL DEFAULT 'tr',
  estimated_minutes integer CHECK (estimated_minutes IS NULL OR estimated_minutes >= 0),
  outcomes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_audience text,
  instructor_name text,
  instructor_title text,
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  content_version integer NOT NULL DEFAULT 1 CHECK (content_version >= 1),
  search_vector tsvector,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.courses_sync_search_vector()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector := to_tsvector('simple',
    coalesce(public.tr_normalize_text(NEW.title), '') || ' ' ||
    coalesce(public.tr_normalize_text(NEW.subtitle), '') || ' ' ||
    coalesce(public.tr_normalize_text(NEW.description), '') || ' ' ||
    coalesce(public.tr_normalize_text(NEW.skills_json::text), ''));
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_courses_search_vector ON public.courses;
CREATE TRIGGER trg_courses_search_vector
  BEFORE INSERT OR UPDATE OF title, subtitle, description, skills_json
  ON public.courses FOR EACH ROW EXECUTE FUNCTION public.courses_sync_search_vector();

CREATE TABLE IF NOT EXISTS public.course_modules (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  position integer NOT NULL DEFAULT 0,
  completion_requirement text NOT NULL DEFAULT 'all_lessons',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, position)
);

CREATE TABLE IF NOT EXISTS public.lessons (
  id text PRIMARY KEY,
  module_id text NOT NULL REFERENCES public.course_modules(id) ON DELETE CASCADE,
  title text NOT NULL,
  type text NOT NULL DEFAULT 'reading' CHECK (type IN ('reading', 'video', 'quiz', 'practice')),
  estimated_minutes integer CHECK (estimated_minutes IS NULL OR estimated_minutes >= 0),
  objective text,
  blocks_version integer NOT NULL DEFAULT 1 CHECK (blocks_version >= 1),
  completion_rule text NOT NULL DEFAULT 'view' CHECK (completion_rule IN ('view', 'quiz_pass')),
  preview boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  xp_reward integer NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module_id, position)
);

CREATE TABLE IF NOT EXISTS public.lesson_blocks (
  id text PRIMARY KEY,
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  type text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lesson_id, position)
);

CREATE TABLE IF NOT EXISTS public.lesson_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  kind text NOT NULL,
  uri text NOT NULL,
  bytes bigint CHECK (bytes IS NULL OR bytes >= 0),
  checksum text,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1)
);

-- ---------------------------------------------------------------------------
-- Learning progress
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, course_id)
);

CREATE TABLE IF NOT EXISTS public.lesson_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed')),
  progress_percent integer NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  started_at timestamptz,
  completed_at timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS public.course_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  percent integer NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  completed_lessons integer NOT NULL DEFAULT 0 CHECK (completed_lessons >= 0),
  total_lessons integer NOT NULL DEFAULT 0 CHECK (total_lessons >= 0),
  completed_modules integer NOT NULL DEFAULT 0 CHECK (completed_modules >= 0),
  total_modules integer NOT NULL DEFAULT 0 CHECK (total_modules >= 0),
  last_lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  last_activity_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, course_id)
);

-- ---------------------------------------------------------------------------
-- Quiz (7 canonical types, private answer key)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quizzes (
  id text PRIMARY KEY,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  quiz_version integer NOT NULL DEFAULT 1 CHECK (quiz_version >= 1),
  question_count integer NOT NULL DEFAULT 0 CHECK (question_count >= 0),
  time_limit_seconds integer CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0),
  pass_percent integer NOT NULL DEFAULT 70 CHECK (pass_percent BETWEEN 0 AND 100),
  xp_reward integer NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.questions (
  id text PRIMARY KEY,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('single', 'multiple', 'boolean', 'fill', 'ordering', 'matching', 'image')),
  prompt text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  points integer NOT NULL DEFAULT 10 CHECK (points > 0),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quiz_id, position)
);

CREATE TABLE IF NOT EXISTS public.answer_options (
  id text PRIMARY KEY,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  label text NOT NULL,
  is_correct boolean NOT NULL DEFAULT false,
  match_key text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (question_id, position)
);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  quiz_version integer NOT NULL DEFAULT 1 CHECK (quiz_version >= 1),
  client_attempt_id text,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  score integer NOT NULL DEFAULT 0 CHECK (score >= 0),
  max_score integer NOT NULL DEFAULT 0 CHECK (max_score >= 0),
  percent integer NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  passed boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, client_attempt_id)
);

CREATE TABLE IF NOT EXISTS public.quiz_answers (
  attempt_id uuid NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_correct boolean NOT NULL DEFAULT false,
  points_awarded integer NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS public.quiz_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL UNIQUE REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  quiz_version integer NOT NULL CHECK (quiz_version >= 1),
  score integer NOT NULL CHECK (score >= 0),
  max_score integer NOT NULL CHECK (max_score >= 0),
  percent integer NOT NULL CHECK (percent BETWEEN 0 AND 100),
  pass_percent integer NOT NULL CHECK (pass_percent BETWEEN 0 AND 100),
  passed boolean NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Personal features
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.course_bookmarks (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, course_id)
);

CREATE TABLE IF NOT EXISTS public.learning_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'user')),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'system' CHECK (type IN ('system', 'course', 'quiz', 'announcement')),
  title text NOT NULL,
  body text,
  href text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((audience = 'all' AND user_id IS NULL) OR (audience = 'user' AND user_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.notification_reads (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, notification_id)
);

CREATE TABLE IF NOT EXISTS public.search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  query text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.learning_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text REFERENCES public.courses(id) ON DELETE CASCADE,
  lesson_id text REFERENCES public.lessons(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('lesson_completed', 'quiz_submitted', 'enrolled', 'note_saved')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Publishing, admin, audit
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.course_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'restored')),
  snapshot_json jsonb NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, revision)
);

CREATE TABLE IF NOT EXISTS public.publication_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  published_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL,
  href text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  result text NOT NULL DEFAULT 'success' CHECK (result IN ('success', 'failure')),
  meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  path text NOT NULL UNIQUE,
  mime text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.operation_idempotency (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  operation_id text NOT NULL,
  request_hash text NOT NULL,
  result_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, operation_id)
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_courses_category_status ON public.courses (category_id, published, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_courses_search_vector ON public.courses USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_modules_course_position ON public.course_modules (course_id, position);
CREATE INDEX IF NOT EXISTS idx_lessons_module_position ON public.lessons (module_id, position);
CREATE INDEX IF NOT EXISTS idx_blocks_lesson_position ON public.lesson_blocks (lesson_id, position);
CREATE INDEX IF NOT EXISTS idx_enrollments_profile ON public.enrollments (profile_id, enrolled_at DESC);
CREATE INDEX IF NOT EXISTS idx_progress_profile_course ON public.lesson_progress (profile_id, course_id);
CREATE INDEX IF NOT EXISTS idx_course_progress_profile ON public.course_progress (profile_id);
CREATE INDEX IF NOT EXISTS idx_attempts_profile_quiz ON public.quiz_attempts (profile_id, quiz_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookmarks_profile ON public.course_bookmarks (profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_profile ON public.learning_notes (profile_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_audience ON public.notifications (audience, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_profile_day ON public.learning_activity (profile_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON public.audit_logs (created_at DESC);
-- Hosted: auth_token indexes belong to GoTrue and are not managed here.

-- ---------------------------------------------------------------------------
-- Catalog summary view (guest-safe)
-- ---------------------------------------------------------------------------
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
       c.search_vector
FROM public.courses c
LEFT JOIN public.categories cat ON cat.id = c.category_id;

-- ---------------------------------------------------------------------------
-- Domain functions (enrollment, completion, progress — server authoritative)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'ROLE_CHANGE_DENIED';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_profiles_role_guard ON public.profiles;
CREATE TRIGGER trg_profiles_role_guard
  BEFORE UPDATE OF role ON public.profiles FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_role_escalation();

CREATE OR REPLACE FUNCTION public.recompute_course_progress(p_profile uuid, p_course text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_total int; v_done int; v_modules int; v_done_modules int; v_last text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE lp.status = 'completed'), count(DISTINCT m.id),
         count(DISTINCT m.id) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM lessons l2 WHERE l2.module_id = m.id AND NOT EXISTS (
             SELECT 1 FROM lesson_progress lp2 WHERE lp2.profile_id = p_profile
               AND lp2.lesson_id = l2.id AND lp2.status = 'completed')))
    INTO v_total, v_done, v_modules, v_done_modules
  FROM course_modules m JOIN lessons l ON l.module_id = m.id
  LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.profile_id = p_profile
  WHERE m.course_id = p_course;

  SELECT lesson_id INTO v_last FROM lesson_progress
  WHERE profile_id = p_profile AND course_id = p_course
  ORDER BY updated_at DESC LIMIT 1;

  INSERT INTO course_progress (profile_id, course_id, percent, completed_lessons, total_lessons,
    completed_modules, total_modules, last_lesson_id, last_activity_at, completed_at, updated_at)
  VALUES (p_profile, p_course,
    CASE WHEN v_total = 0 THEN 0 ELSE round(v_done * 100.0 / v_total) END,
    v_done, v_total, v_done_modules, v_modules, v_last, now(),
    CASE WHEN v_total > 0 AND v_done = v_total THEN now() ELSE NULL END, now())
  ON CONFLICT (profile_id, course_id) DO UPDATE SET
    percent = EXCLUDED.percent, completed_lessons = EXCLUDED.completed_lessons,
    total_lessons = EXCLUDED.total_lessons, completed_modules = EXCLUDED.completed_modules,
    total_modules = EXCLUDED.total_modules, last_lesson_id = EXCLUDED.last_lesson_id,
    last_activity_at = EXCLUDED.last_activity_at, completed_at = EXCLUDED.completed_at, updated_at = now();
END; $$;

CREATE OR REPLACE FUNCTION public.enroll_course(p_profile uuid, p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_published boolean; v_existed boolean;
BEGIN
  SELECT published INTO v_published FROM courses WHERE id = p_course;
  IF v_published IS NOT TRUE THEN RAISE EXCEPTION 'COURSE_NOT_AVAILABLE'; END IF;
  SELECT EXISTS (SELECT 1 FROM enrollments WHERE profile_id = p_profile AND course_id = p_course) INTO v_existed;
  INSERT INTO enrollments (profile_id, course_id) VALUES (p_profile, p_course)
    ON CONFLICT (profile_id, course_id) DO NOTHING;
  IF NOT v_existed THEN
    INSERT INTO learning_activity (profile_id, course_id, kind) VALUES (p_profile, p_course, 'enrolled');
  END IF;
  PERFORM recompute_course_progress(p_profile, p_course);
  RETURN jsonb_build_object('courseId', p_course, 'enrolled', true);
END; $$;

CREATE OR REPLACE FUNCTION public.complete_lesson(p_profile uuid, p_lesson text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_course text; v_published boolean; v_enrolled boolean; v_rule text; v_was_completed boolean;
BEGIN
  SELECT m.course_id, c.published, l.completion_rule INTO v_course, v_published, v_rule
  FROM lessons l JOIN course_modules m ON m.id = l.module_id JOIN courses c ON c.id = m.course_id
  WHERE l.id = p_lesson;
  IF v_course IS NULL THEN RAISE EXCEPTION 'LESSON_NOT_FOUND'; END IF;
  SELECT EXISTS (SELECT 1 FROM enrollments WHERE profile_id = p_profile AND course_id = v_course) INTO v_enrolled;
  IF v_published IS NOT TRUE OR v_enrolled IS NOT TRUE THEN RAISE EXCEPTION 'ACCESS_DENIED'; END IF;
  IF v_rule = 'quiz_pass' AND NOT EXISTS (
    SELECT 1 FROM quiz_attempts a JOIN quizzes z ON z.id = a.quiz_id
    WHERE a.profile_id = p_profile AND z.lesson_id = p_lesson AND a.status = 'completed' AND a.passed
  ) THEN
    RAISE EXCEPTION 'QUIZ_REQUIRED';
  END IF;
  SELECT EXISTS (SELECT 1 FROM lesson_progress WHERE profile_id = p_profile AND lesson_id = p_lesson AND status = 'completed')
    INTO v_was_completed;
  INSERT INTO lesson_progress (profile_id, lesson_id, course_id, status, progress_percent, started_at, completed_at)
  VALUES (p_profile, p_lesson, v_course, 'completed', 100, now(), now())
  ON CONFLICT (profile_id, lesson_id) DO UPDATE SET
    status = 'completed', progress_percent = 100,
    completed_at = COALESCE(lesson_progress.completed_at, now()), updated_at = now();
  IF NOT v_was_completed THEN
    INSERT INTO learning_activity (profile_id, course_id, lesson_id, kind)
    VALUES (p_profile, v_course, p_lesson, 'lesson_completed');
  END IF;
  PERFORM recompute_course_progress(p_profile, v_course);
  RETURN (SELECT jsonb_build_object('lessonId', p_lesson, 'courseId', v_course,
    'percent', cp.percent, 'completedLessons', cp.completed_lessons, 'totalLessons', cp.total_lessons,
    'courseCompleted', cp.completed_at IS NOT NULL)
    FROM course_progress cp WHERE cp.profile_id = p_profile AND cp.course_id = v_course);
END; $$;

-- ---------------------------------------------------------------------------
-- RLS (defense in depth; hosted Supabase enforces these directly)
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.answer_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_profiles_self ON public.profiles;
CREATE POLICY p_profiles_self ON public.profiles FOR SELECT USING (id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS p_profiles_update ON public.profiles;
CREATE POLICY p_profiles_update ON public.profiles FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS p_settings_self ON public.user_settings;
CREATE POLICY p_settings_self ON public.user_settings FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS p_categories_read ON public.categories;
CREATE POLICY p_categories_read ON public.categories FOR SELECT USING (true);
DROP POLICY IF EXISTS p_categories_write ON public.categories;
CREATE POLICY p_categories_write ON public.categories FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_courses_read ON public.courses;
CREATE POLICY p_courses_read ON public.courses FOR SELECT USING (published OR public.is_admin());
DROP POLICY IF EXISTS p_courses_write ON public.courses;
CREATE POLICY p_courses_write ON public.courses FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_modules_read ON public.course_modules;
CREATE POLICY p_modules_read ON public.course_modules FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND (c.published OR public.is_admin())));
DROP POLICY IF EXISTS p_lessons_read ON public.lessons;
CREATE POLICY p_lessons_read ON public.lessons FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.course_modules m JOIN public.courses c ON c.id = m.course_id
          WHERE m.id = module_id AND (c.published OR public.is_admin())));
DROP POLICY IF EXISTS p_blocks_read ON public.lesson_blocks;
CREATE POLICY p_blocks_read ON public.lesson_blocks FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
          JOIN public.courses c ON c.id = m.course_id
          WHERE l.id = lesson_id AND c.published AND (l.preview OR EXISTS (
            SELECT 1 FROM public.enrollments e WHERE e.profile_id = auth.uid() AND e.course_id = c.id))));

DROP POLICY IF EXISTS p_enrollments_self ON public.enrollments;
CREATE POLICY p_enrollments_self ON public.enrollments FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());
DROP POLICY IF EXISTS p_lesson_progress_self ON public.lesson_progress;
CREATE POLICY p_lesson_progress_self ON public.lesson_progress FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());
DROP POLICY IF EXISTS p_course_progress_self ON public.course_progress;
CREATE POLICY p_course_progress_self ON public.course_progress FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS p_quizzes_read ON public.quizzes;
CREATE POLICY p_quizzes_read ON public.quizzes FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND (c.published OR public.is_admin())));
DROP POLICY IF EXISTS p_questions_read ON public.questions;
CREATE POLICY p_questions_read ON public.questions FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.quizzes q JOIN public.courses c ON c.id = q.course_id
          WHERE q.id = quiz_id AND (c.published OR public.is_admin())));
-- Answer keys are never granted to students; only admins can select.
DROP POLICY IF EXISTS p_answer_options_admin ON public.answer_options;
CREATE POLICY p_answer_options_admin ON public.answer_options FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS p_attempts_self ON public.quiz_attempts;
CREATE POLICY p_attempts_self ON public.quiz_attempts FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());
DROP POLICY IF EXISTS p_answers_self ON public.quiz_answers;
CREATE POLICY p_answers_self ON public.quiz_answers FOR ALL USING (
  EXISTS (SELECT 1 FROM public.quiz_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.quiz_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()));
DROP POLICY IF EXISTS p_receipts_self ON public.quiz_receipts;
CREATE POLICY p_receipts_self ON public.quiz_receipts FOR SELECT USING (profile_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS p_bookmarks_self ON public.course_bookmarks;
CREATE POLICY p_bookmarks_self ON public.course_bookmarks FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());
DROP POLICY IF EXISTS p_notes_self ON public.learning_notes;
CREATE POLICY p_notes_self ON public.learning_notes FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS p_notifications_read ON public.notifications;
CREATE POLICY p_notifications_read ON public.notifications FOR SELECT
  USING (audience = 'all' OR user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS p_notification_reads_self ON public.notification_reads;
CREATE POLICY p_notification_reads_self ON public.notification_reads FOR ALL
  USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS p_revisions_admin ON public.course_revisions;
CREATE POLICY p_revisions_admin ON public.course_revisions FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_audit_admin ON public.audit_logs;
CREATE POLICY p_audit_admin ON public.audit_logs FOR SELECT USING (public.is_admin());
DROP POLICY IF EXISTS p_announcements_read ON public.announcements;
CREATE POLICY p_announcements_read ON public.announcements FOR SELECT USING (true);

-- ---------------------------------------------------------------------------
-- Grants (hosted parity)
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.categories, public.courses, public.course_modules, public.lessons,
  public.quizzes, public.questions, public.notifications, public.announcements, public.v_course_catalog TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.user_settings, public.enrollments,
  public.lesson_progress, public.course_progress, public.quiz_attempts, public.quiz_answers,
  public.course_bookmarks, public.learning_notes, public.notification_reads TO authenticated;
GRANT SELECT ON public.quiz_receipts, public.lesson_blocks TO authenticated;
REVOKE ALL ON public.answer_options FROM anon, authenticated;
REVOKE UPDATE (role) ON public.profiles FROM authenticated;
-- Insecure p_profile RPCs stay internal; hosted clients use the *_self wrappers below.
REVOKE ALL ON FUNCTION public.recompute_course_progress(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enroll_course(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_lesson(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enroll_course_self(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  RETURN public.enroll_course(v_uid, p_course);
END; $$;

CREATE OR REPLACE FUNCTION public.complete_lesson_self(p_lesson text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  RETURN public.complete_lesson(v_uid, p_lesson);
END; $$;

GRANT EXECUTE ON FUNCTION public.enroll_course_self(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_lesson_self(text) TO authenticated;

-- Create public profile + default settings for every GoTrue signup.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, nullif(NEW.raw_user_meta_data->>'display_name', ''))
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_settings (profile_id)
  VALUES (NEW.id)
  ON CONFLICT (profile_id) DO NOTHING;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

COMMIT;
