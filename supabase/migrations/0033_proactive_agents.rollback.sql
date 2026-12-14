-- =====================================================================
-- Rollback da Migration 0033: Agentes Proativos (P9)
-- =====================================================================

drop policy if exists "proactive_dispatches_member" on public.proactive_dispatches;
drop table if exists public.proactive_dispatches;

drop policy if exists "proactive_allowlist_member" on public.proactive_allowlist;
drop table if exists public.proactive_allowlist;

drop policy if exists "proactive_rules_member" on public.proactive_rules;
drop table if exists public.proactive_rules;
