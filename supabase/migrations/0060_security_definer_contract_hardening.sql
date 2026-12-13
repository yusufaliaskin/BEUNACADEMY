-- 0060_security_definer_contract_hardening.sql
-- V13 least-privilege hardening pass over SECURITY DEFINER routines, contract-by-
-- contract against real callers. Evidence (read-only, 2026-12-12/13):
--   hosted-2026-12-13/22-definer-auth.json  81 public SD routines, ALL already pin
--     search_path (paths: 'public', 'public, auth', 'public, pg_temp',
--     'app_private, public, pg_temp'); 61 are authenticated-executable.
--   hosted-2026-12-13/23-caller-map.json + 24-policies-quals.json + web-repo grep
--     (scripts/db/analyze-definer-hardening.cjs -> contract-table.json):
--     11/61 are referenced by hosted RLS policy expressions (must keep EXECUTE);
--     49/61 have mobile src/ or QA-script callers; web repo callers overlap.
--     Exactly ONE routine has zero callers anywhere: admin_assign_course_owner
--     (defined by 0035, superseded in practice by admin_assign_course_instructor).
-- This migration is additive and idempotent:
--   1) A catalog-guarded search_path pin sweep. It is a verified NO-OP on the
--      current hosted catalog and on the fully replayed local chain (0 unpinned SD
--      routines exist in either), and it closes any future or drifted gap.
--   2) Revokes the one orphan routine from authenticated (0053 keeps the rest of
--      the admin family authenticated-executable for Studio use; this narrows the
--      single dead surface). Anon/PUBLIC were already revoked by 0053.
-- Deliberately left unchanged (see supabase/ROLLOUT_MANIFEST.md "SD retention"):
--   * No security_invoker conversions: the api_*/revision privacy contracts depend
--     on definer reads of columns/rows that RLS denies authenticated (answer keys,
--     draft snapshots); conversion changes semantics and needs hosted-verified
--     rollout, which is out of scope for an approved-batch-free wave.
--   * The 11 policy-referenced helpers (is_admin*, can_edit_*, course_enrollment_count,
--     has_active_account, tr_* guards) stay SECURITY DEFINER to avoid RLS recursion.
-- Rollback (hosted, single statement per routine):
--   grant execute on function public.admin_assign_course_owner(text, uuid) to authenticated;

begin;

-- ---------------------------------------------------------------------------
-- 1) search_path pin sweep for any SECURITY DEFINER routine lacking a pinned
--    search_path (defense-in-depth; no-op today per 22-definer-auth capture).
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_path text;
begin
  for r in
    select p.oid::regprocedure as sig, n.nspname as ns
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app_private')
       and p.prosecdef
       and not exists (
         select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c
          where c like 'search_path=%')
  loop
    v_path := case when r.ns = 'app_private'
                   then 'app_private, public, pg_temp'
                   else 'public, pg_temp' end;
    execute format('alter function %s set search_path = %L', r.sig, v_path);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Orphan privilege removal: admin_assign_course_owner has zero callers in
--    mobile src/, QA scripts, the web repo, RLS policies and function bodies.
--    Guarded by catalog existence so it is a no-op where 0035 is absent.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'admin_assign_course_owner'
  loop
    execute format('revoke all on function %s from authenticated', r.sig);
  end loop;
end $$;

commit;
