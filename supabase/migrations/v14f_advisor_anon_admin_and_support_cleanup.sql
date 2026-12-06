-- V14F Advisor cleanup: anon cannot execute is_admin; consolidated support policies.

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

drop policy if exists support_requests_admin_update on public.support_requests;
drop policy if exists support_requests_admin_delete on public.support_requests;
drop policy if exists support_requests_admin_manage_ins on public.support_requests;
drop policy if exists support_requests_admin_manage_upd on public.support_requests;
drop policy if exists support_requests_admin_manage_del on public.support_requests;
create policy support_requests_admin_update on public.support_requests for update to authenticated
  using (is_admin()) with check (is_admin());
create policy support_requests_admin_delete on public.support_requests for delete to authenticated
  using (is_admin());
