-- =====================================================================
-- Migration 0029: Gestor do profissional em user_profiles e
-- configurações globais da plataforma (logo e nome da aplicação).
-- Idempotente e aditiva.
-- =====================================================================

alter table public.user_profiles
  add column if not exists manager_user_id uuid references auth.users(id) on delete set null;

create table if not exists public.platform_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.platform_settings enable row level security;

drop policy if exists platform_settings_read_all on public.platform_settings;
create policy platform_settings_read_all on public.platform_settings
  for select to authenticated using (true);
