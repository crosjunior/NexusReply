-- =====================================================================
-- NexusCRM — Migration 0075: Versionamento de formulários e snapshot de
-- perguntas em cada submissão para preservar histórico imutável.
-- Aditiva, idempotente e retrocompatível.
-- =====================================================================

alter table public.crm_forms
  add column if not exists version int not null default 1;

alter table public.crm_form_submissions
  add column if not exists form_version int not null default 1,
  add column if not exists fields_snapshot jsonb not null default '[]'::jsonb;
