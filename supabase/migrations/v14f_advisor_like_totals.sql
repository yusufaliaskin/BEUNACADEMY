-- V14F Advisor 0010: replace the SECURITY DEFINER aggregate view with a
-- transactionally maintained internal totals table exposed through an invoker view.

create table if not exists app_private.course_like_totals (
  course_id text primary key references public.courses(id) on delete cascade,
  like_count integer not null default 0 check (like_count >= 0),
  updated_at timestamptz not null default now()
);

alter table app_private.course_like_totals enable row level security;

drop policy if exists course_like_totals_public_read on app_private.course_like_totals;
create policy course_like_totals_public_read on app_private.course_like_totals
  for select to anon, authenticated using (true);

grant usage on schema app_private to anon, authenticated;
grant select on app_private.course_like_totals to anon, authenticated;

insert into app_private.course_like_totals (course_id, like_count)
select l.course_id, count(*)::integer
from public.course_likes l
join public.courses c on c.id = l.course_id
group by l.course_id
on conflict (course_id) do update set like_count = excluded.like_count, updated_at = now();

create or replace function app_private.sync_course_like_total() returns trigger
language plpgsql security definer set search_path to 'app_private', 'public', 'pg_temp'
as $$
begin
  if tg_op = 'INSERT' then
    insert into app_private.course_like_totals (course_id, like_count)
    values (new.course_id, 1)
    on conflict (course_id) do update
      set like_count = app_private.course_like_totals.like_count + 1, updated_at = now();
    return new;
  elsif tg_op = 'DELETE' then
    update app_private.course_like_totals
    set like_count = greatest(0, like_count - 1), updated_at = now()
    where course_id = old.course_id;
    return old;
  else
    if old.course_id is distinct from new.course_id then
      update app_private.course_like_totals set like_count = greatest(0, like_count - 1), updated_at = now() where course_id = old.course_id;
      insert into app_private.course_like_totals (course_id, like_count) values (new.course_id, 1)
      on conflict (course_id) do update set like_count = app_private.course_like_totals.like_count + 1, updated_at = now();
    end if;
    return new;
  end if;
end;
$$;

revoke all on function app_private.sync_course_like_total() from public;

drop trigger if exists trg_sync_course_like_total on public.course_likes;
create trigger trg_sync_course_like_total
after insert or delete or update of course_id on public.course_likes
for each row execute function app_private.sync_course_like_total();

create or replace view public.course_like_counts
with (security_invoker = true)
as
select t.course_id, t.like_count::bigint as like_count
from app_private.course_like_totals t
join public.courses c on c.id = t.course_id
where c.published;

comment on view public.course_like_counts is
  'Invoker-rights public aggregate: published-course like totals only. No user identifiers or per-user rows.';

revoke all on public.course_like_counts from anon, authenticated;
grant select on public.course_like_counts to anon, authenticated;

-- Advisor 0011: fixed search paths. Both functions only use built-ins and public objects.
alter function public.enforce_published_legal_document_immutable() set search_path = public, pg_temp;
alter function public.api_public_question_payload(text, jsonb) set search_path = public, pg_temp;
