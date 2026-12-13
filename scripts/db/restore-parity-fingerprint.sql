-- Shared restore-parity fingerprint. Used verbatim by scripts/db/test-restore-parity.cjs against the
-- PGlite replay of the committed migration chain, and read-only against the hosted project, so the two
-- sides cannot drift apart. Public schema only: Supabase-managed schemas are not produced by migrations.
-- Each category returns a row count plus an order-stable digest of normalised object signatures, so a
-- mismatch names the category and the harness then dumps only that category's differing names.
-- Grants use the information_schema views because they render grantee names stably; a bare ::regrole cast
-- over aclexplode() output fails whenever a platform role exists hosted but not in an isolated replay.
select 'tables' as category, count(*)::bigint as objects,
  md5(string_agg(c.relname, '|' order by c.relname)) as digest
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
union all
select 'columns', count(*),
  md5(string_agg(t.relname || '.' || a.attname || '#' || format_type(a.atttypid, a.atttypmod)
    || '#' || a.attnotnull || '#' || coalesce(def.raw_default, ''), '|'
    order by t.relname, a.attnum))
from pg_attribute a
join pg_class t on t.oid = a.attrelid
join pg_namespace n on n.oid = t.relnamespace
left join lateral (
  select pg_get_expr(d.adbin, d.adrelid) as raw_default
  from pg_attrdef d where d.adrelid = a.attrelid and d.adnum = a.attnum
) def on true
where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped
union all
select 'constraints', count(*),
  md5(string_agg(t.relname || '#' || con.conname || '#' || con.contype::text, '|'
    order by t.relname, con.conname))
from pg_constraint con
join pg_class t on t.oid = con.conrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public'
union all
select 'indexes', count(*),
  md5(string_agg(t.relname || '#' || c.relname, '|' order by t.relname, c.relname))
from pg_index i
join pg_class c on c.oid = i.indexrelid
join pg_class t on t.oid = i.indrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public'
union all
select 'views', count(*), md5(string_agg(c.relname, '|' order by c.relname))
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('v', 'm')
union all
select 'routines', count(*),
  md5(string_agg(p.proname || '#' || pg_get_function_arguments(p.oid), '|'
    order by p.proname, pg_get_function_arguments(p.oid)))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
union all
select 'triggers', count(*),
  md5(string_agg(t.relname || '#' || tg.tgname, '|' order by t.relname, tg.tgname))
from pg_trigger tg
join pg_class t on t.oid = tg.tgrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and not tg.tgisinternal
union all
select 'policies', count(*),
  md5(string_agg(s.tablename || '#' || s.policyname || '#' || s.cmd, '|'
    order by s.tablename, s.policyname, s.cmd))
from pg_policies s where s.schemaname = 'public'
union all
select 'sequences', count(*), md5(string_agg(c.relname, '|' order by c.relname))
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'S'
union all
select 'table_grants', count(*),
  md5(string_agg(g.table_name || '#' || g.grantee || '#' || g.privilege_type, '|'
    order by g.table_name, g.grantee, g.privilege_type))
from information_schema.role_table_grants g where g.table_schema = 'public'
union all
select 'routine_grants', count(*),
  md5(string_agg(p.routine_name || '#' || p.grantee || '#' || p.privilege_type, '|'
    order by p.routine_name, p.grantee, p.privilege_type))
from information_schema.role_routine_grants p where p.routine_schema = 'public'
order by 1
