-- V14F Advisor 0003: wrap per-row auth.uid() calls as scalar subqueries.
-- Only public policies are touched; roles, commands and boolean semantics are preserved.

do $$
declare
  r record;
  q text;
  w text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (
        (qual is not null and qual like '%auth.uid()%' and qual not like '%(select auth.uid())%')
        or (with_check is not null and with_check like '%auth.uid()%' and with_check not like '%(select auth.uid())%')
      )
  loop
    q := case when r.qual is null then null else regexp_replace(r.qual, 'auth\.uid\(\)', '(select auth.uid())', 'g') end;
    w := case when r.with_check is null then null else regexp_replace(r.with_check, 'auth\.uid\(\)', '(select auth.uid())', 'g') end;
    if q is not null and w is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)', r.policyname, r.schemaname, r.tablename, q, w);
    elsif q is not null then
      execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, q);
    elsif w is not null then
      execute format('alter policy %I on %I.%I with check (%s)', r.policyname, r.schemaname, r.tablename, w);
    end if;
  end loop;
end $$;
