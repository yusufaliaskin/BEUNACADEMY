-- V11.7/V11.9 additive: lesson bookmarks + reminder days. Safe to re-run.
begin;

alter table public.user_settings
  add column if not exists reminder_days text not null default '';

do $$ begin
  alter table public.user_settings add constraint user_settings_reminder_days_check
    check (reminder_days ~ '^([1-7](,[1-7])*)?$');
exception when duplicate_object then null; end $$;

create table if not exists public.lesson_bookmarks (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  lesson_id text not null references public.lessons(id) on delete cascade,
  course_id text not null references public.courses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, lesson_id)
);

create index if not exists lesson_bookmarks_profile_created_idx
  on public.lesson_bookmarks (profile_id, created_at desc);

alter table public.lesson_bookmarks enable row level security;

drop policy if exists lesson_bookmarks_own on public.lesson_bookmarks;
create policy lesson_bookmarks_own on public.lesson_bookmarks
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

revoke all on public.lesson_bookmarks from anon;
grant select, insert, delete on public.lesson_bookmarks to authenticated;

commit;
