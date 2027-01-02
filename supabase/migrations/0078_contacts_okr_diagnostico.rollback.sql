-- =====================================================================
-- NexusCRM — Rollback Migration 0078: Campos de Diagnóstico de OKRs
-- =====================================================================

drop index if exists public.idx_contacts_ws_email_lower;

alter table public.contacts
  drop constraint if exists contacts_prioridade_check,
  drop constraint if exists contacts_nivel_maturidade_check,
  drop constraint if exists contacts_score_maturidade_check;

alter table public.contacts
  drop column if exists prioridade,
  drop column if exists tamanho_time,
  drop column if exists oferta_sugerida,
  drop column if exists nivel_maturidade,
  drop column if exists score_maturidade;
