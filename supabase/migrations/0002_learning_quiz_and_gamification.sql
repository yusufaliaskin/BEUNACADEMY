-- 0002_learning_quiz_and_gamification.sql
-- Beun Academy — 7-Type Quiz Schema, Verified Receipts, Learning Progress & Gamification

BEGIN;

-- ---------------------------------------------------------------------------
-- Quiz & Assessment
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
  xp_reward integer NOT NULL DEFAULT 25 CHECK (xp_reward >= 0),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.questions (
  id text PRIMARY KEY,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (
    type IN (
      'single',
      'multiple',
      'boolean',
      'fill',
      'ordering',
      'matching',
      'image',
      'multi',
      'truefalse'
    )
  ),
  prompt text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  points integer NOT NULL DEFAULT 10 CHECK (points > 0),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quiz_id, position)
);

-- Private answer keys (revoked from anon, RLS admin/manager-only for authenticated)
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
  request_hash text,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed', 'abandoned')),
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
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS public.quiz_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL UNIQUE REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  quiz_id text NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  quiz_version integer NOT NULL CHECK (quiz_version >= 1),
  client_attempt_id text NOT NULL,
  request_hash text NOT NULL,
  score integer NOT NULL CHECK (score >= 0),
  max_score integer NOT NULL CHECK (max_score >= 0),
  percent integer NOT NULL CHECK (percent BETWEEN 0 AND 100),
  pass_percent integer NOT NULL CHECK (pass_percent BETWEEN 0 AND 100),
  passed boolean NOT NULL,
  xp_awarded integer NOT NULL DEFAULT 0 CHECK (xp_awarded >= 0),
  lesson_completed boolean NOT NULL DEFAULT false,
  outcomes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  verified_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, client_attempt_id)
);

-- ---------------------------------------------------------------------------
-- Learning Progress & Enrollments
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  operation_id text,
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
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'in_progress', 'completed')),
  progress_percent integer NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  position_seconds integer NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  operation_id text,
  started_at timestamptz,
  completed_at timestamptz,
  last_position_json jsonb,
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
-- Gamification (Server-Authoritative Ledger & Derived State)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.xp_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  reason text,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, event_key)
);

CREATE TABLE IF NOT EXISTS public.user_levels (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  total_xp integer NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
  title text NOT NULL DEFAULT 'Başlangıç',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.missions (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  type text NOT NULL,
  target integer NOT NULL CHECK (target > 0),
  xp_reward integer NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  icon text,
  active boolean NOT NULL DEFAULT true,
  period text NOT NULL DEFAULT 'daily' CHECK (period IN ('daily', 'weekly')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mission_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mission_id text NOT NULL REFERENCES public.missions(id) ON DELETE CASCADE,
  progress integer NOT NULL DEFAULT 0 CHECK (progress >= 0),
  completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, mission_id)
);

CREATE TABLE IF NOT EXISTS public.achievements (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  icon text,
  condition_type text NOT NULL,
  condition_target integer NOT NULL CHECK (condition_target > 0),
  xp_reward integer NOT NULL DEFAULT 0 CHECK (xp_reward >= 0),
  tier text NOT NULL DEFAULT 'bronze',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  achievement_id text NOT NULL REFERENCES public.achievements(id) ON DELETE CASCADE,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS public.streak_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  day date NOT NULL,
  minutes integer NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  lessons_completed integer NOT NULL DEFAULT 0 CHECK (lessons_completed >= 0),
  xp_earned integer NOT NULL DEFAULT 0 CHECK (xp_earned >= 0),
  goal_met boolean NOT NULL DEFAULT false,
  tz text NOT NULL DEFAULT 'Europe/Istanbul',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, day)
);

CREATE TABLE IF NOT EXISTS public.learning_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  type text NOT NULL,
  minutes integer NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  day date NOT NULL,
  tz text NOT NULL DEFAULT 'Europe/Istanbul',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Learning, Quiz & Gamification Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_quizzes_course_pos
  ON public.quizzes (course_id, position);

CREATE INDEX IF NOT EXISTS idx_quizzes_lesson
  ON public.quizzes (lesson_id);

CREATE INDEX IF NOT EXISTS idx_questions_quiz_pos
  ON public.questions (quiz_id, position);

CREATE INDEX IF NOT EXISTS idx_answer_options_question_pos
  ON public.answer_options (question_id, position);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_profile_quiz
  ON public.quiz_attempts (profile_id, quiz_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_quiz_receipts_profile_attempt
  ON public.quiz_receipts (profile_id, client_attempt_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_profile_enrolled
  ON public.enrollments (profile_id, enrolled_at DESC);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_profile_course
  ON public.lesson_progress (profile_id, course_id);

CREATE INDEX IF NOT EXISTS idx_course_progress_profile_course
  ON public.course_progress (profile_id, course_id);

CREATE INDEX IF NOT EXISTS idx_xp_transactions_profile_created
  ON public.xp_transactions (profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mission_progress_profile
  ON public.mission_progress (profile_id, mission_id);

CREATE INDEX IF NOT EXISTS idx_user_achievements_profile
  ON public.user_achievements (profile_id, unlocked_at DESC);

CREATE INDEX IF NOT EXISTS idx_streak_days_profile_day
  ON public.streak_days (profile_id, day DESC);

CREATE INDEX IF NOT EXISTS idx_learning_activity_profile_day
  ON public.learning_activity (profile_id, day DESC);

COMMIT;
