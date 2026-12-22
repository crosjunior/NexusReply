-- Rollback Migration 0066: Formulários Omnichannel
drop table if exists public.crm_form_submissions cascade;
drop table if exists public.channel_form_triggers cascade;
drop table if exists public.crm_forms cascade;
