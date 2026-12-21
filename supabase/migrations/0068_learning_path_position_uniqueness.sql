-- 0068_learning_path_position_uniqueness.sql — deterministic learning-path ordering (A03).
--
-- DEFECT (proven read-only against hosted, 2026-12):
--   public.api_save_learning_path_v2 (hosted version applied via 0063) INSERTs into
--   public.learning_paths WITHOUT the `position` column:
--     0063_db1_atomic_contracts_and_cas.sql:694-704 and :716-726 list the inserted columns
--     (id, slug, title, subtitle, description, level, published, purpose, audience,
--      prerequisites_json, skills_json, next_steps, updated_at) and omit `position`.
--   public.learning_paths.position is `integer NOT NULL DEFAULT 0` (hosted catalog probe), so
--   EVERY learning path created through the studio RPC lands on position = 0.
--   The mobile client orders the published learning-path catalog by that column
--   (src/features/learning/data/supabaseStudentExtras.ts:70-71, and the studio list at
--   src/features/studio/data/supabaseStudioRepository.ts:292-293) and resolves the "next course"
--   inside a path by it (src/features/assessment/data/supabaseAssessmentExtrasRepository.ts:
--   483-497). With every admin-created path sharing position = 0 the catalog order and the
--   NextCourse pick are non-deterministic (Postgres may return tied rows in any order).
--   public.learning_path_courses has the same structural gap: it carries a `position` column
--   with NO unique constraint, unlike course_modules / lessons / lesson_blocks, which all pin
--   UNIQUE(parent_id, position) and are therefore order-deterministic.
--
-- Fix (additive, idempotent, no destructive statement):
--   1. Normalize pre-existing duplicate positions deterministically. Both blocks are guarded:
--      they rewrite a row ONLY when a duplicate actually exists, and they renumber in a stable
--      (position, created_at, id) / (path_id, position, course_id) order. On the current hosted
--      state (2 paths at position 1 and 2; per-path course positions already distinct) both
--      blocks are a proven no-op.
--   2. UNIQUE (position) on public.learning_paths and UNIQUE (path_id, position) on
--      public.learning_path_courses — the same ordering-uniqueness invariant the curriculum
--      tables already carry.
--   3. A BEFORE INSERT trigger assigns the next free position when the incoming position is
--      unset (<= 0), so the RPC's omitted column can no longer produce a 0 tie. The assignment
--      takes a transaction-scoped advisory lock, so concurrent admin saves are serialized and
--      cannot compute the same next value. An explicitly supplied positive position is kept
--      verbatim; a duplicate one is refused by the unique index instead of silently duplicated.
--   The trigger reads learning_paths as SECURITY DEFINER so the "next position" is computed over
--   ALL rows (RLS would otherwise hide unpublished paths from a non-admin caller).
--
-- HELD FOR OWNER APPROVAL — DO NOT APPLY TO HOSTED WITHOUT EXPLICIT APPROVAL (staged batch key
-- 20261214090008, apply via the rollout batch step, never `supabase db push` under this name).
--
-- ROLLBACK (additive inverse):
--   DROP TRIGGER IF EXISTS trg_learning_paths_assign_position ON public.learning_paths;
--   DROP FUNCTION IF EXISTS public.assign_learning_path_position();
--   DROP INDEX IF EXISTS public.ux_learning_paths_position;
--   DROP INDEX IF EXISTS public.ux_learning_path_courses_path_position;
--   The step-1 normalization is the only data write; if it ever ran, restore the previous
--   positions from the pre-migration snapshot (it is a no-op on the current hosted state).

BEGIN;

-- 1) Normalize duplicate positions (guarded: no-op unless a duplicate exists).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.learning_paths GROUP BY position HAVING count(*) > 1) THEN
    WITH ordered AS (
      SELECT id, row_number() OVER (ORDER BY position, created_at, id) AS rn
      FROM public.learning_paths
    )
    UPDATE public.learning_paths lp
    SET position = ordered.rn
    FROM ordered
    WHERE ordered.id = lp.id AND lp.position IS DISTINCT FROM ordered.rn;
    RAISE NOTICE '0068: renumbered duplicate learning_paths positions';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.learning_path_courses
    GROUP BY path_id, position HAVING count(*) > 1
  ) THEN
    WITH ordered AS (
      SELECT path_id, course_id,
             row_number() OVER (PARTITION BY path_id ORDER BY position, course_id) AS rn
      FROM public.learning_path_courses
    )
    UPDATE public.learning_path_courses lpc
    SET position = ordered.rn
    FROM ordered
    WHERE ordered.path_id = lpc.path_id
      AND ordered.course_id = lpc.course_id
      AND lpc.position IS DISTINCT FROM ordered.rn;
    RAISE NOTICE '0068: renumbered duplicate learning_path_courses positions';
  END IF;
END $$;

-- 2) Ordering uniqueness (same invariant as course_modules / lessons / lesson_blocks).
CREATE UNIQUE INDEX IF NOT EXISTS ux_learning_paths_position
  ON public.learning_paths (position);

CREATE UNIQUE INDEX IF NOT EXISTS ux_learning_path_courses_path_position
  ON public.learning_path_courses (path_id, position);

-- 3) Assign the next free position when the writer omits it (the RPC defect).
CREATE OR REPLACE FUNCTION public.assign_learning_path_position()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_next integer;
BEGIN
  IF NEW.position IS NOT NULL AND NEW.position > 0 THEN
    RETURN NEW;
  END IF;

  -- Serialize concurrent position assignment for the whole table.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('beun:learning_paths:position', 0)
  );

  SELECT coalesce(max(lp.position), 0) + 1 INTO v_next FROM public.learning_paths lp;
  NEW.position := v_next;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_learning_path_position() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_learning_paths_assign_position ON public.learning_paths;
CREATE TRIGGER trg_learning_paths_assign_position
  BEFORE INSERT ON public.learning_paths
  FOR EACH ROW EXECUTE FUNCTION public.assign_learning_path_position();

COMMIT;
