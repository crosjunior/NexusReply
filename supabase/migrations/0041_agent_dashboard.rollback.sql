-- Rollback da migration 0041_agent_dashboard.sql
drop table if exists public.agent_surveys;
drop table if exists public.agent_interactions;
