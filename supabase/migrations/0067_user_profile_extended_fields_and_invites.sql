-- =====================================================================
-- Migration 0067: Campos estendidos do perfil profissional (CPF, endereço)
-- e tabela de convites para confirmação de cadastro com definição de senha.
-- Aditiva e idempotente.
-- =====================================================================

alter table public.user_profiles
  add column if not exists cpf text,
  add column if not exists address_cep text,
  add column if not exists address_street text,
  add column if not exists address_number text,
  add column if not exists address_complement text,
  add column if not exists address_neighborhood text,
  add column if not exists address_city text,
  add column if not exists address_state text;

create table if not exists public.user_invites (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,
  email               text not null,
  token_hash          text not null unique,
  company_slug        text,
  invited_by_user_id  uuid references auth.users(id) on delete set null,
  expires_at          timestamptz not null,
  used_at             timestamptz,
  created_at          timestamptz not null default now()
);

create index if not exists idx_user_invites_user_workspace
  on public.user_invites (user_id, workspace_id);

alter table public.user_invites enable row level security;

-- Somente service role lê/escreve convites (tokens não ficam expostos ao client)
notify pgrst, 'reload schema';
