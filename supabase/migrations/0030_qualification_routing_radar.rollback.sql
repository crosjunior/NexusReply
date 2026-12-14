-- =====================================================================
-- Rollback da Migration 0030: Qualificação v2, Rodízio e Radar (P7)
-- =====================================================================

alter table public.workspace_members drop column if exists is_absent;

alter table public.conversations drop column if exists no_reply_last_alert_at;
alter table public.conversations drop column if exists no_reply_alert_count;
alter table public.conversations drop column if exists qualification_summary;

alter table public.deals drop column if exists qualification_summary;
alter table public.deals drop column if exists qualification_score;

drop policy if exists "round_robin_state_member" on public.round_robin_state;
drop table if exists public.round_robin_state;

drop policy if exists "qualification_responses_member" on public.qualification_responses;
drop table if exists public.qualification_responses;

drop policy if exists "qualification_configs_member" on public.qualification_configs;
drop table if exists public.qualification_configs;
