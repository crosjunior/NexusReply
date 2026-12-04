-- =====================================================================
-- ReplyFlow — Migration 0007: Configuração Global de Provedores de IA
-- Acesso exclusivo ao Admin Global (service_role / carlos@conexaoagil.com.br)
-- =====================================================================

create table if not exists public.ai_provider_configs (
  id                uuid primary key default gen_random_uuid(),
  provider          text not null unique check (provider in ('gemini', 'openai', 'claude', 'perplexity', 'grok', 'openrouter')),
  display_name      text not null,
  api_key_enc       text,
  base_url          text,
  model             text not null,
  is_enabled        boolean not null default false,
  is_default        boolean not null default false,
  status            text not null default 'unconfigured' check (status in ('unconfigured', 'connected', 'error')),
  last_validated_at timestamptz,
  last_error        text,
  updated_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Garante que no máximo 1 provedor seja o padrão global
create unique index if not exists idx_ai_provider_single_default
  on public.ai_provider_configs (is_default)
  where is_default = true;

alter table public.ai_provider_configs enable row level security;

-- Sem políticas para usuários comuns: apenas service_role (Admin Global) lê e grava.
