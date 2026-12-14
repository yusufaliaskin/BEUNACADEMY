-- 0054_fk_indexes_role_tables.sql
-- The fresh-install audit (2026-12-12) found six foreign keys added by the
-- unapplied 0035/0037/0038 batch without a covering index. All six are on
-- admin/audit/review lookups (audit actor, reviewer, inviter, assigner), so the
-- write pattern is low-volume but every lookup is a sequential scan today.
-- Additive only; partial indexes skip the common NULL case.
-- V19-64 pre-apply correction (2026-12-14, A03/W1.5): all six statements became
-- CREATE INDEX IF NOT EXISTS. Applied NOWHERE before the edit, proven read-only:
-- hosted ledger still 30 rows / max 20261206132044, pg_indexes held 0/6 names
-- (P5 probe + W1.5 re-run), and every local hit for these names is a
-- declaration in the file inventory, not an apply record. This therefore
-- corrects a never-executed file rather than rewriting history; consequence:
-- the frozen atomic-preview bundle digest changes (re-derive with
-- scripts/db/prepare-atomic-preview.cjs). A retry after a mid-file failure can
-- no longer raise 42P07 or leave the batch wedged at step 19.

create index if not exists course_assignments_assigned_by_idx on public.course_assignments (assigned_by)
  where assigned_by is not null;
create index if not exists courses_reviewed_by_idx on public.courses (reviewed_by)
  where reviewed_by is not null;
create index if not exists audit_events_actor_id_idx on public.audit_events (actor_id)
  where actor_id is not null;
create index if not exists instructor_invitations_invited_by_idx on public.instructor_invitations (invited_by)
  where invited_by is not null;
create index if not exists instructor_invitations_accepted_profile_id_idx on public.instructor_invitations (accepted_profile_id)
  where accepted_profile_id is not null;
create index if not exists course_revisions_reviewed_by_idx on public.course_revisions (reviewed_by)
  where reviewed_by is not null;
