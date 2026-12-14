-- =====================================================================
-- NexusReply — Migration 0035: Índices concorrentes do Piloto (P10)
-- Regra P0: arquivo separado e SEM bloco transacional (BEGIN/COMMIT)
-- para execução segura com CREATE INDEX CONCURRENTLY em tabelas grandes.
-- =====================================================================

create index concurrently if not exists idx_messages_ws_dir_src_created
  on public.messages (workspace_id, direction, source, created_at);

create index concurrently if not exists idx_conversations_ws_created
  on public.conversations (workspace_id, created_at);
