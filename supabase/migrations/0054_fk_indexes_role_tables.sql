-- 0054_fk_indexes_role_tables.sql
-- The fresh-install audit (2026-12-12) found six foreign keys added by the
-- unapplied 0035/0037/0038 batch without a covering index. All six are on
-- admin/audit/review lookups (audit actor, reviewer, inviter, assigner), so the
-- write pattern is low-volume but every lookup is a sequential scan today.
-- Additive only; partial indexes skip the common NULL case.

create index course_assignments_assigned_by_idx on public.course_assignments (assigned_by)
  where assigned_by is not null;
create index courses_reviewed_by_idx on public.courses (reviewed_by)
  where reviewed_by is not null;
create index audit_events_actor_id_idx on public.audit_events (actor_id)
  where actor_id is not null;
create index instructor_invitations_invited_by_idx on public.instructor_invitations (invited_by)
  where invited_by is not null;
create index instructor_invitations_accepted_profile_id_idx on public.instructor_invitations (accepted_profile_id)
  where accepted_profile_id is not null;
create index course_revisions_reviewed_by_idx on public.course_revisions (reviewed_by)
  where reviewed_by is not null;
