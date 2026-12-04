-- V11.9 additive: personal weekly study plan. Safe to re-run.
begin;

create table if not exists public.study_plans (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  target_minutes integer not null default 0 check (target_minutes between 0 and 1440),
  updated_at timestamptz not null default now(),
  primary key (profile_id, day_of_week)
);

alter table public.study_plans enable row level security;

drop policy if exists study_plans_own on public.study_plans;
create policy study_plans_own on public.study_plans
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

revoke all on public.study_plans from anon;
grant select, insert, update, delete on public.study_plans to authenticated;

commit;
