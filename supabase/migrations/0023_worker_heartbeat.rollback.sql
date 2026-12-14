-- Rollback da migration 0023_worker_heartbeat.sql
drop table if exists public.worker_heartbeats;
