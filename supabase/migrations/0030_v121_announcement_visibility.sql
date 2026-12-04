-- V12.1 security: announcements must respect publish state, audience and publish time.
begin;

alter table public.announcements
  add column if not exists published boolean not null default true,
  add column if not exists audience text not null default 'all',
  add column if not exists audience_user_id uuid references auth.users(id) on delete cascade,
  add column if not exists publish_at timestamptz not null default now();

alter table public.announcements drop constraint if exists announcements_audience_check;
alter table public.announcements add constraint announcements_audience_check
  check (audience in ('all', 'students', 'admins'));

create index if not exists idx_announcements_publish
  on public.announcements (published, publish_at desc);

drop policy if exists p_announcements_read on public.announcements;
create policy p_announcements_read on public.announcements
  for select to authenticated
  using (
    public.is_admin()
    or (
      published
      and publish_at <= now()
      and (
        audience = 'all'
        or audience_user_id = auth.uid()
        or (
          audience = 'students'
          and exists (
            select 1 from public.profiles p
            where p.id = auth.uid() and p.role = 'user'
          )
        )
      )
    )
  );

commit;
