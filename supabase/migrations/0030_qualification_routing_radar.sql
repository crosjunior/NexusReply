-- =====================================================================
-- NexusReply — Migration 0030: Qualificação v2, Rodízio e Radar (P7)
-- 100% aditiva e idempotente. Não altera enums, checks nem policies
-- existentes. Toda leitura em runtime degrada de forma segura caso a
-- migration ainda não tenha sido aplicada.
-- =====================================================================

-- 1. Configuração de critérios de qualificação por workspace
create table if not exists public.qualification_configs (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null unique references public.workspaces(id) on delete cascade,
  criteria          jsonb not null default '[]'::jsonb,
  min_handoff_score int not null default 70,
  critical_queue_id uuid references public.queues(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_qualification_configs_ws
  on public.qualification_configs (workspace_id);

alter table public.qualification_configs enable row level security;

drop policy if exists "qualification_configs_member" on public.qualification_configs;
create policy "qualification_configs_member" on public.qualification_configs
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Respostas e nota adicional de qualificação por conversa/contato
create table if not exists public.qualification_responses (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  contact_id      uuid not null references public.contacts(id) on delete cascade,
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  deal_id         uuid references public.deals(id) on delete set null,
  answers         jsonb not null default '{}'::jsonb,
  score           int not null default 0,
  summary         text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_qualification_responses_ws_contact
  on public.qualification_responses (workspace_id, contact_id);

create index if not exists idx_qualification_responses_ws_deal
  on public.qualification_responses (workspace_id, deal_id);

alter table public.qualification_responses enable row level security;

drop policy if exists "qualification_responses_member" on public.qualification_responses;
create policy "qualification_responses_member" on public.qualification_responses
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 3. Estado do rodízio (round-robin) por workspace e área
create table if not exists public.round_robin_state (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  area         text not null default 'commercial',
  last_user_id uuid references auth.users(id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, area)
);

alter table public.round_robin_state enable row level security;

drop policy if exists "round_robin_state_member" on public.round_robin_state;
create policy "round_robin_state_member" on public.round_robin_state
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 4. Colunas aditivas e nullable em tabelas existentes
alter table public.deals
  add column if not exists qualification_score int;

alter table public.deals
  add column if not exists qualification_summary text;

alter table public.conversations
  add column if not exists qualification_summary text;

alter table public.conversations
  add column if not exists no_reply_alert_count int default 0;

alter table public.conversations
  add column if not exists no_reply_last_alert_at timestamptz;

alter table public.workspace_members
  add column if not exists is_absent boolean not null default false;
