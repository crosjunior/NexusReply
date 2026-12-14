-- =====================================================================
-- P17 — Migration 0023: Heartbeat do worker contínuo e cron (/api/health)
-- Aditiva e idempotente.
-- Nota: tabela operacional global de plataforma (sem workspace_id) para
-- monitorar a saúde do processo worker/cron, análoga a public.jobs e
-- public.ai_token_usage. Acesso restrito ao service_role (RLS sem policies).
-- =====================================================================

create table if not exists public.worker_heartbeats (
  worker_id      text primary key,
  last_tick_at   timestamptz not null default now(),
  last_processed int not null default 0,
  last_ms        int not null default 0,
  last_error     text,
  updated_at     timestamptz not null default now()
);

create index if not exists idx_worker_heartbeats_last_tick
  on public.worker_heartbeats (last_tick_at desc);

alter table public.worker_heartbeats enable row level security;
