-- =====================================================================
-- Rollback da Migration 0027: remove índice e coluna `dedupe_key` de `jobs`
-- =====================================================================

drop index if exists idx_jobs_queued_dedupe;

alter table public.jobs
  drop column if exists dedupe_key;
