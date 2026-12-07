-- ============================================================================
-- NexusReply - Separação por Áreas (Comercial, Relacionamento B2B, Visitantes)
-- + Roteamento por Canal/Agente e Filas Operacionais
-- ============================================================================

-- 1. Área macro nas conversas (commercial | relationship | public)
alter table public.conversations add column if not exists area text not null default 'commercial';
create index if not exists idx_conversations_ws_area_last
  on public.conversations (workspace_id, area, last_message_at desc);
create index if not exists idx_conversations_ws_queue_last
  on public.conversations (workspace_id, queue_id, last_message_at desc);

-- 2. Área e vínculo de equipe nas filas operacionais
alter table public.queues add column if not exists area text not null default 'relationship';
alter table public.queues add column if not exists team_id uuid references public.teams(id) on delete set null;
create index if not exists idx_queues_ws_area on public.queues (workspace_id, area);

-- 3. Área e fila padrão nos Agentes de IA
alter table public.ai_agents add column if not exists area text not null default 'commercial';
alter table public.ai_agents add column if not exists queue_id uuid references public.queues(id) on delete set null;
create index if not exists idx_ai_agents_ws_area on public.ai_agents (workspace_id, area, status);

-- 4. Roteamento padrão nos canais de entrada (WhatsApp e Instagram)
alter table public.whatsapp_accounts add column if not exists default_area text not null default 'commercial';
alter table public.whatsapp_accounts add column if not exists default_queue_id uuid references public.queues(id) on delete set null;
alter table public.whatsapp_accounts add column if not exists default_agent_id uuid references public.ai_agents(id) on delete set null;

alter table public.ig_accounts add column if not exists default_area text not null default 'commercial';
alter table public.ig_accounts add column if not exists default_queue_id uuid references public.queues(id) on delete set null;
alter table public.ig_accounts add column if not exists default_agent_id uuid references public.ai_agents(id) on delete set null;

-- 5. Área nos chamados (tickets) para relatórios segmentados
alter table public.tickets add column if not exists area text not null default 'relationship';
create index if not exists idx_tickets_ws_area on public.tickets (workspace_id, area, created_at desc);
