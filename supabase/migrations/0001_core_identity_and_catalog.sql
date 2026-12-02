-- 0001_core_identity_and_catalog.sql
-- Beun Academy — Core Identity, Turkish Normalization & Additive Catalog Schema
-- Compatible with PostgreSQL 15/16, Supabase, and @electric-sql/pglite

BEGIN;

-- Note: gen_random_uuid() and sha256() are built-in pg_catalog functions in PostgreSQL 13+.

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Turkish (tr-TR) NFC case-folding helper: İ -> i, I -> ı
CREATE OR REPLACE FUNCTION public.tr_normalize_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT regexp_replace(
    btrim(
      lower(
        translate(
          normalize(p_text, NFC),
          U&'\0130I',
          U&'i\0131'
        )
      )
    ),
    '\s+',
    ' ',
    'g'
  );
$$;

-- ---------------------------------------------------------------------------
-- Identity & Preferences
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  username text UNIQUE,
  avatar_id text,
  avatar_url text,
  bio text,
  role text NOT NULL DEFAULT 'user'
    CHECK (role IN ('user', 'creator', 'moderator', 'admin')),
  onboarding_completed boolean NOT NULL DEFAULT false,
  onboarding_step integer NOT NULL DEFAULT 0 CHECK (onboarding_step >= 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_preferences (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme_preference text NOT NULL DEFAULT 'system'
    CHECK (theme_preference IN ('system', 'light', 'dark')),
  language text NOT NULL DEFAULT 'tr',
  tz text NOT NULL DEFAULT 'Europe/Istanbul',
  daily_goal_minutes integer NOT NULL DEFAULT 15
    CHECK (daily_goal_minutes BETWEEN 5 AND 480),
  level text,
  interests_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  reminder_time text,
  reminders_enabled boolean NOT NULL DEFAULT false,
  notify_course_updates boolean NOT NULL DEFAULT true,
  notify_achievements boolean NOT NULL DEFAULT true,
  notify_missions boolean NOT NULL DEFAULT true,
  notify_weekly_summary boolean NOT NULL DEFAULT true,
  reduce_motion boolean NOT NULL DEFAULT false,
  font_scale numeric(4, 2) NOT NULL DEFAULT 1.00
    CHECK (font_scale BETWEEN 0.75 AND 2.00),
  high_contrast boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Catalog & Curriculum (text PKs for AXON Academy Web additive parity)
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
  difficulty text NOT NULL DEFAULT 'beginner'
    CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  language text NOT NULL DEFAULT 'tr',
  estimated_minutes integer CHECK (estimated_minutes IS NULL OR estimated_minutes >= 0),
  outcomes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_audience text,
  instructor_name text,
  instructor_title text,
  published boolean NOT NULL DEFAULT false,
  content_version integer NOT NULL DEFAULT 1 CHECK (content_version >= 1),
  search_vector tsvector,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.courses_sync_search_vector()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.search_vector := to_tsvector(
    'simple',
    coalesce(public.tr_normalize_text(NEW.title), '') || ' ' ||
    coalesce(public.tr_normalize_text(NEW.subtitle), '') || ' ' ||
    coalesce(public.tr_normalize_text(NEW.description), '') || ' ' ||
    coalesce(public.tr_normalize_text(NEW.skills_json::text), '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_courses_search_vector ON public.courses;
CREATE TRIGGER trg_courses_search_vector
  BEFORE INSERT OR UPDATE OF title, subtitle, description, skills_json
  ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.courses_sync_search_vector();

CREATE TABLE IF NOT EXISTS public.learning_paths (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  objectives_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  completion_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.learning_path_courses (
  learning_path_id text NOT NULL REFERENCES public.learning_paths(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (learning_path_id, course_id)
);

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
  type text NOT NULL DEFAULT 'reading'
    CHECK (type IN ('reading', 'video', 'quiz', 'practice')),
  estimated_minutes integer CHECK (estimated_minutes IS NULL OR estimated_minutes >= 0),
  objective text,
  blocks_version integer NOT NULL DEFAULT 1 CHECK (blocks_version >= 1),
  completion_rule text NOT NULL DEFAULT 'view'
    CHECK (completion_rule IN ('view', 'quiz_pass')),
  preview boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  xp_reward integer NOT NULL DEFAULT 10 CHECK (xp_reward >= 0),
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
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Catalog Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_categories_position
  ON public.categories (position);

CREATE INDEX IF NOT EXISTS idx_courses_published_category_created
  ON public.courses (published, category_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_courses_published_difficulty
  ON public.courses (published, difficulty);

CREATE INDEX IF NOT EXISTS idx_courses_search_vector_gin
  ON public.courses USING gin (search_vector)
  WITH (fastupdate = off);

CREATE INDEX IF NOT EXISTS idx_course_modules_course_pos
  ON public.course_modules (course_id, position);

CREATE INDEX IF NOT EXISTS idx_lessons_module_pos
  ON public.lessons (module_id, position);

CREATE INDEX IF NOT EXISTS idx_lesson_blocks_lesson_pos
  ON public.lesson_blocks (lesson_id, position);

CREATE INDEX IF NOT EXISTS idx_lesson_assets_lesson
  ON public.lesson_assets (lesson_id);

COMMIT;
