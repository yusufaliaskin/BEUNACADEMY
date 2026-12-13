-- 0049: Reconcile learning_paths schema drift between 0001 and 0015.
--
-- Migration 0001 created learning_paths with (objectives_json, completion_json)
-- but WITHOUT (subtitle, level, position, estimated_minutes, purpose, audience,
-- prerequisites_json, skills_json, next_steps). Migration 0015 used CREATE TABLE
-- IF NOT EXISTS so its richer columns were silently skipped.
--
-- The src/ code (SupabaseLearningPathsRepository) queries these 0015 columns
-- and also uses path_id on learning_path_courses (0001 named it learning_path_id).
--
-- This additive migration brings the 0001-created tables in line with what the
-- code expects. Safe to replay: all operations are IF NOT EXISTS / IF EXISTS.

-- 1. Add missing columns to learning_paths.
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS subtitle text NOT NULL DEFAULT '';
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS level text NOT NULL DEFAULT 'beginner';
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS position int NOT NULL DEFAULT 0;
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS estimated_minutes int NOT NULL DEFAULT 0;
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS purpose text;
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS audience text;
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS prerequisites_json jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS skills_json jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.learning_paths ADD COLUMN IF NOT EXISTS next_steps text;

-- 2. Add a CHECK constraint on level (idempotent via DO block).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'learning_paths_level_check'
  ) THEN
    ALTER TABLE public.learning_paths
      ADD CONSTRAINT learning_paths_level_check
      CHECK (level IN ('beginner', 'intermediate', 'advanced'));
  END IF;
END $$;

-- 3. Add estimated_minutes non-negative check (idempotent).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'learning_paths_estimated_minutes_check'
  ) THEN
    ALTER TABLE public.learning_paths
      ADD CONSTRAINT learning_paths_estimated_minutes_check
      CHECK (estimated_minutes >= 0);
  END IF;
END $$;

-- 4. Rename learning_path_id → path_id on learning_path_courses if the old name exists.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'learning_path_courses'
      AND column_name = 'learning_path_id'
  ) THEN
    -- Drop the old PK constraint that references learning_path_id.
    ALTER TABLE public.learning_path_courses DROP CONSTRAINT IF EXISTS learning_path_courses_pkey;
    -- Drop the FK constraint.
    ALTER TABLE public.learning_path_courses DROP CONSTRAINT IF EXISTS learning_path_courses_learning_path_id_fkey;
    -- Rename the column.
    ALTER TABLE public.learning_path_courses RENAME COLUMN learning_path_id TO path_id;
    -- Re-create the PK and FK with the new column name.
    ALTER TABLE public.learning_path_courses ADD PRIMARY KEY (path_id, course_id);
    ALTER TABLE public.learning_path_courses
      ADD CONSTRAINT learning_path_courses_path_id_fkey
      FOREIGN KEY (path_id) REFERENCES public.learning_paths(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 5. Ensure RLS is enabled (idempotent).
ALTER TABLE public.learning_paths ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_path_courses ENABLE ROW LEVEL SECURITY;

-- 6. Read policies (idempotent via DROP IF EXISTS + CREATE).
DROP POLICY IF EXISTS p_paths_read ON public.learning_paths;
CREATE POLICY p_paths_read ON public.learning_paths FOR SELECT TO authenticated USING (
  public.is_admin() OR published = true
);

DROP POLICY IF EXISTS p_paths_write ON public.learning_paths;
CREATE POLICY p_paths_write ON public.learning_paths FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS p_path_courses_read ON public.learning_path_courses;
CREATE POLICY p_path_courses_read ON public.learning_path_courses FOR SELECT TO authenticated USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.learning_paths lp
    WHERE lp.id = learning_path_courses.path_id AND lp.published = true
  )
);

DROP POLICY IF EXISTS p_path_courses_write ON public.learning_path_courses;
CREATE POLICY p_path_courses_write ON public.learning_path_courses FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 7. Grant authenticated read access.
GRANT SELECT ON public.learning_paths TO authenticated;
GRANT SELECT ON public.learning_path_courses TO authenticated;
