-- ============================================================================
-- NexusReply - Respostas públicas do Formulário de Kickoff (Shopping Villamar)
-- Armazenamento enxuto (nome, email, cargo, telefone + answers JSONB único)
-- ============================================================================

create table if not exists public.kickoff_responses (
  id           uuid primary key default gen_random_uuid(),
  project_slug text not null default 'villamar',
  name         text not null,
  email        text not null,
  role         text not null,
  phone        text not null,
  answers      jsonb not null default '[]'::jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists idx_kickoff_project_created
  on public.kickoff_responses (project_slug, created_at desc);

alter table public.kickoff_responses enable row level security;

-- Apenas service_role lê e grava (página pública envia via server action validada; Admin Global lê no painel).
