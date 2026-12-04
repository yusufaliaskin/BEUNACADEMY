-- V11.5/V11.6/V11.8 additive schema. Safe to re-run (IF NOT EXISTS / additive ALTER).
begin;

-- ---------------------------------------------------------------------------
-- V11.5 / V11.7 learning & appearance preferences
-- ---------------------------------------------------------------------------
alter table public.user_settings
  add column if not exists weekly_goal_minutes integer not null default 0,
  add column if not exists reminder_time text,
  add column if not exists auto_next_lesson boolean not null default false,
  add column if not exists default_video_speed numeric(3,2) not null default 1.00,
  add column if not exists reading_theme text not null default 'system',
  add column if not exists reduce_transparency boolean not null default false,
  add column if not exists haptics_enabled boolean not null default true,
  add column if not exists font_scale numeric(3,2) not null default 1.00,
  add column if not exists liquid_glass_mode text not null default 'full';

do $$ begin
  alter table public.user_settings add constraint user_settings_weekly_goal_range check (weekly_goal_minutes between 0 and 10080);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.user_settings add constraint user_settings_video_speed_range check (default_video_speed between 0.5 and 2.0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.user_settings add constraint user_settings_reading_theme_check check (reading_theme in ('system','light','dark','sepia'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.user_settings add constraint user_settings_glass_mode_check check (liquid_glass_mode in ('full','reduced','flat'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.user_settings add constraint user_settings_font_scale_range check (font_scale between 0.8 and 1.6);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- V11.6 Legal documents & consent history
-- ---------------------------------------------------------------------------
create table if not exists public.legal_documents (
  id text primary key,
  document_type text not null check (document_type in ('terms','privacy','kvkk')),
  version integer not null check (version > 0),
  title text not null,
  content text not null,
  locale text not null default 'tr',
  status text not null default 'draft' check (status in ('draft','published','archived')),
  content_hash text not null,
  effective_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_type, version, locale)
);

create table if not exists public.user_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id text not null references public.legal_documents(id) on delete restrict,
  accepted_at timestamptz not null default now(),
  unique (user_id, document_id)
);

create table if not exists public.user_privacy_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  analytics_opt_in boolean not null default false,
  marketing_opt_in boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_type text not null check (request_type in ('export','deletion','access')),
  status text not null default 'pending' check (status in ('pending','in_review','completed','rejected')),
  details text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists privacy_requests_user_idx on public.privacy_requests (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- V11.8 Support requests
-- ---------------------------------------------------------------------------
create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('technical','feature','account','content','other')),
  subject text not null check (char_length(subject) between 3 and 160),
  description text not null check (char_length(description) between 10 and 4000),
  status text not null default 'open' check (status in ('open','in_review','resolved','closed')),
  admin_response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_requests_user_idx on public.support_requests (user_id, created_at desc);
create index if not exists support_requests_status_idx on public.support_requests (status, created_at desc);

-- Published legal documents are immutable history.
create or replace function public.enforce_published_legal_document_immutable()
returns trigger language plpgsql as $$
begin
  if old.status = 'published' then
    raise exception 'Published legal document versions are immutable';
  end if;
  return new;
end $$;

drop trigger if exists legal_documents_immutable on public.legal_documents;
create trigger legal_documents_immutable
  before update or delete on public.legal_documents
  for each row execute function public.enforce_published_legal_document_immutable();

-- RLS
alter table public.legal_documents enable row level security;
alter table public.user_legal_acceptances enable row level security;
alter table public.user_privacy_preferences enable row level security;
alter table public.privacy_requests enable row level security;
alter table public.support_requests enable row level security;

drop policy if exists legal_documents_published_read on public.legal_documents;
create policy legal_documents_published_read on public.legal_documents
  for select to authenticated using (status = 'published');

drop policy if exists user_legal_acceptances_own_read on public.user_legal_acceptances;
create policy user_legal_acceptances_own_read on public.user_legal_acceptances
  for select to authenticated using (user_id = auth.uid());

drop policy if exists user_legal_acceptances_own_insert on public.user_legal_acceptances;
create policy user_legal_acceptances_own_insert on public.user_legal_acceptances
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists user_privacy_preferences_own on public.user_privacy_preferences;
create policy user_privacy_preferences_own on public.user_privacy_preferences
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

drop policy if exists privacy_requests_own_read on public.privacy_requests;
create policy privacy_requests_own_read on public.privacy_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists privacy_requests_own_insert on public.privacy_requests;
create policy privacy_requests_own_insert on public.privacy_requests
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists support_requests_own_read on public.support_requests;
create policy support_requests_own_read on public.support_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists support_requests_own_insert on public.support_requests;
create policy support_requests_own_insert on public.support_requests
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists support_requests_admin_manage on public.support_requests;
create policy support_requests_admin_manage on public.support_requests
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Grants: authenticated only.
revoke all on public.legal_documents from anon;
revoke all on public.user_legal_acceptances from anon;
revoke all on public.user_privacy_preferences from anon;
revoke all on public.privacy_requests from anon;
revoke all on public.support_requests from anon;
grant select on public.legal_documents to authenticated;
grant select, insert on public.user_legal_acceptances to authenticated;
grant select, insert, update on public.user_privacy_preferences to authenticated;
grant select, insert on public.privacy_requests to authenticated;
grant select, insert on public.support_requests to authenticated;
grant update (status, admin_response, updated_at) on public.support_requests to authenticated;

commit;
