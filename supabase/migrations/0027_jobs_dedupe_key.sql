-- =====================================================================
-- NexusReply — Migration 0027: Deduplicação de jobs enfileirados (P4)
-- Adiciona coluna nullable `dedupe_key` em `public.jobs` e índice único
-- parcial apenas para jobs com `status = 'queued'`. Aditiva e idempotente.
-- =====================================================================

alter table public.jobs
  add column if not exists dedupe_key text;

create unique index if not exists idx_jobs_queued_dedupe
  on public.jobs (dedupe_key)
  where dedupe_key is not null and status = 'queued';
