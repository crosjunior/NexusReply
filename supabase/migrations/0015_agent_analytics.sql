-- ============================================================================
-- NexusReply - Analytics de Eficiência & Eficácia do Agente (O(1) por evento)
-- ============================================================================

alter table public.conversations add column if not exists topic text;
alter table public.conversations add column if not exists first_inbound_at timestamptz;
alter table public.conversations add column if not exists first_response_at timestamptz;
alter table public.conversations add column if not exists resolved_at timestamptz;
alter table public.conversations add column if not exists human_handoff boolean not null default false;
alter table public.conversations add column if not exists reopen_count int not null default 0;

create index if not exists idx_conversations_ws_metrics
  on public.conversations (workspace_id, channel, last_message_at desc);

create index if not exists idx_conversations_ws_topic
  on public.conversations (workspace_id, topic);
