-- 20261213120000_v16_push_device_registry.sql
-- Ledger-admissible repack of supabase/migrations/v16_push_devices.sql (see ROLLOUT_MANIFEST.md §2).
-- The legacy file predates CLI pattern enforcement and is skipped by
-- "supabase migration list"; it is kept untouched for history. This file re-executes
-- the identical idempotent statements under a CLI-recognised timestamp version so the
-- push-device registry can enter supabase_migrations.schema_migrations on hosted apply.
-- Additive only: every statement below is IF NOT EXISTS / OR REPLACE / REVOKE-GRANT idempotent.

-- V16 push device registry. Additive and safe: no existing table or contract is changed.
-- Tokens are never readable by clients; registration/revocation go through
-- SECURITY DEFINER RPCs bound to auth.uid().

create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  installation_id text not null,
  platform text not null check (platform in ('android', 'ios')),
  token text not null default '',
  provider text not null default 'expo' check (provider in ('expo', 'fcm')),
  enabled boolean not null default true,
  app_version text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint push_devices_installation_unique unique (installation_id)
);

create index if not exists push_devices_user_enabled_idx
  on public.push_devices (user_id) where enabled and revoked_at is null;
create index if not exists push_devices_token_idx
  on public.push_devices (token) where enabled and revoked_at is null;

alter table public.push_devices enable row level security;

-- No client policies: reads and writes are intentionally server-side only.
revoke all on public.push_devices from anon, authenticated;

create or replace function public.register_push_device(
  p_token text,
  p_installation_id text,
  p_platform text,
  p_provider text default 'expo',
  p_app_version text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  if p_token is null or length(p_token) < 8 or length(p_token) > 4096 then
    raise exception 'INVALID_PUSH_TOKEN' using errcode = '22023';
  end if;
  if p_installation_id is null or length(p_installation_id) < 8 or length(p_installation_id) > 128 then
    raise exception 'INVALID_INSTALLATION_ID' using errcode = '22023';
  end if;
  if p_platform not in ('android', 'ios') then
    raise exception 'INVALID_PLATFORM' using errcode = '22023';
  end if;
  if coalesce(p_provider, 'expo') not in ('expo', 'fcm') then
    raise exception 'INVALID_PROVIDER' using errcode = '22023';
  end if;
  if p_app_version is not null and length(p_app_version) > 64 then
    raise exception 'INVALID_APP_VERSION' using errcode = '22023';
  end if;

  insert into public.push_devices as d (
    user_id, installation_id, platform, token, provider, enabled, app_version,
    last_seen_at, updated_at, revoked_at
  ) values (
    v_user, p_installation_id, p_platform, p_token, coalesce(p_provider, 'expo'),
    true, p_app_version, now(), now(), null
  )
  on conflict (installation_id) do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
    token = excluded.token,
    provider = excluded.provider,
    enabled = true,
    app_version = excluded.app_version,
    last_seen_at = now(),
    updated_at = now(),
    revoked_at = null;
end;
$$;

create or replace function public.revoke_push_device(p_installation_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  update public.push_devices
     set enabled = false,
         token = '',
         revoked_at = now(),
         updated_at = now()
   where installation_id = p_installation_id
     and user_id = v_user;
end;
$$;

revoke all on function public.register_push_device(text, text, text, text, text) from public, anon;
revoke all on function public.revoke_push_device(text) from public, anon;
grant execute on function public.register_push_device(text, text, text, text, text) to authenticated;
grant execute on function public.revoke_push_device(text) to authenticated;
