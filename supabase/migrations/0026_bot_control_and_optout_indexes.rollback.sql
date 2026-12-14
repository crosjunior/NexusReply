-- =====================================================================
-- Rollback dos índices da Migration 0026: executado fora de transação
-- =====================================================================

drop index concurrently if exists idx_conversations_bot_paused_until;
