-- Rollback Migration 0076
drop function if exists public.get_commercial_performance_report(uuid[], uuid, text, timestamptz, timestamptz, uuid);
drop index if exists public.idx_activities_ws_owner_open_due;
drop index if exists public.idx_deals_ws_owner_stage;
