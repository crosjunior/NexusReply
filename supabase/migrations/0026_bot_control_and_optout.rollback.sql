-- =====================================================================
-- Rollback da Migration 0026: remove colunas de pausa e opt-out LGPD
-- =====================================================================

alter table public.conversations
  drop column if exists bot_paused_until;

alter table public.contacts
  drop column if exists opted_out_at;
