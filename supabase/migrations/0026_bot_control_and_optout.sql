-- =====================================================================
-- NexusReply — Migration 0026: Pausa automática do bot e opt-out LGPD (P3)
-- Adiciona colunas aditivas e nullable:
--   - public.conversations.bot_paused_until (timestamptz)
--   - public.contacts.opted_out_at (timestamptz)
-- Não altera CHECK constraints existentes (conversations.status permanece
-- inalterado em 'bot', 'human', 'closed').
-- =====================================================================

alter table public.conversations
  add column if not exists bot_paused_until timestamptz;

alter table public.contacts
  add column if not exists opted_out_at timestamptz;
