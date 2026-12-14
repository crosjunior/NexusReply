-- =====================================================================
-- NexusReply — Migration 0033: Agentes Proativos (P9)
-- 100% aditiva e idempotente. Não altera nenhuma tabela existente.
-- RLS padronizada via public.is_member(workspace_id).
-- =====================================================================

-- 1. Réguas proativas por workspace (aquecimento, follow-up, reativação, pós-reunião)
create table if not exists public.proactive_rules (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  agent_id      uuid references public.ai_agents(id) on delete set null,
  rule_type     text not null check (rule_type in ('follow_up', 'reactivation', 'warmup', 'post_meeting')),
  name          text not null,
  trigger_hours int not null default 24 check (trigger_hours >= 1 and trigger_hours <= 2160),
  max_attempts  int not null default 2 check (max_attempts >= 1 and max_attempts <= 10),
  objective     text,
  template_name text,
  is_active     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_proactive_rules_ws
  on public.proactive_rules (workspace_id, is_active);

alter table public.proactive_rules enable row level security;

drop policy if exists "proactive_rules_member" on public.proactive_rules;
create policy "proactive_rules_member" on public.proactive_rules
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Lista de teste (allowlist) obrigatória por padrão antes de liberar disparos reais
create table if not exists public.proactive_allowlist (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  contact_id      uuid references public.contacts(id) on delete cascade,
  phone_or_handle text not null,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists idx_proactive_allowlist_ws
  on public.proactive_allowlist (workspace_id);

alter table public.proactive_allowlist enable row level security;

drop policy if exists "proactive_allowlist_member" on public.proactive_allowlist;
create policy "proactive_allowlist_member" on public.proactive_allowlist
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 3. Registro de disparos e simulações (dry_run) com dedupe_key único para idempotência
create table if not exists public.proactive_dispatches (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  rule_id         uuid not null references public.proactive_rules(id) on delete cascade,
  contact_id      uuid not null references public.contacts(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  dedupe_key      text not null unique,
  status          text not null check (status in ('dry_run', 'sent', 'skipped', 'failed')),
  message_text    text,
  scheduled_for   timestamptz not null default now(),
  sent_at         timestamptz,
  error           text,
  created_at      timestamptz not null default now()
);

create index if not exists idx_proactive_dispatches_ws_created
  on public.proactive_dispatches (workspace_id, created_at desc);

create index if not exists idx_proactive_dispatches_rule_contact
  on public.proactive_dispatches (rule_id, contact_id);

alter table public.proactive_dispatches enable row level security;

drop policy if exists "proactive_dispatches_member" on public.proactive_dispatches;
create policy "proactive_dispatches_member" on public.proactive_dispatches
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
