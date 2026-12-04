-- V11.9 additive: per-lesson content highlights. Safe to re-run.
begin;

create table if not exists public.lesson_highlights (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  lesson_id text not null references public.lessons(id) on delete cascade,
  block_id text not null,
  snippet text not null check (char_length(snippet) between 1 and 400),
  created_at timestamptz not null default now(),
  unique (profile_id, lesson_id, block_id)
);

create index if not exists lesson_highlights_profile_created_idx
  on public.lesson_highlights (profile_id, created_at desc);

alter table public.lesson_highlights enable row level security;

drop policy if exists lesson_highlights_own on public.lesson_highlights;
create policy lesson_highlights_own on public.lesson_highlights
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

revoke all on public.lesson_highlights from anon;
grant select, insert, delete on public.lesson_highlights to authenticated;

commit;
