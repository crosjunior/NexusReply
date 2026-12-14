-- ============================================================================
-- 0040_performance_indexes.sql
-- Índices aditivos de performance para gargalos reais de leitura identificados
-- na Etapa 3 (Performance e Velocidade).
-- Compatível com Supabase SQL Editor (SEM CONCURRENTLY, 100% idempotente).
-- ============================================================================

-- 1. conversations: filtro por status no Inbox e contagem "Aguardando Humano" no Dashboard
create index if not exists idx_conversations_ws_status_last_msg
  on public.conversations (workspace_id, status, last_message_at desc);

-- 2. conversations: filtro por fila operacional no Inbox e quebra por fila em Relatórios
create index if not exists idx_conversations_ws_queue_last_msg
  on public.conversations (workspace_id, queue_id, last_message_at desc)
  where queue_id is not null;

-- 3. deals: query principal do Kanban (DealsPage) filtrada por funil ativo sem soft-delete
create index if not exists idx_deals_ws_pipeline_created
  on public.deals (workspace_id, pipeline_id, created_at desc)
  where deleted_at is null;

-- 4. deals: visão de negócios abertos/ganhos/perdidos no Dashboard e Relatórios
create index if not exists idx_deals_ws_status_active
  on public.deals (workspace_id, status)
  where deleted_at is null;

-- 5. contacts: contagem de novos contatos nos últimos 7 dias no Dashboard
create index if not exists idx_contacts_ws_created_desc
  on public.contacts (workspace_id, created_at desc);

-- 6. contacts: ordenação principal da listagem de contatos ativos (ContactsPage)
create index if not exists idx_contacts_ws_active_interaction
  on public.contacts (workspace_id, last_interaction_at desc nulls last, created_at desc)
  where deleted_at is null;

-- 7. tickets: contagem e listagem de chamados ativos sem soft-delete (Dashboard, Stats, Relatórios)
create index if not exists idx_tickets_ws_open_active
  on public.tickets (workspace_id, status)
  where deleted_at is null;

-- 8. notifications: contagem de não lidas no badge do TopBar/AppLayout
create index if not exists idx_notifications_ws_unread
  on public.notifications (workspace_id, user_id, created_at desc)
  where read_at is null;

-- 9. workspace_members: listagem de membros por empresa/status (AppLayout, ContactsPage, CompanyAdmin)
create index if not exists idx_workspace_members_ws_status
  on public.workspace_members (workspace_id, status);
