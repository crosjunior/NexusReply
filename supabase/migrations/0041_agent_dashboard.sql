-- ============================================================================
-- 0041_agent_dashboard.sql
-- Dashboard por agente de IA: registro de cada interação respondida por um
-- agente e pesquisa de satisfação (nota 1 a 5 + resolução) ao fim do atendimento.
-- Compatível com Supabase SQL Editor (100% idempotente).
-- ============================================================================

-- 1. Uma linha por pergunta respondida (ou transferida) por um agente
create table if not exists public.agent_interactions (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  agent_id         uuid not null references public.ai_agents(id) on delete cascade,
  conversation_id  uuid references public.conversations(id) on delete set null,
  channel          text not null,
  question         text,
  answer_words     int not null default 0,
  kb_hits          int,                         -- trechos da base usados (null = não medido)
  unanswered       boolean not null default false,
  handoff          boolean not null default false,
  latency_ms       int not null default 0,
  created_at       timestamptz not null default now()
);
create index if not exists idx_agent_interactions_agent_created
  on public.agent_interactions (agent_id, created_at desc);
create index if not exists idx_agent_interactions_conv_created
  on public.agent_interactions (conversation_id, created_at desc);

alter table public.agent_interactions enable row level security;
drop policy if exists "agent_interactions_member" on public.agent_interactions;
create policy "agent_interactions_member" on public.agent_interactions
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Pesquisa de satisfação enviada ao fim do atendimento
create table if not exists public.agent_surveys (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  agent_id         uuid not null references public.ai_agents(id) on delete cascade,
  conversation_id  uuid not null references public.conversations(id) on delete cascade,
  channel          text not null,
  trigger          text not null check (trigger in ('closed', 'idle')),
  status           text not null default 'awaiting_rating'
                   check (status in ('awaiting_rating', 'awaiting_resolution', 'completed', 'ignored')),
  rating           int check (rating between 1 and 5),
  resolution       text check (resolution in ('total', 'partial', 'none')),
  sent_at          timestamptz not null default now(),
  answered_at      timestamptz
);
create index if not exists idx_agent_surveys_agent_sent
  on public.agent_surveys (agent_id, sent_at desc);
create index if not exists idx_agent_surveys_conv_sent
  on public.agent_surveys (conversation_id, sent_at desc);

alter table public.agent_surveys enable row level security;
drop policy if exists "agent_surveys_member" on public.agent_surveys;
create policy "agent_surveys_member" on public.agent_surveys
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
