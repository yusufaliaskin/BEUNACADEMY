-- 20261213130000_reconcile_0035_role_architecture.sql
-- Guarded, idempotent reconciliation for migration 0035 (role architecture,
-- instructor workspaces). The 2026-12-12/13 read-only hosted captures prove all
-- 0035 objects (3 tables, 28 functions, 38 policies, less course_media_update which
-- the approved batch retires via 0039 = 37 in the guard list) exist hosted while
-- supabase_migrations.schema_migrations has NO row for version '0035'.
-- This migration records that history row so future CLI local/remote diffs stop
-- misclassifying 0035. It creates no schema objects and drops nothing:
--   * If every guarded object exists -> ledger row inserted ON CONFLICT DO NOTHING.
--   * If ANY guarded object is missing -> RAISE (batch aborts, fail-closed) so a
--     partial 0035 state is reviewed manually instead of silently re-applied.
--   * If supabase_migrations.schema_migrations is absent (non-Supabase replay env,
--     e.g. the PGlite harness) -> notice only; guards still run.
-- Preflight (read-only, already executed 2026-12-13, see
-- artifacts/verification/hosted-migration-manifest/queries/25-0035-preflight.sql
-- and hosted-2026-12-12 captures): expect tables_present=3, functions_present=28,
-- ledger_rows_0035=0 before apply and =1 after.
-- Rollback (hosted, after approval): delete the two rows this file owns and the
-- reconciliation row itself; no schema was touched:
--   delete from supabase_migrations.schema_migrations
--    where version in ('0035', '20261213130000');

begin;

do $$
declare
  v_tables text[] := array['course_assignments','audit_events','instructor_invitations'];
  v_functions text[] := array[
    'handle_new_user','is_admin_uuid','is_admin','is_content_manager','is_course_instructor',
    'is_course_owner','can_edit_course','can_edit_module','can_edit_lesson','can_edit_quiz',
    'can_edit_question','can_edit_final','can_edit_final_question','can_edit_project',
    'guard_course_publish','admin_promote_instructor','admin_revoke_instructor',
    'admin_set_account_status','admin_assign_course_owner','instructor_submit_review',
    'admin_review_course','admin_list_instructors','admin_update_instructor_profile',
    'admin_assign_course_instructor','admin_remove_course_instructor','admin_list_users',
    'admin_user_detail','instructor_course_stats'];
  v_policies text[] := array[
    'answer_options_admin_write','answer_options_owner_write','audit_events_admin_read',
    'categories_admin_write','course_assignments_admin_all','course_assignments_instructor_read',
    'course_media_delete','course_media_read','course_media_write',
    'course_modules_admin_write','course_modules_owner_write','courses_admin_write',
    'courses_owner_write','courses_read_scope','instructor_invitations_admin_all',
    'learning_path_courses_admin_write','learning_paths_admin_write','lesson_assets_admin_write',
    'lesson_assets_owner_write','lesson_blocks_admin_write','lesson_blocks_owner_write',
    'lessons_admin_write','lessons_owner_write','p_final_answer_options_owner_write',
    'p_final_questions_owner_read','p_final_questions_owner_write','p_finals_owner_read',
    'p_finals_owner_write','p_projects_admin_write','p_projects_owner_read',
    'p_projects_owner_write','questions_admin_write','questions_owner_read',
    'questions_owner_write','quizzes_admin_write','quizzes_owner_read','quizzes_owner_write'];
  v_missing text;
begin
  select string_agg(t, ', ') into v_missing
    from unnest(v_tables) t where to_regclass('public.' || t) is null;
  if v_missing is not null then
    raise exception '0035 reconcile aborted: missing tables: %', v_missing using errcode = 'P0001';
  end if;

  select string_agg(f, ', ') into v_missing
    from unnest(v_functions) f
    where not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = f);
  if v_missing is not null then
    raise exception '0035 reconcile aborted: missing functions: %', v_missing using errcode = 'P0001';
  end if;

  select string_agg(x, ', ') into v_missing
    from unnest(v_policies) x
    where not exists (
      select 1 from pg_policies pol
      where pol.schemaname in ('public', 'storage') and pol.policyname = x);
  if v_missing is not null then
    raise exception '0035 reconcile aborted: missing policies: %', v_missing using errcode = 'P0001';
  end if;

  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice '0035 reconcile: ledger table absent (replay environment); objects verified, no ledger write';
  else
    insert into supabase_migrations.schema_migrations (version, name)
    values ('0035', 'role_architecture_instructor_workspaces')
    on conflict (version) do nothing;
    raise notice '0035 reconcile: ledger row recorded';
  end if;
end $$;

commit;
