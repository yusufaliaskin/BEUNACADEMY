-- 0053_least_privilege_execute.sql
-- Hosted verification on 2026-12-12 found 25 public routines still executable by
-- anon because they were created without a PUBLIC revoke (0035/0037 families:
-- admin_*, is_admin_uuid, is_content_manager, can_edit_*, instructor_course_stats,
-- api_score_question/api_empty_answer, tr_*), plus every SECURITY DEFINER helper
-- added by the unapplied 0037-0048 batch. Admin RPCs check is_admin() internally,
-- but PUBLIC EXECUTE on server-authority helpers (is_admin_uuid, can_edit_*) is an
-- unnecessary probing surface and violates least privilege.
--
-- This migration only changes privileges and policy role scope. No table, column,
-- function body, RLS qual or stored row is modified.

begin;

-- ---------------------------------------------------------------------------
-- 1) Client-callable or RLS/Storage-dependent routines: PUBLIC/anon revoked,
--    authenticated kept. RLS policies and the security_invoker catalog view
--    execute these as the calling role, so authenticated needs EXECUTE.
-- ---------------------------------------------------------------------------
do $$
declare
  v_names text[] := array[
    'is_admin','is_admin_uuid','is_content_manager','is_course_owner','is_course_instructor',
    'is_enrolled','has_active_account',
    'can_edit_course','can_edit_module','can_edit_lesson','can_edit_quiz','can_edit_question',
    'can_edit_final','can_edit_final_question','can_edit_project',
    'course_enrollment_count','instructor_course_stats','tr_normalize_text','tr_sort_key',
    'can_access_course_media','can_upload_course_cover',
    'admin_assign_course_instructor','admin_assign_course_owner','admin_cancel_instructor_invitation',
    'admin_create_instructor_invitation','admin_list_instructors','admin_list_users',
    'admin_promote_instructor','admin_remove_course_instructor','admin_review_course',
    'admin_revoke_instructor','admin_set_account_status','admin_update_instructor_profile',
    'admin_user_detail','accept_instructor_invitation','admin_begin_instructor_invitation_delivery',
    'api_publish_course','api_save_quiz_questions','api_studio_quiz_detail',
    'api_save_lesson_blocks','api_get_or_create_course_revision_draft','api_get_course_revision',
    'api_save_course_revision_draft','api_submit_course_revision_draft','api_review_course_revision',
    'api_list_course_revision_reviews','api_reorder_course_modules','api_reorder_module_lessons',
    'api_publish_course_revision','api_start_lesson','api_quiz_detail','api_quiz_receipt_by_client'
  ];
  v_missing text;
  r record;
begin
  select string_agg(n, ', ') into v_missing
  from unnest(v_names) as n
  where not exists (
    select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname = n
  );
  if v_missing is not null then
    raise exception '0053 expected public routines missing: %', v_missing using errcode = '42883';
  end if;

  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname = any (v_names)
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end;
$$;

-- Service-only invitation delivery completer (0037 already grants service_role).
revoke all on function public.finish_instructor_invitation_delivery(uuid,uuid,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.finish_instructor_invitation_delivery(uuid,uuid,uuid,uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2) Internal-only routines (triggers, grading helpers, revision snapshots,
--    trigger-side maintenance): no client role may execute them.
-- ---------------------------------------------------------------------------
do $$
declare
  v_names text[] := array[
    'api_score_question','api_empty_answer',
    'guard_course_publish','guard_course_history','guard_curriculum_edit',
    'guard_revision_learner_references','guard_linked_course_media','guard_course_media_reference',
    'guard_profile_role','handle_new_user','enforce_published_legal_document_immutable',
    'capture_course_review_snapshot','course_revision_publish_guard_active','course_revision_array_without',
    'course_revision_live_quiz_content','course_revision_snapshot_quiz_content',
    'course_revision_live_final_content','course_revision_snapshot_final_content',
    'bump_direct_lesson_blocks_version','bump_lesson_blocks_version'
  ];
  -- 0012_lesson_video_versions.sql is local-only and excluded from hosted; revoke if present
  -- (e.g. local replay), without failing when 0012 is absent on hosted.
  v_optional_0012 text[] := array[
    'guard_lesson_video_version_immutable','register_verified_lesson_video_version'
  ];
  v_missing text;
  r record;
begin
  select string_agg(n, ', ') into v_missing
  from unnest(v_names) as n
  where not exists (
    select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname = n
  );
  if v_missing is not null then
    raise exception '0053 expected internal routines missing: %', v_missing using errcode = '42883';
  end if;

  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname = any (v_names || v_optional_0012)
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) app_private keeps its schema USAGE for the security_invoker views; the
--    maintenance routines were already revoked by v14f. No change here.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 4) Scope PUBLIC-role policies to authenticated so no policy can force an anon
--    caller to resolve a definer helper. The courses qual keeps its meaning and
--    uses a scalar-subquery auth.uid() for initplan caching.
-- ---------------------------------------------------------------------------
drop policy if exists courses_read_scope on public.courses;
create policy courses_read_scope on public.courses
  for select to authenticated
  using (published or public.can_edit_course(id, (select auth.uid())));

drop policy if exists p_answer_options_admin on public.answer_options;
create policy p_answer_options_admin on public.answer_options
  for select to authenticated
  using (public.is_admin());

drop policy if exists p_audit_admin on public.audit_logs;
create policy p_audit_admin on public.audit_logs
  for select to authenticated
  using (public.is_admin());

drop policy if exists p_receipts_self on public.quiz_receipts;
create policy p_receipts_self on public.quiz_receipts
  for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_admin());

drop policy if exists beun_admin_write_covers on storage.objects;
create policy beun_admin_write_covers on storage.objects
  for all to authenticated
  using (bucket_id = any (array['course-covers','lesson-images','avatars']) and public.is_admin())
  with check (bucket_id = any (array['course-covers','lesson-images','avatars']) and public.is_admin());

commit;
