-- V14F Advisor 0006: admin FOR ALL policies implicitly provide SELECT, duplicating
-- the read policy. Split admin-only ALL policies into INSERT/UPDATE/DELETE; keep the
-- existing read policies (they already include is_admin where needed).

do $$
declare
  r record;
  base text;
begin
  for r in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public' and cmd = 'ALL' and qual = 'is_admin()'
  loop
    base := left(r.policyname, 45);
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format('create policy %I on public.%I for insert to authenticated with check (is_admin())', base || '_ins', r.tablename);
    execute format('create policy %I on public.%I for update to authenticated using (is_admin()) with check (is_admin())', base || '_upd', r.tablename);
    execute format('create policy %I on public.%I for delete to authenticated using (is_admin())', base || '_del', r.tablename);
  end loop;
end $$;

-- Support requests: admin needs read/update, but insert stays with the owner policy.
drop policy if exists support_requests_admin_manage on public.support_requests;
drop policy if exists support_requests_own_read on public.support_requests;
create policy support_requests_read on public.support_requests for select to authenticated
  using (is_admin() or user_id = (select auth.uid()));
create policy support_requests_admin_update on public.support_requests for update to authenticated
  using (is_admin()) with check (is_admin());
create policy support_requests_admin_delete on public.support_requests for delete to authenticated
  using (is_admin());

-- Preview blocks are policy-limited to published previews; the public preview
-- surface needs the matching SELECT grant (no write grants).
grant select on public.lesson_blocks to anon;
