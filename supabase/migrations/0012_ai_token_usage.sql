-- =====================================================================
-- NexusReply — Migration 0012: Monitoramento Global de Tokens de IA
-- Acesso exclusivo ao Admin Global (service_role / carlos@conexaoagil.com.br)
-- =====================================================================

create table if not exists public.ai_token_usage (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid references public.workspaces(id) on delete set null,
  provider      text not null,
  model         text not null,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  estimated_usd numeric(14, 6) not null default 0,
  source        text not null default 'chat',
  channel       text,
  latency_ms    int,
  created_at    timestamptz not null default now()
);

create index if not exists idx_ai_usage_created
  on public.ai_token_usage (created_at desc);

create index if not exists idx_ai_usage_provider_model
  on public.ai_token_usage (provider, model, created_at desc);

alter table public.ai_token_usage enable row level security;

-- Sem políticas para usuários comuns: apenas service_role (Admin Global) lê e grava.
