-- 20261213150000_hosted_only_parity_backfill.sql
-- Hosted-only parity backfill (V13-A03-5). Independent QA replayed the committed
-- mobile+web migration chain and diffed it against the live hosted catalog:
-- several objects exist hosted but in NO committed migration of either repo.
-- Every definition below was re-measured READ-ONLY against the live catalog via
-- MCP execute_sql on 2026-12-13 (not from the day-old captures) and is reproduced
-- verbatim. The file is fully idempotent: applied to CURRENT hosted state it is a
-- verified no-op (every creation is name-guarded; the RPC is CREATE OR REPLACE of
-- the identical live definition; grants match the measured live ACL).
--
-- Scope decisions (measured, this task):
--  * api_set_course_like(text,boolean): live-only (zero hits in both repos'
--    migrations). Live state: SECURITY DEFINER, search_path='public','pg_temp',
--    ACL {postgres=X, authenticated=X} (anon has no execute). Created 2026-12-13
--    with pg_get_functiondef output verbatim.
--  * course_likes_own_read / _insert / _delete: live-only policies on
--    public.course_likes (zero grep hits). The course_likes TABLE itself is also
--    hosted-only web v13 DDL (BACKEND.md records this), so it is guard-created
--    with its measured columns, FKs, PK, index, RLS-on state and grants; on
--    hosted the table exists and the whole block skips.
--  * p_projects_write_insert/update/delete (QA names) DO NOT EXIST hosted; the
--    live policies are named p_projects_write_ins / _upd / _del on
--    public.mini_projects (authenticated, is_admin()). The measured short names
--    are backfilled; the QA long names are dropped from scope.
--  * active_courses: DOES NOT EXIST hosted (to_regclass null; live views are
--    exactly {course_like_counts, v_course_catalog}) and appears in no repo
--    migration. DROPPED from the drift list — nothing to backfill.
--  * trg_profiles_role_guard vs trg_profiles_guard_role: live has ONLY
--    trg_profiles_role_guard (web 202611300001_web_core.sql:481). The chain name
--    trg_profiles_guard_role is introduced by PENDING mobile 0037:51-53, which
--    intentionally drops the web-named trigger ("consolidate them"). This file
--    creates NO trigger: adding the web name back would stack two BEFORE-UPDATE
--    role guards. The 0037 rename of the live trigger is reported to the batch
--    owner as an explicit approval item; no DROP TRIGGER appears here.
--  * storage.objects.course_media_update and all objects of pending 0037-0060 are
--    out of scope by task definition.
--
-- Rollback (hosted; approval-gated, drop only what this file created — on today's
-- hosted state it created nothing): delete the ledger row for version
-- '20261213150000'; any future non-hosted replay rollback would drop the RPC, the
-- six policies and (if this file created them) the course_likes table and the course_like_counts
-- view — see
-- HOSTED_LEDGER_MAP notes; no destructive statement is embedded.

begin;

-- 1) hosted-only table: guard-created exactly as measured live (skip on hosted)
do $$
begin
  if to_regclass('public.course_likes') is null then
    create table public.course_likes (
      user_id uuid not null references auth.users(id) on delete cascade,
      course_id text not null references public.courses(id) on delete cascade,
      created_at timestamptz not null default now(),
      primary key (user_id, course_id)
    );
    alter table public.course_likes enable row level security;
    create index if not exists course_likes_course_id_idx
      on public.course_likes using btree (course_id);
    revoke all on public.course_likes from anon;
    grant select on public.course_likes to authenticated;
    raise notice 'parity backfill: created public.course_likes (hosted-only table)';
  end if;
end $$;

-- 2) hosted-only RPC: identical to live pg_get_functiondef (no-op replace hosted)
create or replace function public.api_set_course_like(p_course_id text, p_liked boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  total bigint;
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not exists (select 1 from public.courses where id = p_course_id and published = true) then
    raise exception 'COURSE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_liked then
    insert into public.course_likes (user_id, course_id) values (uid, p_course_id)
    on conflict (user_id, course_id) do nothing;
  else
    delete from public.course_likes where user_id = uid and course_id = p_course_id;
  end if;
  select count(*) into total from public.course_likes where course_id = p_course_id;
  return jsonb_build_object('liked', p_liked, 'likeCount', total);
end;
$function$;

-- privileges as measured live (authenticated only); idempotent grant/revoke
revoke execute on function public.api_set_course_like(text, boolean) from public, anon;
grant execute on function public.api_set_course_like(text, boolean) to authenticated;

-- 3) hosted-only policies: name-guarded creation with captured quals
do $$
declare
  r record;
begin
  if to_regclass('public.course_likes') is null then
    raise notice 'parity backfill: course_likes absent; skipping like policies';
    return;
  end if;
  for r in
    select * from (values
      ('course_likes_own_read', 'public.course_likes',
       'create policy course_likes_own_read on public.course_likes as permissive for select to authenticated using (user_id = ( SELECT auth.uid() AS uid))'),
      ('course_likes_own_insert', 'public.course_likes',
       'create policy course_likes_own_insert on public.course_likes as permissive for insert to authenticated with check (user_id = ( SELECT auth.uid() AS uid))'),
      ('course_likes_own_delete', 'public.course_likes',
       'create policy course_likes_own_delete on public.course_likes as permissive for delete to authenticated using (user_id = ( SELECT auth.uid() AS uid))')
    ) as t(name, tbl, ddl)
  loop
    if not exists (select 1 from pg_policies pol
                   where pol.schemaname = 'public'
                     and pol.tablename = substring(r.tbl from 8)
                     and pol.policyname = r.name) then
      execute r.ddl;
      raise notice 'parity backfill: created policy %', r.name;
    end if;
  end loop;
end $$;

do $$
declare
  r record;
begin
  if to_regclass('public.mini_projects') is null then
    raise notice 'parity backfill: mini_projects absent; skipping project write policies';
    return;
  end if;
  for r in
    select * from (values
      ('p_projects_write_ins',
       'create policy p_projects_write_ins on public.mini_projects as permissive for insert to authenticated with check (is_admin())'),
      ('p_projects_write_upd',
       'create policy p_projects_write_upd on public.mini_projects as permissive for update to authenticated using (is_admin()) with check (is_admin())'),
      ('p_projects_write_del',
       'create policy p_projects_write_del on public.mini_projects as permissive for delete to authenticated using (is_admin())')
    ) as t(name, ddl)
  loop
    if not exists (select 1 from pg_policies pol
                   where pol.schemaname = 'public'
                     and pol.tablename = 'mini_projects'
                     and pol.policyname = r.name) then
      execute r.ddl;
      raise notice 'parity backfill: created policy %', r.name;
    end if;
  end loop;
end $$;

-- 4) hosted-only view: v14_secure_catalog_views comments on and grants public.course_like_counts, but
--    no committed file in either repository creates it (it came from the unhosted ledger entry
--    20261205173919_v13_course_like_counts_published), so a repository replay aborts without it. The
--    v13-era shape is restored here; v14f_advisor_like_totals then replaces it with the
--    app_private.course_like_totals-backed definition, converging on the measured live view.
do $$
begin
  if to_regclass('public.course_likes') is not null
     and to_regclass('public.course_like_counts') is null then
    create view public.course_like_counts as
      select course_likes.course_id, count(*)::bigint as like_count
      from public.course_likes
      group by course_likes.course_id;
    grant select on public.course_like_counts to anon, authenticated;
    raise notice 'parity backfill: created public.course_like_counts (hosted-only view)';
  end if;
end $$;

-- 5) ledger row (skips on replay envs without the Supabase ledger table)
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'parity backfill: ledger table absent (replay environment); no ledger write';
  else
    insert into supabase_migrations.schema_migrations (version, name)
    values ('20261213150000', 'hosted_only_parity_backfill')
    on conflict (version) do nothing;
    raise notice 'parity backfill: ledger row recorded';
  end if;
end $$;

commit;
