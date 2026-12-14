-- =====================================================================
-- NexusReply — Migration 0026 (índices): executado fora de transação
-- =====================================================================

create index concurrently if not exists idx_conversations_bot_paused_until
  on public.conversations (bot_paused_until)
  where bot_paused_until is not null;
