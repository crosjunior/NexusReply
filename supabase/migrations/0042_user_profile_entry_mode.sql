-- =====================================================================
-- NexusReply — Migration 0042: Modo de entrada padrão no perfil
-- Aditiva, idempotente e segura (sem locks bloqueantes).
-- =====================================================================

alter table public.user_profiles
  add column if not exists default_entry_mode text;
