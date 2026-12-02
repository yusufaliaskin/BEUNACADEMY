-- ══════════════════════════════════════════════════════════════════════════════
-- BEÜN ACADEMY — COMPLETE SUPABASE INSTALLATION
-- BEUN_SUPABASE_COMPLETE.sql
--
-- TEK SEFERDE çalıştırılır: Supabase Dashboard → SQL Editor → yapıştır → Run.
-- İçerik: ortak web şeması (01–04) + mobil köprüler (05/06), değiştirilmeden.
-- Tüm kurulum TEK TRANSACTION içindedir; hata olursa hiçbir değişiklik kalıcı olmaz.
--
-- Ön koşullar (dosya başında otomatik kontrol edilir):
--   1) Supabase ortamı: auth.users, storage.buckets, storage.objects mevcut olmalı.
--   2) Şema TEMİZ olmalı: public.profiles/courses/quizzes/v_course_catalog yok.
--      Kısmen uygulanmış schema tespit edilirse hiçbir şey uygulanmaz ve açık hata verir.
-- Bu dosya yeniden çalıştırılamaz (mükerrer nesne koruması); doğrulama için VERIFY_COMPLETE.sql kullan.
-- ══════════════════════════════════════════════════════════════════════════════

BEGIN;

DO $$
DECLARE
  v_missing_env text[];
  v_existing text[];
  v_core int;
BEGIN
  -- 1) Supabase ortam kontrolü
  SELECT array_agg(name) INTO v_missing_env FROM (
    SELECT 'auth.users' AS name WHERE to_regclass('auth.users') IS NULL
    UNION ALL SELECT 'storage.buckets' WHERE to_regclass('storage.buckets') IS NULL
    UNION ALL SELECT 'storage.objects' WHERE to_regclass('storage.objects') IS NULL
  ) s;
  IF v_missing_env IS NOT NULL THEN
    RAISE EXCEPTION 'BEUN install: Supabase ortami degil. Eksik: %. Bu dosya yalniz Supabase SQL Editor icin hazirlanmistir.', array_to_string(v_missing_env, ', ');
  END IF;

  -- 2) Temiz kurulum kontrolü (kısmi/eski kurulum tespiti)
  SELECT array_agg(name) INTO v_existing FROM (
    SELECT 'public.profiles' AS name WHERE to_regclass('public.profiles') IS NOT NULL
    UNION ALL SELECT 'public.courses' WHERE to_regclass('public.courses') IS NOT NULL
    UNION ALL SELECT 'public.quizzes' WHERE to_regclass('public.quizzes') IS NOT NULL
    UNION ALL SELECT 'public.v_course_catalog' WHERE to_regclass('public.v_course_catalog') IS NOT NULL
    UNION ALL SELECT 'public.api_score_question' WHERE to_regprocedure('public.api_score_question(text,int,jsonb,jsonb)') IS NOT NULL
    UNION ALL SELECT 'public.is_admin()' WHERE to_regprocedure('public.is_admin()') IS NOT NULL
    UNION ALL SELECT 'public.course_finals' WHERE to_regclass('public.course_finals') IS NOT NULL
  ) s;
  SELECT count(*) INTO v_core FROM (
    SELECT 1 WHERE to_regclass('public.profiles') IS NOT NULL
    UNION ALL SELECT 1 WHERE to_regclass('public.courses') IS NOT NULL
    UNION ALL SELECT 1 WHERE to_regclass('public.quizzes') IS NOT NULL
    UNION ALL SELECT 1 WHERE to_regprocedure('public.is_admin()') IS NOT NULL
  ) c;
  IF v_existing IS NOT NULL THEN
    IF v_core >= 4 THEN
      RAISE EXCEPTION 'BEUN install: kurulum ZATEN uygulanmis (%). Hicbir degisiklik yapilmadi. Dogrulama icin VERIFY_COMPLETE.sql calistirin.', array_to_string(v_existing, ', ');
    END IF;
    RAISE EXCEPTION 'BEUN install: YARIM/UYUMSUZ kurulum tespit edildi (%). Guvenli devam icin once bu nesneleri inceleyin; hicbir degisiklik yapilmadi.', array_to_string(v_existing, ', ');
  END IF;
END;
$$;

-- ── FILE: 01_web_core.sql ────────────────────────────────────────────────────────
-- BEÜN Academy Web — hosted Supabase core schema
-- Generated from server/db/schema.sql on 2026-11-30.
-- Local auth tables removed; GoTrue owns auth.users. Safe self-RPC wrappers added.

-- BEÜN Academy Web — canonical local schema (PostgreSQL 17 / PGlite / Supabase compatible)
-- Provenance: adapted from the BEÜN Academy mobile migration snapshot (0001–0003),
-- removing gamification scope and adding web auth/session, publishing, audit and settings.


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



-- ── FILE: 02_web_storage.sql ────────────────────────────────────────────────────────
-- BEÜN Academy Web — Supabase Storage buckets and policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('course-covers', 'course-covers', true, 2097152, ARRAY['image/png','image/jpeg','image/webp']),
  ('lesson-images', 'lesson-images', true, 2097152, ARRAY['image/png','image/jpeg','image/webp']),
  ('avatars', 'avatars', true, 2097152, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS beun_public_read_covers ON storage.objects;
CREATE POLICY beun_public_read_covers ON storage.objects FOR SELECT
  USING (bucket_id IN ('course-covers','lesson-images','avatars'));

DROP POLICY IF EXISTS beun_admin_write_covers ON storage.objects;
CREATE POLICY beun_admin_write_covers ON storage.objects FOR ALL
  USING (bucket_id IN ('course-covers','lesson-images','avatars') AND public.is_admin())
  WITH CHECK (bucket_id IN ('course-covers','lesson-images','avatars') AND public.is_admin());


-- ── FILE: 03_web_api.sql ────────────────────────────────────────────────────────
-- BEÜN Academy Web — production API layer (2026-12-01)
-- Security-definer RPCs used by the Supabase provider. Hosted verification is BLOCKED
-- until a Supabase project is connected; the functions are exercised by local PGlite tests.

-- The catalog view must honour the caller's RLS (otherwise drafts leak to anon).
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
       (SELECT count(*)::int FROM public.enrollments e WHERE e.course_id = c.id) AS enrollments_count,
       c.prerequisites_json,
       c.target_audience,
       c.instructor_title
FROM public.courses c
LEFT JOIN public.categories cat ON cat.id = c.category_id;

ALTER VIEW public.v_course_catalog SET (security_invoker = true);
GRANT SELECT ON public.v_course_catalog TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Quiz scoring helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_empty_answer(p jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p IS NULL OR p = 'null'::jsonb OR p = '{}'::jsonb OR p = '[]'::jsonb OR p = '""'::jsonb;
$$;

CREATE OR REPLACE FUNCTION public.api_score_question(p_type text, p_points int, p_response jsonb, p_options jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_correct jsonb;
  v_correct_ids text[];
  v_given text[];
  v_ok boolean := false;
  v_answer jsonb;
  v_response jsonb := coalesce(p_response, '{}'::jsonb);
  v_text text;
BEGIN
  SELECT coalesce(jsonb_agg(o), '[]'::jsonb) INTO v_correct
  FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
  WHERE coalesce((o->>'is_correct')::boolean, false);

  IF p_type IN ('single', 'boolean', 'image') THEN
    v_correct_ids := ARRAY(SELECT o->>'id' FROM jsonb_array_elements(v_correct) o ORDER BY o->>'id');
    v_answer := jsonb_build_object(
      'optionIds', to_jsonb(v_correct_ids),
      'labels', (SELECT coalesce(jsonb_agg(o->>'label'), '[]'::jsonb) FROM jsonb_array_elements(v_correct) o)
    );
    IF v_response ? 'optionId' THEN
      v_ok := (v_response->>'optionId') = ANY(v_correct_ids);
    ELSIF v_response ? 'regionId' THEN
      v_ok := EXISTS (SELECT 1 FROM jsonb_array_elements(v_correct) o WHERE o->>'match_key' = v_response->>'regionId');
    END IF;
  ELSIF p_type = 'multiple' THEN
    v_correct_ids := ARRAY(SELECT o->>'id' FROM jsonb_array_elements(v_correct) o ORDER BY o->>'id');
    v_given := ARRAY(SELECT jsonb_array_elements_text(coalesce(v_response->'optionIds', '[]'::jsonb)) ORDER BY 1);
    v_answer := jsonb_build_object(
      'optionIds', to_jsonb(v_correct_ids),
      'labels', (SELECT coalesce(jsonb_agg(o->>'label'), '[]'::jsonb) FROM jsonb_array_elements(v_correct) o)
    );
    v_ok := array_length(v_given, 1) = array_length(v_correct_ids, 1) AND v_given = v_correct_ids;
  ELSIF p_type = 'fill' THEN
    v_text := coalesce(v_response->>'text', '');
    v_ok := EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_correct) o
      WHERE public.tr_normalize_text(coalesce(o->>'label', '')) = public.tr_normalize_text(v_text)
    );
    v_answer := jsonb_build_object(
      'accepted', (SELECT coalesce(jsonb_agg(o->>'label'), '[]'::jsonb) FROM jsonb_array_elements(v_correct) o)
    );
  ELSIF p_type = 'ordering' THEN
    SELECT ARRAY(
      SELECT o->>'id' FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
      ORDER BY CASE
        WHEN coalesce(o->>'match_key', '') ~ '^-?[0-9]+$' THEN (o->>'match_key')::int
        ELSE (o->>'position')::int
      END
    ) INTO v_correct_ids;
    v_given := ARRAY(SELECT jsonb_array_elements_text(coalesce(v_response->'order', '[]'::jsonb)));
    v_answer := jsonb_build_object(
      'order', to_jsonb(v_correct_ids),
      'labels', (
        SELECT coalesce(jsonb_agg(t.label ORDER BY t.ord), '[]'::jsonb)
        FROM (
          SELECT o->>'label' AS label,
            CASE
              WHEN coalesce(o->>'match_key', '') ~ '^-?[0-9]+$' THEN (o->>'match_key')::int
              ELSE (o->>'position')::int
            END AS ord
          FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
        ) t
      )
    );
    v_ok := array_length(v_given, 1) = array_length(v_correct_ids, 1) AND v_given = v_correct_ids;
  ELSIF p_type = 'matching' THEN
    v_ok := jsonb_array_length(coalesce(p_options, '[]'::jsonb)) > 0 AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
      WHERE public.tr_normalize_text(coalesce(v_response->'matches'->>(o->>'id'), ''))
            IS DISTINCT FROM public.tr_normalize_text(coalesce(o->>'match_key', ''))
    );
    v_answer := jsonb_build_object(
      'pairs', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('optionId', o->>'id', 'label', o->>'label', 'matchKey', o->>'match_key') ORDER BY o->>'position'), '[]'::jsonb)
        FROM jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) o
      )
    );
  ELSE
    v_ok := false;
    v_answer := '{}'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'correct', v_ok,
    'awarded', CASE WHEN v_ok THEN p_points ELSE 0 END,
    'correctAnswer', v_answer
  );
END; $$;

-- ---------------------------------------------------------------------------
-- Quiz lifecycle (server-authoritative; answer keys never leave this function
-- before a completed attempt review)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_intro(p_quiz text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_last jsonb := NULL;
BEGIN
  SELECT z.id, z.title, z.description, z.course_id, c.title AS course_title, z.lesson_id,
         z.question_count, z.pass_percent, z.time_limit_seconds, c.published
    INTO v_quiz
  FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id
  WHERE z.id = p_quiz;
  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
  IF v_uid IS NOT NULL THEN
    SELECT jsonb_build_object('id', a.id, 'percent', a.percent, 'passed', a.passed, 'completedAt', a.completed_at)
      INTO v_last
    FROM public.quiz_attempts a
    WHERE a.profile_id = v_uid AND a.quiz_id = p_quiz AND a.status = 'completed'
    ORDER BY a.completed_at DESC LIMIT 1;
  END IF;
  RETURN jsonb_build_object(
    'id', v_quiz.id, 'title', v_quiz.title, 'description', v_quiz.description,
    'courseId', v_quiz.course_id, 'courseTitle', v_quiz.course_title, 'lessonId', v_quiz.lesson_id,
    'questionCount', v_quiz.question_count, 'passPercent', v_quiz.pass_percent,
    'timeLimitSeconds', v_quiz.time_limit_seconds, 'lastAttempt', v_last
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_attempt_json(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_attempt record;
  v_questions jsonb;
  v_answers jsonb;
BEGIN
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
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
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_start(p_quiz text, p_client_attempt text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_attempt record;
  v_attempt_id uuid;
  v_questions int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT z.*, c.published INTO v_quiz
  FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id WHERE z.id = p_quiz;
  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
  IF NOT public.is_admin() AND NOT EXISTS (
    SELECT 1 FROM public.enrollments e WHERE e.profile_id = v_uid AND e.course_id = v_quiz.course_id
  ) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  SELECT count(*)::int INTO v_questions FROM public.questions WHERE quiz_id = p_quiz;
  IF v_questions = 0 THEN RAISE EXCEPTION 'QUIZ_EMPTY'; END IF;

  IF p_client_attempt IS NOT NULL THEN
    SELECT * INTO v_attempt FROM public.quiz_attempts
    WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt;
    v_attempt_id := v_attempt.id;
  END IF;
  IF v_attempt_id IS NULL THEN
    SELECT * INTO v_attempt FROM public.quiz_attempts
    WHERE profile_id = v_uid AND quiz_id = p_quiz AND status = 'in_progress'
    ORDER BY started_at DESC LIMIT 1;
    v_attempt_id := v_attempt.id;
  END IF;
  IF v_attempt_id IS NULL THEN
    INSERT INTO public.quiz_attempts (profile_id, quiz_id, lesson_id, quiz_version, client_attempt_id)
    VALUES (v_uid, p_quiz, v_quiz.lesson_id, v_quiz.quiz_version, p_client_attempt)
    RETURNING * INTO v_attempt;
    v_attempt_id := v_attempt.id;
  END IF;
  RETURN public.api_quiz_attempt_json(v_attempt_id);
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_save(p_attempt uuid, p_question text, p_response jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_limit int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status <> 'in_progress' THEN RAISE EXCEPTION 'ATTEMPT_COMPLETED'; END IF;
  SELECT time_limit_seconds INTO v_limit FROM public.quizzes WHERE id = v_attempt.quiz_id;
  IF v_limit IS NOT NULL AND now() > v_attempt.started_at + make_interval(secs => v_limit) THEN
    RAISE EXCEPTION 'TIME_EXPIRED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.questions WHERE id = p_question AND quiz_id = v_attempt.quiz_id) THEN
    RAISE EXCEPTION 'QUESTION_MISMATCH';
  END IF;
  INSERT INTO public.quiz_answers (attempt_id, question_id, response_json)
  VALUES (p_attempt, p_question, coalesce(p_response, '{}'::jsonb))
  ON CONFLICT (attempt_id, question_id) DO UPDATE SET response_json = EXCLUDED.response_json;
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_result(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_quiz record;
  v_question record;
  v_response jsonb;
  v_options jsonb;
  v_out jsonb;
  v_review jsonb := '[]'::jsonb;
  v_correct int := 0;
  v_answered int := 0;
  v_total int := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status <> 'completed' THEN RAISE EXCEPTION 'ATTEMPT_INCOMPLETE'; END IF;
  SELECT z.*, c.title AS course_title INTO v_quiz FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id WHERE z.id = v_attempt.quiz_id;

  FOR v_question IN SELECT * FROM public.questions WHERE quiz_id = v_attempt.quiz_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.answer_options o WHERE o.question_id = v_question.id;
    SELECT response_json INTO v_response FROM public.quiz_answers WHERE attempt_id = p_attempt AND question_id = v_question.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    v_out := public.api_score_question(v_question.type, v_question.points, v_response, v_options);
    v_total := v_total + 1;
    IF NOT public.api_empty_answer(v_response) THEN v_answered := v_answered + 1; END IF;
    IF (v_out->>'correct')::boolean THEN v_correct := v_correct + 1; END IF;
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', v_question.id, 'type', v_question.type, 'prompt', v_question.prompt,
      'points', v_question.points, 'pointsAwarded', (v_out->>'awarded')::int,
      'isCorrect', (v_out->>'correct')::boolean, 'response', v_response,
      'correctAnswer', v_out->'correctAnswer', 'explanation', v_question.explanation,
      'options', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'isCorrect', o.is_correct, 'matchKey', o.match_key) ORDER BY o.position), '[]'::jsonb)
        FROM public.answer_options o WHERE o.question_id = v_question.id
      ),
      'payload', v_question.payload_json
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id, 'quizId', v_attempt.quiz_id, 'title', v_quiz.title,
    'courseId', v_quiz.course_id, 'courseTitle', v_quiz.course_title, 'lessonId', v_quiz.lesson_id,
    'score', v_attempt.score, 'maxScore', v_attempt.max_score, 'percent', v_attempt.percent,
    'passPercent', v_quiz.pass_percent, 'passed', v_attempt.passed,
    'correctCount', v_correct, 'incorrectCount', v_answered - v_correct, 'unansweredCount', v_total - v_answered,
    'completedAt', v_attempt.completed_at, 'review', v_review
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_state(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN
    RETURN jsonb_build_object('status', 'completed', 'result', public.api_quiz_result(p_attempt));
  END IF;
  RETURN jsonb_build_object('status', 'in_progress', 'attempt', public.api_quiz_attempt_json(p_attempt));
END; $$;

CREATE OR REPLACE FUNCTION public.api_quiz_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
  v_quiz record;
  v_question record;
  v_response jsonb;
  v_options jsonb;
  v_out jsonb;
  v_score int := 0;
  v_max int := 0;
  v_percent int;
  v_passed boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.quiz_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN RETURN public.api_quiz_result(p_attempt); END IF;
  SELECT z.*, c.id AS course_ref INTO v_quiz FROM public.quizzes z JOIN public.courses c ON c.id = z.course_id WHERE z.id = v_attempt.quiz_id;

  FOR v_question IN SELECT * FROM public.questions WHERE quiz_id = v_attempt.quiz_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
    FROM public.answer_options o WHERE o.question_id = v_question.id;
    SELECT response_json INTO v_response FROM public.quiz_answers WHERE attempt_id = p_attempt AND question_id = v_question.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    IF p_answers IS NOT NULL AND p_answers ? v_question.id THEN v_response := p_answers->v_question.id; END IF;
    v_out := public.api_score_question(v_question.type, v_question.points, v_response, v_options);
    INSERT INTO public.quiz_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, v_question.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::int)
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      response_json = EXCLUDED.response_json, is_correct = EXCLUDED.is_correct, points_awarded = EXCLUDED.points_awarded;
    v_score := v_score + (v_out->>'awarded')::int;
    v_max := v_max + v_question.points;
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max) END;
  v_passed := v_percent >= v_quiz.pass_percent;

  UPDATE public.quiz_attempts
  SET status = 'completed', score = v_score, max_score = v_max, percent = v_percent,
      passed = v_passed, completed_at = now()
  WHERE id = p_attempt AND status = 'in_progress';

  INSERT INTO public.quiz_receipts (attempt_id, profile_id, quiz_id, quiz_version, score, max_score, percent, pass_percent, passed)
  VALUES (p_attempt, v_uid, v_attempt.quiz_id, v_attempt.quiz_version, v_score, v_max, v_percent, v_quiz.pass_percent, v_passed)
  ON CONFLICT (attempt_id) DO NOTHING;

  INSERT INTO public.learning_activity (profile_id, course_id, lesson_id, kind)
  VALUES (v_uid, v_quiz.course_id, v_quiz.lesson_id, 'quiz_submitted');

  IF v_passed AND v_quiz.lesson_id IS NOT NULL THEN
    BEGIN
      PERFORM public.complete_lesson(v_uid, v_quiz.lesson_id);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN public.api_quiz_result(p_attempt);
END; $$;

-- ---------------------------------------------------------------------------
-- Publishing and rollback
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_publish_course(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_course record;
  v_modules int;
  v_issues text[] := '{}';
  v_revision int;
  v_snapshot jsonb;
  v_published_at timestamptz := now();
BEGIN
  IF v_admin IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT * INTO v_course FROM public.courses WHERE id = p_course;
  IF v_course.id IS NULL THEN RAISE EXCEPTION 'COURSE_NOT_FOUND'; END IF;
  IF length(btrim(coalesce(v_course.title, ''))) < 3 THEN v_issues := array_append(v_issues, 'Kurs başlığı en az 3 karakter olmalıdır.'); END IF;
  IF length(btrim(coalesce(v_course.description, ''))) < 20 THEN v_issues := array_append(v_issues, 'Yayın için en az 20 karakterlik bir açıklama gerekir.'); END IF;
  SELECT count(*)::int INTO v_modules FROM public.course_modules WHERE course_id = p_course;
  IF v_modules = 0 THEN v_issues := array_append(v_issues, 'En az bir modül eklenmelidir.'); END IF;
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" modülünde ders bulunmuyor.', m.name)
    FROM public.course_modules m WHERE m.course_id = p_course
      AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.module_id = m.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersinde içerik bloğu yok.', l.title)
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course AND NOT EXISTS (SELECT 1 FROM public.lesson_blocks b WHERE b.lesson_id = l.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersine bağlı "%s" quizinde soru yok.', l.title, z.title)
    FROM public.quizzes z JOIN public.lessons l ON l.id = z.lesson_id JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course AND z.lesson_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.questions q WHERE q.quiz_id = z.id)
  );
  v_issues := v_issues || ARRAY(
    SELECT format('"%s" dersi quiz ile tamamlanıyor ancak bağlı quiz yok.', l.title)
    FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course AND l.completion_rule = 'quiz_pass'
      AND NOT EXISTS (SELECT 1 FROM public.quizzes z WHERE z.lesson_id = l.id)
  );
  IF array_length(v_issues, 1) > 0 THEN
    RAISE EXCEPTION 'PUBLISH_VALIDATION: %', array_to_string(v_issues, ' | ');
  END IF;

  SELECT coalesce(max(revision), 0) + 1 INTO v_revision FROM public.course_revisions WHERE course_id = p_course;
  SELECT jsonb_build_object(
    'course', to_jsonb(v_course),
    'modules', (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.position), '[]'::jsonb) FROM public.course_modules m WHERE m.course_id = p_course),
    'lessons', (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.position), '[]'::jsonb)
                FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course),
    'blocks', (SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.position), '[]'::jsonb)
               FROM public.lesson_blocks b JOIN public.lessons l ON l.id = b.lesson_id
               JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course),
    'quizzes', (SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.position), '[]'::jsonb) FROM public.quizzes z WHERE z.course_id = p_course),
    'questions', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.position), '[]'::jsonb)
                  FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id WHERE z.course_id = p_course),
    'options', (SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb)
                FROM public.answer_options o JOIN public.questions q ON q.id = o.question_id
                JOIN public.quizzes z ON z.id = q.quiz_id WHERE z.course_id = p_course),
    'capturedAt', now()
  ) INTO v_snapshot;

  INSERT INTO public.course_revisions (course_id, revision, status, snapshot_json, created_by)
  VALUES (p_course, v_revision, 'published', v_snapshot, v_admin);
  UPDATE public.courses
  SET published = true, published_at = coalesce(published_at, now()),
      content_version = content_version + 1, updated_at = now()
  WHERE id = p_course;
  INSERT INTO public.publication_receipts (course_id, revision, published_by) VALUES (p_course, v_revision, v_admin);
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, result, meta_json)
  VALUES (v_admin, 'studio.course.publish', 'course', p_course, 'success', jsonb_build_object('revision', v_revision));
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE href = '/course/' || p_course) THEN
    INSERT INTO public.notifications (audience, type, title, body, href)
    VALUES ('all', 'course', 'Yeni bir kurs yayında', v_course.title || ' artık BEÜN Academy kataloğunda.', '/course/' || p_course);
  END IF;
  RETURN jsonb_build_object('revision', v_revision, 'publishedAt', v_published_at);
END; $$;

CREATE OR REPLACE FUNCTION public.api_restore_course(p_course text, p_revision int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_snapshot jsonb;
  v_course jsonb;
  v_next int;
  v_module jsonb;
  v_lesson jsonb;
  v_block jsonb;
BEGIN
  IF v_admin IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT snapshot_json INTO v_snapshot FROM public.course_revisions WHERE course_id = p_course AND revision = p_revision;
  IF v_snapshot IS NULL THEN RAISE EXCEPTION 'REVISION_NOT_FOUND'; END IF;
  v_course := v_snapshot->'course';
  SELECT coalesce(max(revision), 0) + 1 INTO v_next FROM public.course_revisions WHERE course_id = p_course;

  UPDATE public.courses SET
    title = v_course->>'title', subtitle = v_course->>'subtitle', description = v_course->>'description',
    cover_key = v_course->>'cover_key', difficulty = v_course->>'difficulty', language = v_course->>'language',
    estimated_minutes = NULLIF(v_course->>'estimated_minutes', '')::int,
    outcomes_json = coalesce(v_course->'outcomes_json', '[]'::jsonb),
    prerequisites_json = coalesce(v_course->'prerequisites_json', '[]'::jsonb),
    skills_json = coalesce(v_course->'skills_json', '[]'::jsonb),
    target_audience = v_course->>'target_audience', instructor_name = v_course->>'instructor_name',
    instructor_title = v_course->>'instructor_title', updated_at = now()
  WHERE id = p_course;

  FOR v_module IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'modules', '[]'::jsonb)) LOOP
    INSERT INTO public.course_modules (id, course_id, name, description, position)
    VALUES (v_module->>'id', p_course, v_module->>'name', v_module->>'description', (v_module->>'position')::int)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, position = EXCLUDED.position;
  END LOOP;
  FOR v_lesson IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'lessons', '[]'::jsonb)) LOOP
    INSERT INTO public.lessons (id, module_id, title, type, estimated_minutes, objective, completion_rule, preview, position)
    VALUES (v_lesson->>'id', v_lesson->>'module_id', v_lesson->>'title', v_lesson->>'type',
      NULLIF(v_lesson->>'estimated_minutes', '')::int, v_lesson->>'objective', v_lesson->>'completion_rule',
      (v_lesson->>'preview')::boolean, (v_lesson->>'position')::int)
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, type = EXCLUDED.type,
      estimated_minutes = EXCLUDED.estimated_minutes, objective = EXCLUDED.objective,
      completion_rule = EXCLUDED.completion_rule, preview = EXCLUDED.preview, position = EXCLUDED.position;
  END LOOP;
  FOR v_block IN SELECT * FROM jsonb_array_elements(coalesce(v_snapshot->'blocks', '[]'::jsonb)) LOOP
    INSERT INTO public.lesson_blocks (id, lesson_id, type, position, payload_json)
    VALUES (v_block->>'id', v_block->>'lesson_id', v_block->>'type', (v_block->>'position')::int, coalesce(v_block->'payload_json', '{}'::jsonb))
    ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type, position = EXCLUDED.position, payload_json = EXCLUDED.payload_json;
  END LOOP;

  INSERT INTO public.course_revisions (course_id, revision, status, snapshot_json, created_by)
  VALUES (p_course, v_next, 'restored', v_snapshot, v_admin);
  INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, result, meta_json)
  VALUES (v_admin, 'studio.course.restore', 'course', p_course, 'success', jsonb_build_object('fromRevision', p_revision, 'newRevision', v_next));
  RETURN jsonb_build_object('revision', v_next);
END; $$;

CREATE OR REPLACE FUNCTION public.api_save_quiz_questions(p_quiz text, p_questions jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_question jsonb;
  v_option jsonb;
  v_qid text;
  v_pos int;
  v_opt_pos int;
BEGIN
  IF v_admin IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.quizzes WHERE id = p_quiz) THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF EXISTS (SELECT 1 FROM public.quiz_attempts WHERE quiz_id = p_quiz) THEN
    RAISE EXCEPTION 'QUIZ_HAS_ATTEMPTS';
  END IF;
  IF p_questions IS NULL OR jsonb_array_length(p_questions) = 0 THEN RAISE EXCEPTION 'QUESTIONS_REQUIRED'; END IF;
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
  VALUES (v_admin, 'studio.quiz.save', 'quiz', p_quiz, 'success', jsonb_build_object('questions', jsonb_array_length(p_questions)));
  RETURN jsonb_build_object('ok', true);
END; $$;

-- ---------------------------------------------------------------------------
-- Studio aggregates
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_studio_summary()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_published int; v_draft int; v_lessons int; v_quizzes int; v_students int;
  v_enrollments int; v_completions int; v_avg int; v_audit jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT count(*) FILTER (WHERE published), count(*) FILTER (WHERE NOT published) INTO v_published, v_draft FROM public.courses;
  SELECT count(*) INTO v_lessons FROM public.lessons;
  SELECT count(*) INTO v_quizzes FROM public.quizzes;
  SELECT count(*) INTO v_students FROM public.profiles WHERE role = 'user';
  SELECT count(*) INTO v_enrollments FROM public.enrollments;
  SELECT count(*) INTO v_completions FROM public.course_progress WHERE completed_at IS NOT NULL;
  SELECT round(avg(percent))::int INTO v_avg FROM public.quiz_attempts WHERE status = 'completed';
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'targetType', a.target_type,
      'targetId', a.target_id, 'createdAt', a.created_at, 'result', a.result) ORDER BY a.created_at DESC), '[]'::jsonb)
    INTO v_audit FROM (SELECT * FROM public.audit_logs ORDER BY created_at DESC LIMIT 8) a;
  RETURN jsonb_build_object(
    'publishedCourses', v_published, 'draftCourses', v_draft, 'lessons', v_lessons,
    'quizzes', v_quizzes, 'students', v_students, 'enrollments', v_enrollments,
    'completions', v_completions, 'avgQuizPercent', v_avg, 'latestAudit', v_audit
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_studio_students()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', coalesce(p.display_name, u.email, 'Öğrenci'), 'email', coalesce(u.email, ''),
      'enrolled', (SELECT count(*)::int FROM public.enrollments e WHERE e.profile_id = p.id),
      'completedLessons', (SELECT count(*)::int FROM public.lesson_progress lp WHERE lp.profile_id = p.id AND lp.status = 'completed'),
      'lastActivityAt', (SELECT max(lp.updated_at) FROM public.lesson_progress lp WHERE lp.profile_id = p.id)
    ) ORDER BY p.created_at DESC), '[]'::jsonb)
    FROM public.profiles p LEFT JOIN auth.users u ON u.id = p.id
    WHERE p.role = 'user'
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_studio_analytics()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_per_course jsonb; v_activity jsonb; v_attempts int; v_avg int; v_passed int;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title,
      'enrollments', (SELECT count(*)::int FROM public.enrollments e WHERE e.course_id = c.id),
      'completions', (SELECT count(*)::int FROM public.course_progress cp WHERE cp.course_id = c.id AND cp.completed_at IS NOT NULL),
      'avgPercent', (SELECT coalesce(round(avg(cp.percent)), 0)::int FROM public.course_progress cp WHERE cp.course_id = c.id),
      'quizAvg', (SELECT round(avg(a.percent))::int FROM public.quiz_attempts a JOIN public.quizzes z ON z.id = a.quiz_id
                  WHERE z.course_id = c.id AND a.status = 'completed')
    ) ORDER BY c.title), '[]'::jsonb) INTO v_per_course FROM public.courses c;
  SELECT coalesce(jsonb_agg(jsonb_build_object('date', d.day, 'lessons', d.lessons, 'quizzes', d.quizzes) ORDER BY d.day), '[]'::jsonb)
    INTO v_activity
  FROM (
    SELECT to_char(g.day::date, 'YYYY-MM-DD') AS day,
      (SELECT count(*)::int FROM public.learning_activity a WHERE a.kind = 'lesson_completed' AND a.occurred_at::date = g.day) AS lessons,
      (SELECT count(*)::int FROM public.learning_activity a WHERE a.kind = 'quiz_submitted' AND a.occurred_at::date = g.day) AS quizzes
    FROM generate_series(current_date - 13, current_date, interval '1 day') AS g(day)
  ) d;
  SELECT count(*)::int, round(avg(percent))::int, count(*) FILTER (WHERE passed)::int
    INTO v_attempts, v_avg, v_passed
  FROM public.quiz_attempts WHERE status = 'completed';
  RETURN jsonb_build_object(
    'perCourse', v_per_course, 'activity', v_activity,
    'quizzes', jsonb_build_object('attempts', v_attempts, 'avgPercent', v_avg,
      'passRate', CASE WHEN v_attempts > 0 THEN round(v_passed * 100.0 / v_attempts) ELSE NULL END)
  );
END; $$;

DROP POLICY IF EXISTS p_blocks_read ON public.lesson_blocks;
CREATE POLICY p_blocks_read ON public.lesson_blocks FOR SELECT USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.lessons l
    JOIN public.course_modules m ON m.id = l.module_id
    JOIN public.courses c ON c.id = m.course_id
    WHERE l.id = lesson_id AND c.published AND (l.preview OR EXISTS (
      SELECT 1 FROM public.enrollments e WHERE e.profile_id = auth.uid() AND e.course_id = c.id
    ))
  )
);

-- ---------------------------------------------------------------------------
-- Execute grants: authenticated only; admin checks are inside the functions.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.api_quiz_intro(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_start(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_save(uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_submit(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_result(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_quiz_state(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_publish_course(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_restore_course(text, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_save_quiz_questions(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_studio_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_studio_students() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_studio_analytics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_quiz_intro(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_start(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_save(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_submit(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_result(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_quiz_state(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_publish_course(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_restore_course(text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_save_quiz_questions(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_studio_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_studio_students() TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_studio_analytics() TO authenticated;

-- ---------------------------------------------------------------------------
-- Production write abuse controls (DB-enforced; direct PostgREST cannot bypass)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_limit_quiz_attempts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_admin() THEN RETURN NEW; END IF;
  IF (SELECT count(*) FROM public.quiz_attempts
      WHERE profile_id = NEW.profile_id AND started_at > now() - interval '1 minute') >= 10 THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_rate_quiz_attempts ON public.quiz_attempts;
CREATE TRIGGER trg_rate_quiz_attempts BEFORE INSERT ON public.quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_quiz_attempts();

CREATE OR REPLACE FUNCTION public.api_limit_bookmarks()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM public.course_bookmarks
      WHERE profile_id = NEW.profile_id AND created_at > now() - interval '1 minute') >= 60 THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_rate_bookmarks ON public.course_bookmarks;
CREATE TRIGGER trg_rate_bookmarks BEFORE INSERT ON public.course_bookmarks
  FOR EACH ROW EXECUTE FUNCTION public.api_limit_bookmarks();


-- ── FILE: 04_web_hardening.sql ────────────────────────────────────────────────────────
-- BEÜN Academy Web — production security hardening & mobile parity delta (2026-12-01)
-- 100% additive and idempotent; safe to run on hosted Supabase and local PGlite rehearsals.
-- Addresses W0-SEC-DEVOPS (#6) and W0-DB-ARCH (#8) P0/P1/P2 findings.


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



-- ── FILE: 05_mobile_quiz_bridges.sql ────────────────────────────────────────────────────────
-- 0014_quiz_mobile_bridges.sql
-- Mobile quiz bridges over the shared quiz schema (additive, no new tables).
-- Apply AFTER the four web migrations (202611300001..202612010002) are deployed.
--
-- 1) api_quiz_detail  — pre-start quiz view for enrolled learners (no answer keys).
-- 2) api_quiz_receipt_by_client — replay a verified receipt by clientAttemptId.
--
-- Both are SECURITY DEFINER and revoke EXECUTE from PUBLIC/anon.

-- ---------------------------------------------------------------------------
-- 1) api_quiz_detail
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_detail(p_quiz text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz record;
  v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT z.*, c.published INTO v_quiz
  FROM public.quizzes z
  JOIN public.courses c ON c.id = z.course_id
  WHERE z.id = p_quiz;

  IF v_quiz.id IS NULL THEN RAISE EXCEPTION 'QUIZ_NOT_FOUND'; END IF;
  IF NOT v_quiz.published AND NOT public.is_admin() THEN RAISE EXCEPTION 'QUIZ_NOT_AVAILABLE'; END IF;
  IF NOT public.is_admin() AND NOT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = v_uid AND e.course_id = v_quiz.course_id
  ) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'quizId', q.quiz_id,
      'type', q.type,
      'prompt', q.prompt,
      'payload', coalesce(q.payload_json, '{}'::jsonb),
      'points', q.points,
      'position', q.position,
      'options', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', o.id, 'label', o.label, 'position', o.position
          ) ORDER BY o.position), '[]'::jsonb)
        FROM public.answer_options o
        WHERE o.question_id = q.id
      )
    ) ORDER BY q.position), '[]'::jsonb)
    INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = p_quiz;

  RETURN jsonb_build_object(
    'id', v_quiz.id,
    'lessonId', v_quiz.lesson_id,
    'courseId', v_quiz.course_id,
    'title', v_quiz.title,
    'description', coalesce(v_quiz.description, ''),
    'quizVersion', v_quiz.quiz_version,
    'questionCount', coalesce(jsonb_array_length(v_questions), 0),
    'timeLimitSeconds', v_quiz.time_limit_seconds,
    'passPercent', v_quiz.pass_percent,
    'xpReward', coalesce(v_quiz.xp_reward, 0),
    'position', coalesce(v_quiz.position, 0),
    'questions', v_questions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_quiz_detail(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_quiz_detail(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) api_quiz_receipt_by_client
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_quiz_receipt_by_client(p_client_attempt text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_client_attempt IS NULL OR length(trim(p_client_attempt)) = 0 THEN
    RAISE EXCEPTION 'CLIENT_ATTEMPT_REQUIRED';
  END IF;

  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt
  ORDER BY started_at DESC
  LIMIT 1;

  IF v_attempt.id IS NULL OR v_attempt.status <> 'completed' THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id,
    'clientAttemptId', v_attempt.client_attempt_id,
    'quizId', v_attempt.quiz_id,
    'quizVersion', v_attempt.quiz_version,
    'result', public.api_quiz_result(v_attempt.id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_quiz_receipt_by_client(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_quiz_receipt_by_client(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Verification (run manually after apply; expected: rows below)
--   select public.api_quiz_detail('quiz-beun-python-m1');  -- as enrolled learner
--   select public.api_quiz_receipt_by_client('non-existent'); -- null
-- ---------------------------------------------------------------------------


-- ── FILE: 06_mobile_missing_domains.sql ────────────────────────────────────────────────────────
-- 0015_mobile_missing_domains.sql
-- Additive schema + RPCs for the domains the shared contract marks MISSING:
-- practice attempts, course final assessment, completion policy, mini projects,
-- learning paths, content reports.
--
-- This file is a mobile proposal for the shared backend owner: review, dry-run on an
-- isolated Postgres/PGlite instance, then apply AFTER the four web migrations and 0014.
-- It never drops or rewrites existing objects and reuses shared tables (quizzes,
-- questions, answer_options, courses, course_modules, lessons, profiles, enrollments).

-- ---------------------------------------------------------------------------
-- 0) Shared helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_enrolled(p_course text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.enrollments e
    WHERE e.profile_id = auth.uid() AND e.course_id = p_course
  );
$$;
REVOKE ALL ON FUNCTION public.is_enrolled(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_enrolled(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 1) Completion policy columns (additive)
-- ---------------------------------------------------------------------------
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS requires_projects boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requires_final boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_quiz_percent int NOT NULL DEFAULT 0
    CHECK (min_quiz_percent BETWEEN 0 AND 100);

-- ---------------------------------------------------------------------------
-- 2) Course final assessment
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.course_finals (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  pass_percent int NOT NULL DEFAULT 70 CHECK (pass_percent BETWEEN 0 AND 100),
  time_limit_seconds int CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id)
);

CREATE TABLE IF NOT EXISTS public.final_questions (
  id text PRIMARY KEY,
  final_id text NOT NULL REFERENCES public.course_finals(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('single','multiple','boolean','fill','ordering','matching','image')),
  prompt text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  points int NOT NULL DEFAULT 10 CHECK (points > 0),
  position int NOT NULL CHECK (position > 0),
  UNIQUE (final_id, position)
);

CREATE TABLE IF NOT EXISTS public.final_answer_options (
  id text PRIMARY KEY,
  question_id text NOT NULL REFERENCES public.final_questions(id) ON DELETE CASCADE,
  label text NOT NULL,
  is_correct boolean NOT NULL DEFAULT false,
  match_key text,
  position int NOT NULL CHECK (position > 0),
  UNIQUE (question_id, position)
);
REVOKE ALL ON public.final_answer_options FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.final_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  final_id text NOT NULL REFERENCES public.course_finals(id) ON DELETE CASCADE,
  final_version int NOT NULL DEFAULT 1,
  client_attempt_id text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  score int NOT NULL DEFAULT 0,
  max_score int NOT NULL DEFAULT 0,
  percent int NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  passed boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, client_attempt_id)
);

CREATE TABLE IF NOT EXISTS public.final_answers (
  attempt_id uuid NOT NULL REFERENCES public.final_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.final_questions(id) ON DELETE CASCADE,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_correct boolean NOT NULL DEFAULT false,
  points_awarded int NOT NULL DEFAULT 0,
  PRIMARY KEY (attempt_id, question_id)
);

ALTER TABLE public.course_finals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.final_answers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_finals_read ON public.course_finals;
CREATE POLICY p_finals_read ON public.course_finals FOR SELECT USING (
  public.is_admin() OR (
    published AND EXISTS (
      SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.published AND public.is_enrolled(c.id)
    )
  )
);
DROP POLICY IF EXISTS p_final_questions_read ON public.final_questions;
CREATE POLICY p_final_questions_read ON public.final_questions FOR SELECT USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.course_finals f WHERE f.id = final_id AND f.published AND public.is_enrolled(f.course_id)
  )
);
DROP POLICY IF EXISTS p_finals_admin_all ON public.course_finals;
CREATE POLICY p_finals_admin_all ON public.course_finals FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_final_questions_admin_all ON public.final_questions;
CREATE POLICY p_final_questions_admin_all ON public.final_questions FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_final_answer_options_admin_all ON public.final_answer_options;
CREATE POLICY p_final_answer_options_admin_all ON public.final_answer_options FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_answer_options TO authenticated;

DROP POLICY IF EXISTS p_final_attempts_owner ON public.final_attempts;
CREATE POLICY p_final_attempts_owner ON public.final_attempts FOR ALL TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid())
  WITH CHECK (public.is_admin() OR profile_id = auth.uid());
DROP POLICY IF EXISTS p_final_answers_owner ON public.final_answers;
CREATE POLICY p_final_answers_owner ON public.final_answers FOR ALL TO authenticated
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.final_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ))
  WITH CHECK (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.final_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ));

-- Grading reuses api_score_question; answer options never leave the server before submit.
CREATE OR REPLACE FUNCTION public.api_final_intro(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_final record; v_last jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  SELECT jsonb_build_object('percent', a.percent, 'passed', a.passed, 'completedAt', a.completed_at)
    INTO v_last FROM public.final_attempts a
    WHERE a.profile_id = auth.uid() AND a.final_id = v_final.id AND a.status = 'completed'
    ORDER BY a.completed_at DESC LIMIT 1;
  RETURN jsonb_build_object(
    'id', v_final.id, 'courseId', v_final.course_id, 'title', v_final.title,
    'description', v_final.description, 'version', v_final.version,
    'passPercent', v_final.pass_percent, 'timeLimitSeconds', v_final.time_limit_seconds,
    'questionCount', (SELECT count(*)::int FROM public.final_questions q WHERE q.final_id = v_final.id),
    'lastAttempt', v_last
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_start(p_course text, p_client_attempt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_final record; v_attempt record; v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  IF p_client_attempt IS NULL OR length(trim(p_client_attempt)) = 0 THEN RAISE EXCEPTION 'CLIENT_ATTEMPT_REQUIRED'; END IF;

  SELECT * INTO v_attempt FROM public.final_attempts
    WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt;
  IF v_attempt.id IS NULL THEN
    INSERT INTO public.final_attempts (profile_id, course_id, final_id, final_version, client_attempt_id)
    VALUES (v_uid, p_course, v_final.id, v_final.version, p_client_attempt)
    RETURNING * INTO v_attempt;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'type', q.type, 'prompt', q.prompt, 'points', q.points, 'position', q.position,
      'payload', coalesce(q.payload_json, '{}'::jsonb),
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
                  FROM public.final_answer_options o WHERE o.question_id = q.id)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.final_questions q WHERE q.final_id = v_final.id;

  RETURN jsonb_build_object('attemptId', v_attempt.id, 'finalId', v_final.id, 'status', v_attempt.status,
    'startedAt', v_attempt.started_at, 'questions', v_questions);
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_attempt record; v_final record; q record; v_options jsonb;
  v_response jsonb; v_out jsonb; v_score int := 0; v_max int := 0; v_percent int; v_passed boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.final_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN RETURN public.api_final_result(p_attempt); END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE id = v_attempt.final_id;

  FOR q IN SELECT * FROM public.final_questions WHERE final_id = v_attempt.final_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
      FROM public.final_answer_options o WHERE o.question_id = q.id;
    SELECT response_json INTO v_response FROM public.final_answers WHERE attempt_id = p_attempt AND question_id = q.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    IF p_answers IS NOT NULL AND p_answers ? q.id THEN v_response := p_answers->q.id; END IF;
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    INSERT INTO public.final_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, q.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::int)
    ON CONFLICT (attempt_id, question_id) DO UPDATE
      SET response_json = EXCLUDED.response_json, is_correct = EXCLUDED.is_correct, points_awarded = EXCLUDED.points_awarded;
    v_score := v_score + (v_out->>'awarded')::int;
    v_max := v_max + q.points;
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max) END;
  v_passed := v_percent >= v_final.pass_percent;
  UPDATE public.final_attempts SET status = 'completed', score = v_score, max_score = v_max,
    percent = v_percent, passed = v_passed, completed_at = now()
    WHERE id = p_attempt AND status = 'in_progress';
  PERFORM public.api_sync_course_completion(v_attempt.course_id);
  RETURN public.api_final_result(p_attempt);
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_result(p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_attempt record; v_final record; q record; v_options jsonb;
  v_response jsonb; v_out jsonb; v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.final_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status <> 'completed' THEN RAISE EXCEPTION 'ATTEMPT_INCOMPLETE'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE id = v_attempt.final_id;

  FOR q IN SELECT * FROM public.final_questions WHERE final_id = v_attempt.final_id ORDER BY position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
      FROM public.final_answer_options o WHERE o.question_id = q.id;
    SELECT response_json INTO v_response FROM public.final_answers WHERE attempt_id = p_attempt AND question_id = q.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id, 'type', q.type, 'prompt', q.prompt, 'points', q.points,
      'pointsAwarded', (v_out->>'awarded')::int, 'isCorrect', (v_out->>'correct')::boolean,
      'response', v_response, 'correctAnswer', v_out->'correctAnswer', 'explanation', q.explanation,
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'isCorrect', o.is_correct) ORDER BY o.position), '[]'::jsonb)
                  FROM public.final_answer_options o WHERE o.question_id = q.id),
      'payload', q.payload_json
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id, 'finalId', v_final.id, 'courseId', v_attempt.course_id,
    'title', v_final.title, 'score', v_attempt.score, 'maxScore', v_attempt.max_score,
    'percent', v_attempt.percent, 'passPercent', v_final.pass_percent, 'passed', v_attempt.passed,
    'completedAt', v_attempt.completed_at, 'review', v_review
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_detail(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_final record; v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_final FROM public.course_finals WHERE course_id = p_course;
  IF v_final.id IS NULL OR (NOT v_final.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'FINAL_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'finalId', q.final_id, 'type', q.type, 'prompt', q.prompt,
      'payload', coalesce(q.payload_json, '{}'::jsonb), 'points', q.points, 'position', q.position,
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
                  FROM public.final_answer_options o WHERE o.question_id = q.id)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.final_questions q WHERE q.final_id = v_final.id;

  RETURN jsonb_build_object(
    'id', v_final.id, 'courseId', v_final.course_id, 'title', v_final.title,
    'description', v_final.description, 'version', v_final.version,
    'passPercent', v_final.pass_percent, 'timeLimitSeconds', v_final.time_limit_seconds,
    'questionCount', coalesce(jsonb_array_length(v_questions), 0), 'questions', v_questions
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_final_receipt_by_client(p_course text, p_client_attempt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_attempt record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.final_attempts
   WHERE profile_id = v_uid AND course_id = p_course AND client_attempt_id = p_client_attempt
   ORDER BY started_at DESC LIMIT 1;
  IF v_attempt.id IS NULL OR v_attempt.status <> 'completed' THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'attemptId', v_attempt.id, 'clientAttemptId', v_attempt.client_attempt_id,
    'courseId', v_attempt.course_id, 'finalId', v_attempt.final_id,
    'result', public.api_final_result(v_attempt.id)
  );
END; $$;

REVOKE ALL ON FUNCTION public.api_final_detail(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_receipt_by_client(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_final_detail(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_receipt_by_client(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.api_final_intro(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_start(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_submit(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_final_result(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_final_intro(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_start(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_submit(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_final_result(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3) Practice attempts (never affect graded results or completion)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.practice_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  source_attempt_id uuid REFERENCES public.quiz_attempts(id) ON DELETE SET NULL,
  client_attempt_id text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  score int NOT NULL DEFAULT 0,
  max_score int NOT NULL DEFAULT 0,
  percent int NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (profile_id, client_attempt_id)
);

CREATE TABLE IF NOT EXISTS public.practice_answers (
  attempt_id uuid NOT NULL REFERENCES public.practice_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_correct boolean NOT NULL DEFAULT false,
  points_awarded int NOT NULL DEFAULT 0,
  PRIMARY KEY (attempt_id, question_id)
);

ALTER TABLE public.practice_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_answers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_practice_owner ON public.practice_attempts;
CREATE POLICY p_practice_owner ON public.practice_attempts FOR ALL TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid())
  WITH CHECK (public.is_admin() OR profile_id = auth.uid());
DROP POLICY IF EXISTS p_practice_answers_owner ON public.practice_answers;
CREATE POLICY p_practice_answers_owner ON public.practice_answers FOR ALL TO authenticated
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.practice_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ))
  WITH CHECK (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.practice_attempts a WHERE a.id = attempt_id AND a.profile_id = auth.uid()
  ));

CREATE OR REPLACE FUNCTION public.api_practice_start(p_quiz text, p_source_attempt uuid, p_client_attempt text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_source record; v_attempt record; v_questions jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_source FROM public.quiz_attempts
    WHERE id = p_source_attempt AND profile_id = v_uid AND status = 'completed';
  IF v_source.id IS NULL THEN RAISE EXCEPTION 'SOURCE_ATTEMPT_NOT_FOUND'; END IF;
  IF v_source.quiz_id <> p_quiz THEN RAISE EXCEPTION 'QUIZ_MISMATCH'; END IF;

  SELECT * INTO v_attempt FROM public.practice_attempts
    WHERE profile_id = v_uid AND client_attempt_id = p_client_attempt;
  IF v_attempt.id IS NULL THEN
    INSERT INTO public.practice_attempts (profile_id, quiz_id, source_attempt_id, client_attempt_id)
    VALUES (v_uid, p_quiz, p_source_attempt, p_client_attempt)
    RETURNING * INTO v_attempt;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'type', q.type, 'prompt', q.prompt, 'points', q.points, 'position', q.position,
      'payload', coalesce(q.payload_json, '{}'::jsonb),
      'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position) ORDER BY o.position), '[]'::jsonb)
                  FROM public.answer_options o WHERE o.question_id = q.id)
    ) ORDER BY q.position), '[]'::jsonb) INTO v_questions
  FROM public.questions q
  WHERE q.quiz_id = p_quiz AND EXISTS (
    SELECT 1 FROM public.quiz_answers a
    WHERE a.attempt_id = p_source_attempt AND a.question_id = q.id AND a.is_correct = false
  );

  RETURN jsonb_build_object('attemptId', v_attempt.id, 'quizId', p_quiz, 'questions', v_questions);
END; $$;

CREATE OR REPLACE FUNCTION public.api_practice_submit(p_attempt uuid, p_answers jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_attempt record; q record; v_options jsonb; v_response jsonb;
  v_out jsonb; v_score int := 0; v_max int := 0; v_percent int; v_review jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_attempt FROM public.practice_attempts WHERE id = p_attempt AND profile_id = v_uid;
  IF v_attempt.id IS NULL THEN RAISE EXCEPTION 'ATTEMPT_NOT_FOUND'; END IF;
  IF v_attempt.status = 'completed' THEN RETURN jsonb_build_object('attemptId', p_attempt, 'status', 'completed'); END IF;

  FOR q IN SELECT pq.* FROM public.questions pq
           WHERE pq.quiz_id = v_attempt.quiz_id AND EXISTS (
             SELECT 1 FROM public.quiz_answers a
             WHERE a.attempt_id = v_attempt.source_attempt_id AND a.question_id = pq.id AND a.is_correct = false
           ) ORDER BY pq.position LOOP
    SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.position), '[]'::jsonb) INTO v_options
      FROM public.answer_options o WHERE o.question_id = q.id;
    v_response := coalesce(p_answers->q.id, '{}'::jsonb);
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    INSERT INTO public.practice_answers (attempt_id, question_id, response_json, is_correct, points_awarded)
    VALUES (p_attempt, q.id, v_response, (v_out->>'correct')::boolean, (v_out->>'awarded')::int)
    ON CONFLICT (attempt_id, question_id) DO UPDATE
      SET response_json = EXCLUDED.response_json, is_correct = EXCLUDED.is_correct, points_awarded = EXCLUDED.points_awarded;
    v_score := v_score + (v_out->>'awarded')::int;
    v_max := v_max + q.points;
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id, 'isCorrect', (v_out->>'correct')::boolean,
      'pointsAwarded', (v_out->>'awarded')::int, 'points', q.points, 'explanation', q.explanation
    ));
  END LOOP;

  v_percent := CASE WHEN v_max = 0 THEN 0 ELSE round(v_score * 100.0 / v_max) END;
  UPDATE public.practice_attempts SET status = 'completed', score = v_score, max_score = v_max,
    percent = v_percent, completed_at = now() WHERE id = p_attempt AND status = 'in_progress';

  -- Practice intentionally never touches lesson_progress, course_progress or xp.
  RETURN jsonb_build_object('attemptId', p_attempt, 'status', 'completed', 'score', v_score,
    'maxScore', v_max, 'percent', v_percent, 'review', v_review);
END; $$;

REVOKE ALL ON FUNCTION public.api_practice_start(text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_practice_submit(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_practice_start(text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.api_practice_submit(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4) Completion policy sync
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_course_completion(p_course text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_course record; v_lessons int; v_done int; v_quizzes int;
  v_quiz_ok int; v_projects_required int; v_projects_done int; v_final_required boolean; v_final_passed boolean;
  v_completed boolean; v_min int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_course FROM public.courses WHERE id = p_course;
  IF v_course.id IS NULL THEN RAISE EXCEPTION 'COURSE_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(p_course) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;

  SELECT count(*)::int INTO v_lessons FROM public.lessons l
    JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course;
  SELECT count(*)::int INTO v_done FROM public.lesson_progress lp
    WHERE lp.profile_id = v_uid AND lp.course_id = p_course AND lp.status = 'completed';

  SELECT count(*)::int INTO v_quizzes FROM public.quizzes z
    WHERE z.course_id = p_course AND z.lesson_id IS NOT NULL;
  v_min := coalesce(v_course.min_quiz_percent, 0);
  SELECT count(*)::int INTO v_quiz_ok FROM (
    SELECT DISTINCT ON (a.quiz_id) a.quiz_id, a.percent
    FROM public.quiz_attempts a
    JOIN public.quizzes z ON z.id = a.quiz_id
    WHERE a.profile_id = v_uid AND z.course_id = p_course AND a.status = 'completed'
    ORDER BY a.quiz_id, a.completed_at DESC
  ) latest WHERE latest.percent >= v_min;

  SELECT count(*)::int INTO v_projects_required FROM public.mini_projects p
    WHERE p.course_id = p_course AND p.published;
  SELECT count(*)::int INTO v_projects_done FROM public.mini_project_progress pp
    JOIN public.mini_projects p ON p.id = pp.project_id
    WHERE pp.profile_id = v_uid AND p.course_id = p_course AND pp.completed_at IS NOT NULL;

  v_final_required := coalesce(v_course.requires_final, false);
  v_final_passed := false;
  IF v_final_required THEN
    SELECT EXISTS (
      SELECT 1 FROM public.final_attempts fa
      WHERE fa.profile_id = v_uid AND fa.course_id = p_course AND fa.status = 'completed' AND fa.passed
    ) INTO v_final_passed;
  END IF;

  v_completed := v_lessons > 0 AND v_done >= v_lessons
    AND (v_quizzes = 0 OR v_quiz_ok >= v_quizzes)
    AND (NOT coalesce(v_course.requires_projects, false) OR v_projects_done >= v_projects_required)
    AND (NOT v_final_required OR v_final_passed);

  RETURN jsonb_build_object(
    'completed', v_completed, 'lessons', v_lessons, 'completedLessons', v_done,
    'quizzes', v_quizzes, 'passedQuizzes', v_quiz_ok, 'minQuizPercent', v_min,
    'requiresProjects', coalesce(v_course.requires_projects, false),
    'projectsRequired', v_projects_required, 'projectsCompleted', v_projects_done,
    'requiresFinal', v_final_required, 'finalPassed', v_final_passed
  );
END; $$;

CREATE OR REPLACE FUNCTION public.api_sync_course_completion(p_course text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_state jsonb; v_total int; v_done int;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  v_state := public.api_course_completion(p_course);
  v_total := coalesce((v_state->>'lessons')::int, 0);
  v_done := coalesce((v_state->>'completedLessons')::int, 0);
  INSERT INTO public.course_progress (profile_id, course_id, percent, completed_lessons, total_lessons,
    completed_modules, total_modules, last_activity_at, completed_at)
  VALUES (v_uid, p_course,
    CASE WHEN v_total = 0 THEN 0 ELSE round(v_done * 100.0 / v_total) END, v_done, v_total,
    0, (SELECT count(*)::int FROM public.course_modules m WHERE m.course_id = p_course), now(),
    CASE WHEN (v_state->>'completed')::boolean THEN now() ELSE NULL END)
  ON CONFLICT (profile_id, course_id) DO UPDATE SET
    percent = EXCLUDED.percent, completed_lessons = EXCLUDED.completed_lessons,
    total_lessons = EXCLUDED.total_lessons, last_activity_at = now(),
    completed_at = COALESCE(public.course_progress.completed_at, EXCLUDED.completed_at);
  RETURN (v_state->>'completed')::boolean;
END; $$;

REVOKE ALL ON FUNCTION public.api_course_completion(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.api_sync_course_completion(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_course_completion(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5) Mini projects
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mini_projects (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner','intermediate','advanced')),
  estimated_minutes int NOT NULL DEFAULT 30 CHECK (estimated_minutes >= 0),
  goals_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  requirements_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  steps_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  starter_code text NOT NULL DEFAULT '',
  starter_language text NOT NULL DEFAULT 'python',
  hints_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_output text NOT NULL DEFAULT '',
  solution_code text NOT NULL DEFAULT '',
  solution_language text NOT NULL DEFAULT 'python',
  checklist_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mini_project_progress (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.mini_projects(id) ON DELETE CASCADE,
  checked_indexes int[] NOT NULL DEFAULT '{}',
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, project_id)
);

ALTER TABLE public.mini_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mini_project_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_projects_read ON public.mini_projects;
CREATE POLICY p_projects_read ON public.mini_projects FOR SELECT USING (
  public.is_admin() OR (published AND public.is_enrolled(course_id))
);
DROP POLICY IF EXISTS p_projects_write ON public.mini_projects;
CREATE POLICY p_projects_write ON public.mini_projects FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_project_progress_owner ON public.mini_project_progress;
CREATE POLICY p_project_progress_owner ON public.mini_project_progress FOR ALL TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid())
  WITH CHECK (public.is_admin() OR profile_id = auth.uid());

CREATE OR REPLACE FUNCTION public.api_project_progress(p_project text, p_checked int[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_project record; v_items int; v_valid int[]; v_completed boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_project FROM public.mini_projects WHERE id = p_project;
  IF v_project.id IS NULL OR (NOT v_project.published AND NOT public.is_admin()) THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  IF NOT public.is_admin() AND NOT public.is_enrolled(v_project.course_id) THEN RAISE EXCEPTION 'ENROLLMENT_REQUIRED'; END IF;
  v_items := coalesce(jsonb_array_length(v_project.checklist_json), 0);
  SELECT coalesce(array_agg(DISTINCT i), '{}') INTO v_valid
    FROM unnest(coalesce(p_checked, '{}')) i WHERE i >= 0 AND i < v_items;
  v_completed := v_items > 0 AND coalesce(array_length(v_valid, 1), 0) >= v_items;

  INSERT INTO public.mini_project_progress (profile_id, project_id, checked_indexes, completed_at, updated_at)
  VALUES (v_uid, p_project, coalesce(v_valid, '{}'), CASE WHEN v_completed THEN now() ELSE NULL END, now())
  ON CONFLICT (profile_id, project_id) DO UPDATE SET
    checked_indexes = EXCLUDED.checked_indexes,
    completed_at = CASE WHEN EXCLUDED.completed_at IS NOT NULL THEN EXCLUDED.completed_at ELSE public.mini_project_progress.completed_at END,
    updated_at = now();

  PERFORM public.api_sync_course_completion(v_project.course_id);
  RETURN jsonb_build_object('completed', v_completed, 'checked', coalesce(v_valid, '{}'), 'items', v_items);
END; $$;
REVOKE ALL ON FUNCTION public.api_project_progress(text, int[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_project_progress(text, int[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6) Learning paths
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.learning_paths (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'beginner' CHECK (level IN ('beginner','intermediate','advanced')),
  published boolean NOT NULL DEFAULT false,
  position int NOT NULL DEFAULT 0,
  estimated_minutes int NOT NULL DEFAULT 0 CHECK (estimated_minutes >= 0),
  purpose text,
  audience text,
  prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_steps text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.learning_path_courses (
  path_id text NOT NULL REFERENCES public.learning_paths(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  position int NOT NULL DEFAULT 0,
  PRIMARY KEY (path_id, course_id)
);

ALTER TABLE public.learning_paths ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_path_courses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_paths_read ON public.learning_paths;
CREATE POLICY p_paths_read ON public.learning_paths FOR SELECT USING (public.is_admin() OR published);
DROP POLICY IF EXISTS p_paths_write ON public.learning_paths;
CREATE POLICY p_paths_write ON public.learning_paths FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS p_path_courses_read ON public.learning_path_courses;
CREATE POLICY p_path_courses_read ON public.learning_path_courses FOR SELECT USING (
  public.is_admin() OR EXISTS (SELECT 1 FROM public.learning_paths lp WHERE lp.id = path_id AND lp.published)
);
DROP POLICY IF EXISTS p_path_courses_write ON public.learning_path_courses;
CREATE POLICY p_path_courses_write ON public.learning_path_courses FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 7) Content error reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category text NOT NULL,
  message text NOT NULL CHECK (char_length(message) BETWEEN 5 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  resolution_note text,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  quiz_id text REFERENCES public.quizzes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_reports_insert ON public.content_reports;
CREATE POLICY p_reports_insert ON public.content_reports FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid());
DROP POLICY IF EXISTS p_reports_read ON public.content_reports;
CREATE POLICY p_reports_read ON public.content_reports FOR SELECT TO authenticated
  USING (public.is_admin() OR profile_id = auth.uid());
DROP POLICY IF EXISTS p_reports_admin_update ON public.content_reports;
CREATE POLICY p_reports_admin_update ON public.content_reports FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 7b) Table privileges (RLS restricts rows; grants let the roles reach the table)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_finals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_questions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_answer_options TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_attempts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.final_answers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.practice_attempts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.practice_answers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mini_projects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mini_project_progress TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.learning_paths TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.learning_path_courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.content_reports TO authenticated;

-- Answer-key tables stay RLS-gated to admins; the grants above never expose rows to learners.
REVOKE ALL ON public.final_answer_options FROM PUBLIC, anon;

-- ---------------------------------------------------------------------------
-- 8) Admin studio reads for the new domains
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_studio_missing_domains()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  RETURN jsonb_build_object(
    'finals', (SELECT count(*)::int FROM public.course_finals),
    'practiceAttempts', (SELECT count(*)::int FROM public.practice_attempts),
    'projects', (SELECT count(*)::int FROM public.mini_projects),
    'paths', (SELECT count(*)::int FROM public.learning_paths),
    'reportsOpen', (SELECT count(*)::int FROM public.content_reports WHERE status = 'open')
  );
END; $$;
REVOKE ALL ON FUNCTION public.api_studio_missing_domains() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_studio_missing_domains() TO authenticated;

-- ---------------------------------------------------------------------------
-- Verification (manual):
--   select public.api_course_completion('course-beun-python-101');
--   select public.api_final_intro('course-beun-python-101');
--   select public.api_studio_missing_domains();
-- ---------------------------------------------------------------------------


COMMIT;

-- ══════════════════════════════════════════════════════════════════════════════
-- Kurulum tamamlandi. Simdi VERIFY_COMPLETE.sql calistirin.
-- Migration history: SQL Editor uygulamasi schema_migrations'a yazmaz.
-- MIGRATION_HISTORY_GUIDE.md prosedurunu izleyin (repair YOK).
-- ══════════════════════════════════════════════════════════════════════════════
