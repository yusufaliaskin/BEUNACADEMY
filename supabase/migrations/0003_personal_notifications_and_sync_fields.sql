-- 0003_personal_notifications_and_sync_fields.sql
-- Beun Academy — Personal Data, Calendar, Notifications, Devices, Downloads & Idempotency

BEGIN;

-- ---------------------------------------------------------------------------
-- Personal Workspace (revision, tombstone deleted_at, operation_id, tz)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saved_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('course', 'lesson')),
  item_id text NOT NULL,
  bookmarked boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  operation_id text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, item_type, item_id)
);

CREATE TABLE IF NOT EXISTS public.learning_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  body text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  operation_id text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.learning_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  notes text,
  course_id text REFERENCES public.courses(id) ON DELETE SET NULL,
  lesson_id text REFERENCES public.lessons(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  tz text NOT NULL DEFAULT 'Europe/Istanbul',
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'completed', 'cancelled')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  operation_id text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Notifications, Search History, Contact, Devices, Downloads & Idempotency
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  kind text NOT NULL DEFAULT 'system',
  screen_route text CHECK (
    screen_route IS NULL
    OR (
      screen_route LIKE '/%'
      AND screen_route NOT LIKE '/\\%'
      AND screen_route NOT LIKE '//%'
    )
  ),
  read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  query text NOT NULL,
  result_count integer NOT NULL DEFAULT 0 CHECK (result_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  push_token text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, push_token)
);

CREATE TABLE IF NOT EXISTS public.content_downloads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  lesson_id text NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.lesson_assets(id) ON DELETE CASCADE,
  content_version integer NOT NULL DEFAULT 1 CHECK (content_version >= 1),
  checksum text,
  bytes bigint CHECK (bytes IS NULL OR bytes >= 0),
  status text NOT NULL DEFAULT 'entitled'
    CHECK (status IN ('entitled', 'downloaded', 'stale', 'revoked')),
  downloaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, asset_id)
);

CREATE TABLE IF NOT EXISTS public.operation_idempotency (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  operation_id text NOT NULL,
  operation_kind text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed', 'failed')),
  response_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, operation_id)
);

-- ---------------------------------------------------------------------------
-- Personal & System Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_saved_items_profile_item
  ON public.saved_items (profile_id, item_type, item_id);

CREATE INDEX IF NOT EXISTS idx_learning_notes_profile_lesson
  ON public.learning_notes (profile_id, lesson_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_learning_events_profile_starts
  ON public.learning_events (profile_id, starts_at)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_profile_read
  ON public.notifications (profile_id, read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_search_history_profile_created
  ON public.search_history (profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_devices_profile
  ON public.user_devices (profile_id, active);

CREATE INDEX IF NOT EXISTS idx_content_downloads_profile_course
  ON public.content_downloads (profile_id, course_id);

CREATE INDEX IF NOT EXISTS idx_operation_idempotency_profile_op
  ON public.operation_idempotency (profile_id, operation_id);

COMMIT;
